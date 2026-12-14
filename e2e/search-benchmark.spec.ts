// Opt in with THREADSTR_BENCHMARK_MESSAGES after building. See plan 0044.
// Measure the production server in a disposable directory, never a user's data.
import { test, expect, type Page } from "@playwright/test";
import { performance } from "node:perf_hooks";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { cpus, platform, release, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import type { FastifyInstance } from "fastify";
import type Database from "better-sqlite3";

const size = Number(process.env.THREADSTR_BENCHMARK_MESSAGES);
const samples = 120;
const day = 86_400_000;
const today = new Date().setHours(0, 0, 0, 0);
const round = (value: number) => Math.round(value * 1000) / 1000;
const clock = () => performance.now();

function stats(times: number[]) {
  const sorted = times.toSorted((a, b) => a - b);
  const quantile = (p: number) =>
    round(sorted[Math.ceil(p * sorted.length) - 1]);
  return { n: times.length, p50: quantile(0.5), p95: quantile(0.95) };
}

function seed(db: Database.Database) {
  const addChat = db.prepare(
    "INSERT INTO chats(id,title,accent,created_at,updated_at) VALUES (?,?,'ocean',?,?)",
  );
  const addNote = db.prepare(
    "INSERT INTO notes(id,chat_id,body,created_at,sender) VALUES(?,?,?,?,?)",
  );
  const addFile = db.prepare(
    "INSERT INTO note_attachments(id,note_id,filename,media_type,storage_path,byte_size,modified_at,created_at) VALUES(?,?,?,'text/plain',?,128,?,?)",
  );
  db.transaction(() => {
    for (let i = 0; i < 100; i++)
      addChat.run("room-" + i, "Room " + i, today - 365 * day, today);
    // Fixed-size ordinary conversations keep paging and write samples comparable.
    for (let i = 0; i < 200; i++)
      addNote.run(
        "read-" + i,
        "room-" + (1 + (i % 2)),
        "Sample " + i,
        today - day,
        null,
      );
    for (let i = 0; i < size; i++) {
      const owner =
        i % 5 === 0 ? 0 : 4 + ((Math.floor(i / 5) * 4 + (i % 5) - 1) % 96);
      const id = "note-" + i;
      const time = today - (i % 365) * day;
      const body =
        "Field report " +
        i +
        (i % 10 === 0 ? " budget" : "") +
        (i % 10000 === 0 ? " northpier" : "") +
        (i % 20 === 0
          ? "\n**Review** [map](https://example.invalid/map)\n- [ ] Check *prints* and `scale`"
          : " from the studio. Review the cover before Thursday morning.");
      addNote.run(id, "room-" + owner, body, time, i % 15 === 0 ? "Bea" : null);
      if (i % 100 === 0)
        addFile.run(
          "file-" + i,
          id,
          "receipt-" + i + ".txt",
          "attachments/v1/bench/" + id + "/receipt.txt",
          time,
          time,
        );
    }
  })();
}

async function request(
  app: FastifyInstance,
  url: string,
  method: "GET" | "POST" | "PATCH" | "PUT" = "GET",
  payload?: object,
) {
  const response = await app.inject({ url: "/api/" + url, method, payload });
  if (response.statusCode >= 300)
    throw Error(url + " failed with " + response.statusCode);
  return response.json();
}
const query = (app: FastifyInstance, query: string) =>
  request(app, "search/messages", "POST", { query });
type Samples = Record<string, number[]>;
async function measure<T>(group: Samples, name: string, fn: () => Promise<T>) {
  const start = clock();
  const value = await fn();
  (group[name] ??= []).push(clock() - start);
  return value;
}
async function ordinary(app: FastifyInstance, times: Samples) {
  await measure(times, "open", () => request(app, "chats/room-1"));
  await measure(times, "switch", () => request(app, "chats/room-2"));
  const path = "chats/room-3/";
  const { revision } = await request(app, path + "draft");
  const form = new FormData();
  form.set(
    "draft",
    JSON.stringify({
      revision,
      body: "New print",
      sender: "",
      senderOpen: false,
      timestamp: "",
      timestampOpen: false,
      keepAttachmentIds: [],
    }),
  );
  const saved = await measure(times, "draft", () =>
    request(app, path + "draft", "PUT", form),
  );
  const sent = await measure(times, "send", () =>
    request(app, path + "draft/send", "POST", { revision: saved.revision }),
  );
  const edit = new FormData();
  edit.set(
    "bodyChange",
    JSON.stringify({
      body: "Updated print",
      expectedBody: "New print",
      expectedMetadata: {
        sender: null,
        createdAt: sent.createdAt,
        attachmentIds: [],
      },
    }),
  );
  edit.set("replaceAttachments", "true");
  await measure(times, "edit", () =>
    request(app, path + "notes/" + sent.id, "PATCH", edit),
  );
}

async function compare(
  control: FastifyInstance,
  subject: FastifyInstance,
  stillIndexing = () => true,
) {
  const a: Samples = {},
    b: Samples = {};
  for (let i = 0; i < samples && stillIndexing(); i++) {
    if (i % 2 === 0) await ordinary(control, a);
    await ordinary(subject, b);
    if (i % 2 !== 0) await ordinary(control, a);
    // Give queued worker messages a turn between matched rounds.
    await pause(2);
  }
  return Object.fromEntries(
    Object.keys(a).map((name) => {
      const base = stats(a[name]),
        indexed = stats(b[name]);
      return [
        name,
        {
          base,
          indexed,
          deltaMs: round(indexed.p95 - base.p95),
          percent: round(100 * (indexed.p95 / base.p95 - 1)),
        },
      ];
    }),
  );
}

async function browserTimings(page: Page, url: string) {
  page.setDefaultTimeout(15_000);
  await page.goto(url);
  const search = page.getByRole("searchbox", { name: "Search all projects" });
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const elapsed = (endpoint: string) =>
    page.evaluate(async (endpoint) => {
      const entries = performance.getEntriesByName(
        location.origin + "/api/search/" + endpoint,
      );
      const start = entries.at(-1)!.startTime;
      await new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      );
      return performance.now() - start;
    }, endpoint);
  const times: Samples = { northpier: [], budget: [], dates: [] };
  const label = new Date(today).toLocaleDateString("en-US", {
    dateStyle: "long",
  });
  for (let i = 0; i < 20; i++) {
    for (const term of ["northpier", "budget"]) {
      await search.fill(term);
      await page
        .locator(".message-hit")
        .filter({ hasText: term })
        .first()
        .waitFor();
      times[term].push(await elapsed("messages"));
    }
    await search.clear();
    await button("Open Room 1").waitFor();
    await button("Filter by date").click();
    await button(label).click();
    await button(label).click();
    await button("Apply").click();
    await button("Open Room 1").waitFor({ state: "detached" });
    await button("Open Room 0").waitFor();
    times.dates.push(await elapsed("dates"));
    await button("Clear date filter").click();
  }
  return summarize(times);
}
const summarize = (times: Samples) =>
  Object.fromEntries(
    Object.entries(times).map(([name, values]) => [name, stats(values)]),
  );

