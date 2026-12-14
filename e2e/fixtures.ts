import { spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect, test as base } from "@playwright/test";
import { DEFAULT_DASHBOARD_PREFERENCES } from "../src/domain/preferences.js";

interface LocalApp {
  url: string;
  dataDirectory: string;
  pid(): number;
  nativeActionReceipts(): NativeActionReceipt[];
  restart(): Promise<void>;
}

export interface NativeActionReceipt {
  action: "open" | "reveal";
  path: string;
  containingDirectory?: string;
}

interface WorkerFixtures {
  localApp: LocalApp;
}

function hasExited(child: ChildProcess): boolean {
  return child.exitCode !== null || child.signalCode !== null;
}

async function waitForExit(child: ChildProcess): Promise<void> {
  if (hasExited(child)) return;
  await new Promise<void>((resolve) => child.once("exit", () => resolve()));
}

export async function stopServer(child: ChildProcess): Promise<void> {
  if (hasExited(child)) return;
  const exit = waitForExit(child);
  child.kill("SIGTERM");
  const forceKillTimer = setTimeout(() => {
    if (!hasExited(child)) child.kill("SIGKILL");
  }, 3_000);
  try {
    await exit;
  } finally {
    clearTimeout(forceKillTimer);
  }
}

async function startServer(
  port: number,
  dataDirectory: string,
): Promise<ChildProcess> {
  const child = spawn(
    process.execPath,
    ["--import", "tsx", "e2e/native-actions-server.ts"],
    {
      cwd: process.cwd(),
      env: {
        ...process.env,
        ON_TRACK_DATA_DIR: dataDirectory,
        ON_TRACK_PORT: String(port),
      },
      shell: false,
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  let output = "";
  child.stdout?.on("data", (chunk) => (output += String(chunk)));
  child.stderr?.on("data", (chunk) => (output += String(chunk)));

  const url = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    if (hasExited(child))
      throw new Error(`Local server exited early:\n${output}`);
    try {
      const response = await fetch(`${url}/api/health`);
      if (response.ok) return child;
    } catch {
      // The process has not begun listening yet.
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }

  await stopServer(child);
  throw new Error(`Timed out waiting for the local server:\n${output}`);
}

export const test = base.extend<{ resetPreferences: void }, WorkerFixtures>({
  resetPreferences: [
    async ({ request, localApp }, use) => {
      // Each test previously received fresh browser-local preferences. Keep the
      // same isolation now that preferences belong to the worker's database.
      const response = await request.patch(`${localApp.url}/api/preferences`, {
        data: {
          theme: "light",
          showExamples: true,
          alwaysShowMessageTime: true,
          dashboard: DEFAULT_DASHBOARD_PREFERENCES,
          collapsedSections: {
            Pinned: false,
            Projects: false,
            Archive: false,
            Examples: false,
          },
        },
      });
      expect(response.ok()).toBe(true);
      await use();
    },
    { auto: true },
  ],
  localApp: [
    async ({ browserName }, use, workerInfo) => {
      void browserName;
      const port =
        Number(process.env.THREADSTR_E2E_PORT_BASE ?? 4_310) +
        workerInfo.workerIndex;
      const dataDirectory = mkdtempSync(join(tmpdir(), "threadstr-e2e-"));
      let server = await startServer(port, dataDirectory);
      const app: LocalApp = {
        url: `http://127.0.0.1:${port}`,
        dataDirectory,
        pid: () => server.pid!,
        nativeActionReceipts: () => readNativeActionReceipts(dataDirectory),
        restart: async () => {
          await stopServer(server);
          server = await startServer(port, dataDirectory);
        },
      };

      try {
        await use(app);
      } finally {
        await stopServer(server);
        rmSync(dataDirectory, { recursive: true, force: true });
      }
    },
    { scope: "worker" },
  ],
});

export { expect };

function readNativeActionReceipts(
  dataDirectory: string,
): NativeActionReceipt[] {
  try {
    return readFileSync(
      join(dataDirectory, ".native-action-receipts.jsonl"),
      "utf8",
    )
      .split("\n")
      .filter(Boolean)
      .map((line) => parseNativeActionReceipt(line));
  } catch (error) {
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === "ENOENT"
    ) {
      return [];
    }
    throw error;
  }
}

function parseNativeActionReceipt(line: string): NativeActionReceipt {
  const value: unknown = JSON.parse(line);
  if (
    typeof value !== "object" ||
    value === null ||
    !("action" in value) ||
    (value.action !== "open" && value.action !== "reveal") ||
    !("path" in value) ||
    typeof value.path !== "string" ||
    ("containingDirectory" in value &&
      typeof value.containingDirectory !== "string")
  ) {
    throw new Error("The E2E native action receipt is malformed.");
  }
  return value as NativeActionReceipt;
}