if (process.env.THREADSTR_BENCHMARK_MESSAGES)
  test("measure global search on synthetic data", async ({
    page,
    browser,
  }, info) => {
    test.skip(info.project.name !== "desktop-chromium");
    test.setTimeout(600_000);
    expect(Number.isInteger(size) && size >= 10000 && size <= 1000000).toBe(
      true,
    );
    const { default: fastifyStatic } = await import("@fastify/static");
    const { buildApp } = await import("../dist/server/server/app.js");
    const { openDatabase, CURRENT_SCHEMA_VERSION } =
      await import("../dist/server/server/db/database.js");
    const folder = mkdtempSync(join(tmpdir(), "threadstr-bench-"));
    const file = (name: string) => join(folder, name, "on-track.sqlite");
    const active = new Set<FastifyInstance>();
    const launch = async (name: string) => {
      const databasePath = file(name);
      const app = buildApp({
        database: openDatabase(databasePath),
        databasePath,
      });
      active.add(app);
      await app.register(fastifyStatic, {
        root: resolve("dist/client"),
        wildcard: false,
      });
      await app.ready();
      await request(app, "chats");
      return app;
    };
    const close = async (app: FastifyInstance) => {
      await app.close();
      active.delete(app);
    };
    try {
      const db = openDatabase(file("control"));
      const sqlite = db.prepare("SELECT sqlite_version()").pluck().get();
      try {
        seed(db);
      } finally {
        db.close();
      }
      mkdirSync(join(folder, "subject"));
      copyFileSync(file("control"), file("subject"));
      const launchTimes: Samples = {};
      for (let i = 0; i < 10; i++) {
        for (const name of i % 2
          ? ["control", "subject"]
          : ["subject", "control"]) {
          const app = await measure(launchTimes, name, () => launch(name));
          await close(app);
        }
      }
      const control = await launch("control");
      const subject = await launch("subject");
      for (let i = 0; i < 5; i++) {
        await ordinary(control, {});
        await ordinary(subject, {});
      }
      const before = await compare(control, subject);
      const start = clock();
      let ready = false;
      const prepare = async () => {
        while (clock() - start < 300_000) {
          const result = await query(subject, "northpier");
          if (!result.indexing) {
            expect(result.hits.length).toBeGreaterThan(0);
            ready = true;
            return round(clock() - start);
          }
          await pause(24);
        }
        throw Error("Search preparation timed out");
      };
      const [coldMs, during] = await Promise.all([
        prepare(),
        compare(control, subject, () => !ready),
      ]);
      const after = await compare(control, subject);
      const warm: Samples = {};
      for (let i = 0; i < samples; i++) {
        for (const term of ["northpier", "budget", "receipt"]) {
          const result = await measure(warm, term, () => query(subject, term));
          expect(result.hits.length).toBeGreaterThan(0);
        }
        await measure(warm, "dates", () =>
          request(subject, "search/dates", "POST", {
            from: today,
            until: today + day,
          }),
        );
      }
      const url = await subject.listen({ host: "127.0.0.1", port: 0 });
      const desktop = await browserTimings(page, url);
      await page.close();
      await close(subject);
      const reopened = await launch("subject");
      const first = await query(reopened, "northpier");
      const dates = await request(reopened, "search/dates", "POST", {
        from: today,
        until: today + day,
      });
      expect(dates).toContain("room-0");
      console.log(
        JSON.stringify({
          cpu: cpus()[0].model,
          os: platform() + " " + release(),
          node: process.version,
          browser: browser.version(),
          sqlite,
          schema: CURRENT_SCHEMA_VERSION,
          size,
          launch: summarize(launchTimes),
          coldMs,
          before,
          during,
          after,
          warm: summarize(warm),
          desktop,
          restartPreparing: !!first.indexing,
        }),
      );
    } finally {
      for (const app of active) await close(app);
      rmSync(folder, { recursive: true, force: true });
    }
  });
