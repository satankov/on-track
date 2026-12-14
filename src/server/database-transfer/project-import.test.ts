import {
  mkdtempSync,
  rmSync,
  readFileSync,
  writeFileSync,
  unlinkSync,
  readdirSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { buildApp } from "../app.js";
import { CURRENT_SCHEMA_VERSION, openDatabase } from "../db/database.js";
import { ManagedAttachmentStore } from "../attachments/managed-attachment-store.js";
import { allocateImportedTitles } from "./project-import.js";
import * as projectImport from "./project-import.js";
import Database from "better-sqlite3";
import {
  rewindToSchema14,
  rewindToSchema15,
  rewindToSchema16,
  rewindToSchema17,
} from "../../test/legacy-database.js";
import { createV010Backup, V010_FILE } from "../../test/released-v010.js";

let directory: string;
let app: FastifyInstance;
beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), "threadstr-selective-"));
  const path = join(directory, "on-track.sqlite");
  app = buildApp({
    database: openDatabase(path),
    databasePath: path,
    clock: () => Date.UTC(2026, 8, 9, 14, 30),
  });
});
afterEach(async () => {
  await app.close();
  rmSync(directory, { recursive: true, force: true });
});
async function fixture() {
  const a = (
    await app.inject({
      method: "POST",
      url: "/api/chats",
      payload: { title: "A", accent: "ocean" },
    })
  ).json();
  const b = (
    await app.inject({
      method: "POST",
      url: "/api/chats",
      payload: { title: "B", accent: "moss" },
    })
  ).json();
  const form = new FormData();
  form.set("body", "Decision");
  form.set("sender", "Alex");
  form.append("files", new File(["important file"], "data.txt"));
  expect(
    (
      await app.inject({
        method: "POST",
        url: `/api/chats/${a.id}/notes`,
        payload: form,
      })
    ).statusCode,
  ).toBe(201);
  await app.inject({ method: "PUT", url: `/api/chats/${a.id}/archive` });
  await app.inject({
    method: "PATCH",
    url: `/api/chats/${a.id}`,
    payload: { enabledLabels: ["risk"], collapseLongMessages: false },
  });
  const note = (await app.inject(`/api/chats/${a.id}`)).json().notes[0];
  await app.inject({
    method: "PUT",
    url: `/api/chats/${a.id}/notes/${note.id}/labels/attention`,
  });
  const backup = (
    await app.inject({
      method: "POST",
      url: "/api/database/export",
      payload: { selection: "all" },
    })
  ).rawPayload;
  const response = await app.inject({
    method: "POST",
    url: "/api/database/import/preview",
    headers: { "content-type": "application/octet-stream" },
    payload: backup,
  });
  expect(response.statusCode, response.body).toBe(200);
  return { a, b, backup, preview: response.json() };
}
function importForm(backup: Buffer, options: unknown) {
  const form = new FormData();
  form.set("options", JSON.stringify(options));
  form.append(
    "file",
    new File([new Uint8Array(backup)], "backup.on-track-backup"),
  );
  return form;
}

it.each([14, 15, 16, 17, CURRENT_SCHEMA_VERSION])(
  "rejects a stale first draft save after replacing with a schema-%i backup",
  async (version) => {
    const project = (
      await app.inject({
        method: "POST",
        url: "/api/chats",
        payload: { title: "Same conversation", accent: "ocean" },
      })
    ).json();
    const url = `/api/chats/${project.id}/draft`;
    const initial = (await app.inject(url)).json();
    expect(initial.revision).toBeNull();
    const backup = await app.inject({
      method: "POST",
      url: "/api/database/export",
      payload: { selection: "all" },
    });
    expect(backup.statusCode).toBe(200);
    const path = join(directory, "replacement.on-track-backup");
    writeFileSync(path, backup.rawPayload);
    if (version < CURRENT_SCHEMA_VERSION) {
      const db = new Database(path);
      try {
        if (version === 14) rewindToSchema14(db);
        else if (version === 15) rewindToSchema15(db);
        else if (version === 16) rewindToSchema16(db);
        else rewindToSchema17(db);
        db.prepare("UPDATE _on_track_bundle SET schema_version=?").run(version);
      } finally {
        db.close();
      }
    }
    const imported = await app.inject({
      method: "PUT",
      url: "/api/database/import",
      headers: { "content-type": "application/octet-stream" },
      payload: readFileSync(path),
    });
    expect(imported.statusCode, imported.body).toBe(204);

    const form = new FormData();
    form.set(
      "draft",
      JSON.stringify({
        body: "from the old tab",
        sender: "",
        timestamp: "",
        senderOpen: false,
        timestampOpen: false,
        keepAttachmentIds: [],
        revision: initial.revision,
      }),
    );
    const stale = await app.inject({ method: "PUT", url, payload: form });
    expect(stale.statusCode, stale.body).toBe(409);
    expect((await app.inject(url)).json()).toMatchObject({
      body: "",
      revision: expect.any(String),
    });
  },
);

it.each(["replace", "merge"] as const)(
  "imports a selected v0.1.0 schema-7 archive through %s and retains destination preferences after restart",
  async (mode) => {
    const bundlePath = await createV010Backup(join(directory, "released"));
    const backup = readFileSync(bundlePath);
    const destination = (
      await app.inject({
        method: "POST",
        url: "/api/chats",
        payload: { title: "Destination", accent: "iris" },
      })
    ).json();
    const preferences = (
      await app.inject({
        method: "PATCH",
        url: "/api/preferences",
        payload: {
          theme: "neutral",
          showExamples: false,
          collapsedSections: { Archive: true, Pinned: true },
        },
      })
    ).json();
    const previewResponse = await app.inject({
      method: "POST",
      url: "/api/database/import/preview",
      headers: { "content-type": "application/octet-stream" },
      payload: backup,
    });
    expect(previewResponse.statusCode, previewResponse.body).toBe(200);
    const preview = previewResponse.json();
    expect(preview.projects).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: "release-archive",
          archivedAt: 50,
          messageCount: 1,
          attachmentCount: 1,
        }),
        expect.objectContaining({ id: "release-pinned" }),
      ]),
    );
    const response = await app.inject({
      method: "POST",
      url: "/api/database/import",
      payload: importForm(backup, {
        mode,
        selection: ["release-archive"],
        digest: preview.digest,
      }),
    });
    expect(response.statusCode, response.body).toBe(200);
    for (let restart = 0; restart < 2; restart++) {
      const projects = (await app.inject("/api/chats")).json();
      expect(projects).toHaveLength(mode === "merge" ? 2 : 1);
      expect(
        projects.some(
          (project: { id: string }) => project.id === destination.id,
        ),
      ).toBe(mode === "merge");
      expect(
        projects.some(
          (project: { title: string }) => project.title === "Released pinned",
        ),
      ).toBe(false);
      const project = projects.find(
        (project: { title: string }) => project.title === "Released archive",
      );
      expect(project.id === "release-archive").toBe(mode === "replace");
      const detail = (await app.inject(`/api/chats/${project.id}`)).json();
      expect(detail).toMatchObject({
        createdAt: 10,
        updatedAt: 40,
        archivedAt: 50,
        pinnedAt: null,
        collapseLongMessages: false,
        enabledLabels: ["risk"],
        labelConfigurationRevision: 0,
      });
      expect(detail.labelDefinitions).toHaveLength(7);
      expect(
        detail.labelDefinitions.find(
          (label: { id: string }) => label.id === "todo",
        ).enabled,
      ).toBe(false);
      expect(detail.notes).toHaveLength(1);
      expect(detail.notes[0]).toMatchObject({
        body: "Keep **Markdown**, sender and disabled labels",
        sender: "Alex",
        createdAt: 20,
        taskStatus: "todo",
        labels: ["attention", "todo"],
      });
      expect(detail.notes[0].id === "release-note").toBe(mode === "replace");
      expect(detail.notes[0].attachments).toHaveLength(1);
      expect(detail.notes[0].attachments[0].id === V010_FILE.id).toBe(
        mode === "replace",
      );
      expect((await app.inject("/api/preferences")).json()).toEqual(
        preferences,
      );
      await app.close();
      const path = join(directory, "on-track.sqlite");
      const db = openDatabase(path);
      try {
        expect(
          db.prepare("SELECT schema_version FROM app_metadata").pluck().get(),
        ).toBe(CURRENT_SCHEMA_VERSION);
        const paths = db
          .prepare("SELECT storage_path FROM note_attachments")
          .pluck()
          .all() as string[];
        expect(paths).toHaveLength(1);
        // Restore publishes into a fresh managed tree even when IDs are retained.
        expect(paths[0]).not.toBe(V010_FILE.path);
        expect(readFileSync(join(directory, paths[0]), "utf8")).toBe(
          V010_FILE.content,
        );
        // Excluded payloads must not survive as unreferenced files either.
        expect(
          readdirSync(join(directory, "attachments"), {
            recursive: true,
            withFileTypes: true,
          }).filter((entry) => entry.isFile()),
        ).toHaveLength(1);
        expect(db.pragma("integrity_check", { simple: true })).toBe("ok");
        expect(db.pragma("foreign_key_check")).toEqual([]);
      } finally {
        db.close();
      }
      app = buildApp({ database: openDatabase(path), databasePath: path });
    }
    expect(readFileSync(bundlePath)).toEqual(backup);
  },
);

it("previews and merges selected independent projects with all content and fresh identities", async () => {
  const { a, b, backup, preview } = await fixture();
  expect(preview.projects).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        id: a.id,
        messageCount: 1,
        attachmentCount: 1,
        archivedAt: expect.any(Number),
      }),
      expect.objectContaining({ id: b.id }),
    ]),
  );
  const original = (await app.inject(`/api/chats/${a.id}`)).json();
  const response = await app.inject({
    method: "POST",
    url: "/api/database/import",
    payload: importForm(backup, {
      mode: "merge",
      selection: [a.id],
      digest: preview.digest,
    }),
  });
  expect(response.statusCode, response.body).toBe(200);
  expect(response.json()).toEqual({
    importedCount: 1,
    renames: [{ original: "A", renamed: "A_2026-09-09_14-30-00Z" }],
  });
  const chats = (await app.inject("/api/chats")).json();
  expect(chats).toHaveLength(3);
  expect((await app.inject(`/api/chats/${a.id}`)).json()).toEqual(original);
  const imported = (
    await app.inject(
      `/api/chats/${chats.find((c: { title: string }) => c.title.startsWith("A_")).id}`,
    )
  ).json();
  expect(imported.archivedAt).toBe(original.archivedAt);
  expect(imported.notes[0]).toMatchObject({ body: "Decision", sender: "Alex" });
  expect(imported.notes[0].labels).toEqual(["attention"]);
  expect(imported.enabledLabels).toEqual(["risk"]);
  expect(imported.collapseLongMessages).toBe(false);
  expect(imported.notes[0].id).not.toBe(original.notes[0].id);
  const db = openDatabase(join(directory, "on-track.sqlite"));
  const paths = db
    .prepare("SELECT storage_path FROM note_attachments")
    .pluck()
    .all() as string[];
  db.close();
  expect(new Set(paths).size).toBe(2);
  for (const path of paths)
    expect(readFileSync(join(directory, path), "utf8")).toBe("important file");
});
it("replaces the database with only checked projects", async () => {
  const { b, backup, preview } = await fixture();
  const response = await app.inject({
    method: "POST",
    url: "/api/database/import",
    payload: importForm(backup, {
      mode: "replace",
      selection: [b.id],
      digest: preview.digest,
    }),
  });
  expect(response.statusCode, response.body).toBe(200);
  expect((await app.inject("/api/chats")).json()).toEqual([
    expect.objectContaining({ id: b.id, title: "B" }),
  ]);
});
it("rejects changed files and unknown selection without changing projects", async () => {
  const { a, backup, preview } = await fixture();
  for (const options of [
    { mode: "merge", selection: [a.id], digest: "0".repeat(64) },
    { mode: "replace", selection: ["missing"], digest: preview.digest },
  ]) {
    const response = await app.inject({
      method: "POST",
      url: "/api/database/import",
      payload: importForm(backup, options),
    });
    expect(response.statusCode, response.body).toBe(400);
  }
  expect((await app.inject("/api/chats")).json()).toHaveLength(2);
});

it("reserves unchanged incoming names and resolves duplicate, repeated, and Unicode titles", () => {
  const now = Date.UTC(2026, 8, 9, 14, 30);
  const suffix = "_2026-09-09_14-30-00Z";
  const long = "😀".repeat(40);
  const names = allocateImportedTitles(
    [
      { id: "1", title: "A" },
      { id: "2", title: "A" },
      { id: "3", title: "A" + suffix },
      { id: "4", title: long },
      { id: "5", title: "a" },
    ],
    ["A", long],
    now,
  );
  expect([...names.values()]).toEqual(
    expect.arrayContaining([
      "A" + suffix,
      "A" + suffix + "_2",
      "A" + suffix + "_3",
      "a",
    ]),
  );
  const renamed = names.get("4")!;
  expect(renamed.length).toBeLessThanOrEqual(80);
  expect(renamed).toBe(
    "😀".repeat(Math.floor((80 - suffix.length) / 2)) + suffix,
  );
  expect(
    allocateImportedTitles(
      [{ id: "1", title: "A" }],
      [...names.values(), "A"],
      now,
    ).get("1"),
  ).toBe("A" + suffix + "_4");
});

it("merges successfully with an unavailable existing attachment", async () => {
  const { a, backup, preview } = await fixture();
  const db = openDatabase(join(directory, "on-track.sqlite"));
  const path = db
    .prepare("SELECT storage_path FROM note_attachments")
    .pluck()
    .get() as string;
  db.close();
  unlinkSync(join(directory, path));
  const response = await app.inject({
    method: "POST",
    url: "/api/database/import",
    payload: importForm(backup, {
      mode: "merge",
      selection: [a.id],
      digest: preview.digest,
    }),
  });
  expect(response.statusCode, response.body).toBe(200);
  expect(
    (await app.inject(`/api/chats/${a.id}`)).json().notes[0].attachments[0]
      .status,
  ).toBe("missing");
});

it("rolls back every inserted row and newly published file when SQLite rejects an import", async () => {
  const { a, backup, preview } = await fixture();
  const db = openDatabase(join(directory, "on-track.sqlite"));
  db.exec(
    "CREATE TRIGGER reject_import BEFORE INSERT ON notes BEGIN SELECT RAISE(ABORT,'injected failure'); END",
  );
  const originalPaths = db
    .prepare("SELECT storage_path FROM note_attachments")
    .pluck()
    .all();
  db.close();
  const response = await app.inject({
    method: "POST",
    url: "/api/database/import",
    payload: importForm(backup, {
      mode: "merge",
      selection: [a.id],
      digest: preview.digest,
    }),
  });
  expect(response.statusCode).toBe(500);
  expect((await app.inject("/api/chats")).json()).toHaveLength(2);
  const files = readdirSync(join(directory, "attachments"), {
    recursive: true,
  }).filter((path) => String(path).endsWith("data.txt"));
  expect(files).toHaveLength(1);
  expect(readFileSync(join(directory, String(originalPaths[0])), "utf8")).toBe(
    "important file",
  );
});

it("cleans a published file if a later file cannot be installed", async () => {
  const { a } = await fixture();
  const form = new FormData();
  form.set("body", "Second");
  form.append("files", new File(["second"], "second.txt"));
  await app.inject({
    method: "POST",
    url: `/api/chats/${a.id}/notes`,
    payload: form,
  });
  const backup = (
    await app.inject({
      method: "POST",
      url: "/api/database/export",
      payload: { selection: "all" },
    })
  ).rawPayload;
  const preview = (
    await app.inject({
      method: "POST",
      url: "/api/database/import/preview",
      headers: { "content-type": "application/octet-stream" },
      payload: backup,
    })
  ).json();
  const create = ManagedAttachmentStore.prototype.create;
  let count = 0;
  const spy = vi
    .spyOn(ManagedAttachmentStore.prototype, "create")
    .mockImplementation(function (this: ManagedAttachmentStore, input) {
      if (++count === 4) throw new Error("disk failure");
      return create.call(this, input);
    });
  try {
    const response = await app.inject({
      method: "POST",
      url: "/api/database/import",
      payload: importForm(backup, {
        mode: "merge",
        selection: [a.id],
        digest: preview.digest,
      }),
    });
    expect(response.statusCode).toBe(500);
    expect(count).toBe(4);
    expect((await app.inject("/api/chats")).json()).toHaveLength(2);
    expect(
      readdirSync(join(directory, "attachments"), { recursive: true }).filter(
        (path) => String(path).endsWith(".txt"),
      ),
    ).toHaveLength(2);
  } finally {
    spy.mockRestore();
  }
});

it.each([
  "extra",
  "duplicate",
  "unknown-mode",
  "empty",
  "missing-file",
  "missing-options",
])("rejects malformed multipart %s", async (kind) => {
  const { backup, preview } = await fixture();
  const form = importForm(backup, {
    mode: kind === "unknown-mode" ? "unexpected" : "merge",
    selection: kind === "empty" ? [] : "all",
    digest: preview.digest,
  });
  if (kind === "extra") form.set("extra", "bad");
  if (kind === "duplicate") form.append("options", String(form.get("options")));
  if (kind === "missing-file") form.delete("file");
  if (kind === "missing-options") form.delete("options");
  const response = await app.inject({
    method: "POST",
    url: "/api/database/import",
    payload: form,
  });
  expect(response.statusCode, response.body).toBe(400);
  expect((await app.inject("/api/chats")).json()).toHaveLength(2);
});

it("accepts file-before-options and keeps preview query strings read-only", async () => {
  const { backup, preview } = await fixture();
  const response = await app.inject({
    method: "POST",
    url: "/api/database/import/preview?check=1",
    headers: { "content-type": "application/octet-stream" },
    payload: backup,
  });
  expect(response.statusCode, response.body).toBe(200);
  expect((await app.inject("/api/chats")).json()).toHaveLength(2);
  const form = new FormData();
  form.append("file", new File([new Uint8Array(backup)], "b"));
  form.set(
    "options",
    JSON.stringify({ mode: "merge", selection: "all", digest: preview.digest }),
  );
  expect(
    (
      await app.inject({
        method: "POST",
        url: "/api/database/import",
        payload: form,
      })
    ).statusCode,
  ).toBe(200);
});

it("shares export budgets across all and selected projects and import budgets across PUT and POST", async () => {
  const { backup, preview } = await fixture();
  expect(
    (
      await app.inject({
        method: "POST",
        url: "/api/database/export",
        payload: { selection: [preview.projects[0].id] },
      })
    ).statusCode,
  ).toBe(200);
  expect(
    (
      await app.inject({
        method: "POST",
        url: "/api/database/export",
        payload: { selection: "all" },
      })
    ).statusCode,
  ).toBe(200);
  expect(
    (
      await app.inject({
        method: "POST",
        url: "/api/database/export",
        payload: { selection: "all" },
      })
    ).statusCode,
  ).toBe(429);
  expect(
    (
      await app.inject({
        method: "PUT",
        url: "/api/database/import",
        headers: { "content-type": "application/octet-stream" },
        payload: backup,
      })
    ).statusCode,
  ).toBe(204);
  expect(
    (
      await app.inject({
        method: "POST",
        url: "/api/database/import",
        payload: importForm(backup, {
          mode: "merge",
          selection: "all",
          digest: preview.digest,
        }),
      })
    ).statusCode,
  ).toBe(200);
  expect(
    (
      await app.inject({
        method: "PUT",
        url: "/api/database/import",
        headers: { "content-type": "application/octet-stream" },
        payload: backup,
      })
    ).statusCode,
  ).toBe(429);
});

it("allows an originally empty backup to merge as a no-op or replace the database", async () => {
  const backup = (
    await app.inject({
      method: "POST",
      url: "/api/database/export",
      payload: { selection: "all" },
    })
  ).rawPayload;
  const preview = (
    await app.inject({
      method: "POST",
      url: "/api/database/import/preview",
      headers: { "content-type": "application/octet-stream" },
      payload: backup,
    })
  ).json();
  await app.inject({
    method: "POST",
    url: "/api/chats",
    payload: { title: "Keep", accent: "ocean" },
  });
  for (const mode of ["merge", "replace"]) {
    const response = await app.inject({
      method: "POST",
      url: "/api/database/import",
      payload: importForm(backup, {
        mode,
        selection: "all",
        digest: preview.digest,
      }),
    });
    expect(response.statusCode, response.body).toBe(200);
    expect(response.json()).toEqual({ importedCount: 0, renames: [] });
    expect((await app.inject("/api/chats")).json()).toHaveLength(
      mode === "merge" ? 1 : 0,
    );
  }
});

it("cancels before commit if the response connection closes after the complete upload", async () => {
  const { backup, preview } = await fixture();
  let release!: () => void;
  let started!: () => void;
  let closed!: () => void;
  const waiting = new Promise<void>((resolve) => {
    release = resolve;
  });
  const hashing = new Promise<void>((resolve) => {
    started = resolve;
  });
  const connectionClosed = new Promise<void>((resolve) => {
    closed = resolve;
  });
  const digest = projectImport.backupDigest;
  const spy = vi
    .spyOn(projectImport, "backupDigest")
    .mockImplementation(async (path) => {
      started();
      await waiting;
      return digest(path);
    });
  try {
    // The hook is registered on a separate server because fixture() made app ready.
    await app.close();
    const path = join(directory, "on-track.sqlite");
    app = buildApp({ database: openDatabase(path), databasePath: path });
    app.addHook("onRequest", async (_request, reply) => {
      reply.raw.once("close", closed);
    });
    const url = await app.listen({ host: "127.0.0.1", port: 0 });
    const controller = new AbortController();
    const upload = fetch(`${url}/api/database/import`, {
      method: "POST",
      body: importForm(backup, {
        mode: "replace",
        selection: [preview.projects[0].id],
        digest: preview.digest,
      }),
      signal: controller.signal,
    }).catch(() => undefined);
    await hashing;
    controller.abort();
    await connectionClosed;
    release();
    await upload;
    await vi.waitFor(() =>
      expect(readdirSync(join(directory, ".transfer-staging"))).toEqual([]),
    );
    expect((await app.inject("/api/chats")).json()).toHaveLength(2);
  } finally {
    release();
    spy.mockRestore();
  }
});

it.each(["before", "after"])(
  "preserves a complete database across process exit %s merge commit",
  async (point) => {
    await fixture();
    await app.close();
    const path = join(directory, "on-track.sqlite");
    const script = `
    import {openDatabase} from './src/server/db/database.ts';
    import {mergePreparedProjects} from './src/server/database-transfer/project-import.ts';
    import {ManagedAttachmentStore} from './src/server/attachments/managed-attachment-store.ts';
    const [path, directory, point] = process.argv.slice(1);
    const db = openDatabase(path);
    if (point === 'before') {
      const create = ManagedAttachmentStore.prototype.create;
      ManagedAttachmentStore.prototype.create = function(input) { create.call(this,input); process.exit(77); };
    } else {
      const transaction = db.transaction.bind(db);
      db.transaction = fn => { const execute = transaction(fn); return (...args) => { execute(...args); process.exit(78); }; };
    }
    mergePreparedProjects({database:db,candidateDatabasePath:path,candidateDataDirectory:directory,dataDirectory:directory,now:1000});
  `;
    const child = spawnSync(
      process.execPath,
      [
        "--import",
        "tsx",
        "--input-type=module",
        "-e",
        script,
        path,
        directory,
        point,
      ],
      { encoding: "utf8", timeout: 20000 },
    );
    expect(child.status, child.stderr).toBe(point === "before" ? 77 : 78);
    const db = openDatabase(path);
    expect(db.pragma("integrity_check", { simple: true })).toBe("ok");
    expect(db.pragma("foreign_key_check")).toEqual([]);
    expect(db.prepare("SELECT count(*) FROM chats").pluck().get()).toBe(
      point === "before" ? 2 : 4,
    );
    const paths = db
      .prepare("SELECT storage_path FROM note_attachments")
      .pluck()
      .all() as string[];
    for (const storagePath of paths)
      expect(readFileSync(join(directory, storagePath), "utf8")).toBe(
        "important file",
      );
    app = buildApp({ database: db, databasePath: path });
  },
  30000,
);

it.each(["all", "selected"])(
  "preserves custom label assignments and preference scope through %s backup merge and replacement",
  async (scope) => {
    await app.inject({
      method: "PATCH",
      url: "/api/preferences",
      payload: {
        theme: "dark",
        showExamples: false,
        alwaysShowMessageTime: false,
        dashboard: { sort: "attention", compact: true, subthreads: true },
        collapsedSections: { Archive: true },
      },
    });
    const project = (
      await app.inject({
        method: "POST",
        url: "/api/chats",
        payload: { title: "Custom backup", accent: "ocean" },
      })
    ).json();
    const url = `/api/chats/${project.id}`;
    await app.inject({ method: "PUT", url: `${url}/alert` });
    const labels = project.labelDefinitions.map(
      (label: {
        id: string;
        name: string;
        symbol: string | null;
        enabled: boolean;
      }) => ({
        id: label.id,
        name: label.name,
        symbol: label.symbol,
        enabled: label.enabled,
      }),
    );
    const configured = await app.inject({
      method: "PATCH",
      url,
      payload: {
        labelConfiguration: {
          revision: 0,
          labels: [...labels, { name: "Review", symbol: "✓", enabled: true }],
        },
      },
    });
    expect(configured.statusCode, configured.body).toBe(200);
    const custom = configured.json().labelDefinitions.at(-1);
    const form = new FormData();
    form.set("body", "Assigned custom label");
    const note = (
      await app.inject({ method: "POST", url: `${url}/notes`, payload: form })
    ).json();
    expect(
      (
        await app.inject({
          method: "PUT",
          url: `${url}/notes/${note.id}/labels/${custom.id}`,
        })
      ).statusCode,
    ).toBe(200);
    const exported = await app.inject({
      method: "POST",
      url: "/api/database/export",
      payload: { selection: scope === "all" ? "all" : [project.id] },
    });
    expect(exported.statusCode, exported.body).toBe(200);
    const backup = exported.rawPayload;
    const preview = (
      await app.inject({
        method: "POST",
        url: "/api/database/import/preview",
        headers: { "content-type": "application/octet-stream" },
        payload: backup,
      })
    ).json();
    await app.inject({
      method: "PATCH",
      url: "/api/preferences",
      payload: {
        theme: "neutral",
        showExamples: true,
        alwaysShowMessageTime: true,
        dashboard: {
          sort: "date",
          compact: false,
          grouped: true,
          subthreads: false,
        },
      },
    });
    const policy = "/api/preferences/attachment-opening";
    const relaxed = await app.inject({
      method: "POST",
      url: policy,
      headers: {
        host: "localhost:4173",
        origin: "http://localhost:4173",
        "sec-fetch-site": "same-origin",
        "sec-fetch-mode": "cors",
        "sec-fetch-dest": "empty",
        "content-type": "application/json",
      },
      payload: { restricted: false },
    });
    expect(relaxed.json()).toEqual({ restricted: false });
    const merged = await app.inject({
      method: "POST",
      url: "/api/database/import",
      payload: importForm(backup, {
        mode: "merge",
        selection: [project.id],
        digest: preview.digest,
      }),
    });
    expect(merged.statusCode, merged.body).toBe(200);
    expect((await app.inject(policy)).json()).toEqual({ restricted: false });
    const projects = (await app.inject("/api/chats")).json();
    const copy = projects.find(
      (candidate: { id: string }) => candidate.id !== project.id,
    );
    const detail = (await app.inject(`/api/chats/${copy.id}`)).json();
    expect(detail.manualAlert).toBe(true);
    const copiedLabel = detail.labelDefinitions.find(
      (label: { name: string }) => label.name === "Review",
    );
    expect(copiedLabel.id).not.toBe(custom.id);
    expect(detail.notes[0].labels).toEqual([copiedLabel.id]);
    expect(detail.labelConfigurationRevision).toBe(0);
    expect(
      (await app.inject("/api/preferences?dashboard=2")).json(),
    ).toMatchObject({
      theme: "neutral",
      alwaysShowMessageTime: true,
      dashboard: {
        sort: "date",
        compact: false,
        grouped: true,
        subthreads: false,
      },
    });
    const replaced = await app.inject({
      method: "POST",
      url: "/api/database/import",
      payload: importForm(backup, {
        mode: "replace",
        selection: [project.id],
        digest: preview.digest,
      }),
    });
    expect(replaced.statusCode, replaced.body).toBe(200);
    expect((await app.inject(policy)).json()).toEqual({ restricted: true });
    expect((await app.inject(url)).json().notes[0].labels).toEqual([custom.id]);
    const preferences = (
      await app.inject("/api/preferences?dashboard=2")
    ).json();
    expect(preferences.theme).toBe(scope === "all" ? "dark" : "neutral");
    expect(preferences.initialized).toBe(true);
    expect(preferences.alwaysShowMessageTime).toBe(scope !== "all");
    expect(preferences.dashboard).toMatchObject(
      scope === "all"
        ? { sort: "attention", compact: true, grouped: false, subthreads: true }
        : { sort: "date", compact: false, grouped: true, subthreads: false },
    );
    expect((await app.inject(url)).json().manualAlert).toBe(true);
  },
);

it.each([
  ["replace", "selected"],
  ["merge", "selected"],
  ["replace", "all"],
  ["merge", "all"],
] as const)(
  "%s imports a complete subthread project from a %s export",
  async (mode, scope) => {
    const accent = scope === "selected" ? "linen" : "ocean-gradient";
    const root = (
      await app.inject({
        method: "POST",
        url: "/api/chats",
        payload: { title: "Website", accent },
      })
    ).json();
    const other = (
      await app.inject({
        method: "POST",
        url: "/api/chats",
        payload: { title: "Other project", accent: "moss" },
      })
    ).json();
    const rootForm = new FormData();
    rootForm.set("body", "Main context");
    const rootNote = (
      await app.inject({
        method: "POST",
        url: `/api/chats/${root.id}/notes`,
        payload: rootForm,
      })
    ).json();
    const childResponse = await app.inject({
      method: "POST",
      url: `/api/chats/${root.id}/subthreads`,
      payload: { title: "Website", sourceNoteId: rootNote.id },
    });
    expect(childResponse.statusCode, childResponse.body).toBe(201);
    const child = childResponse.json();
    const form = new FormData();
    form.set("body", "Pricing context");
    form.append("files", new File(["child attachment"], "child.txt"));
    const childNote = (
      await app.inject({
        method: "POST",
        url: `/api/chats/${child.id}/notes`,
        payload: form,
      })
    ).json();
    const sibling = (
      await app.inject({
        method: "POST",
        url: `/api/chats/${child.id}/subthreads`,
        payload: { title: "Experiment", sourceNoteId: childNote.id },
      })
    ).json();
    await app.inject({
      method: "DELETE",
      url: `/api/chats/${root.id}/notes/${rootNote.id}`,
    });
    await app.inject({ method: "PUT", url: `/api/chats/${child.id}/archive` });
    await app.inject({ method: "PUT", url: `/api/chats/${child.id}/alert` });
    const exported = await app.inject({
      method: "POST",
      url: "/api/database/export",
      payload: { selection: scope === "all" ? "all" : [root.id] },
    });
    expect(exported.statusCode, exported.body).toBe(200);
    const backup = exported.rawPayload;
    const previewResponse = await app.inject({
      method: "POST",
      url: "/api/database/import/preview",
      headers: { "content-type": "application/octet-stream" },
      payload: backup,
    });
    expect(previewResponse.statusCode, previewResponse.body).toBe(200);
    const preview = previewResponse.json();
    expect(preview.projects).toHaveLength(scope === "all" ? 2 : 1);
    expect(
      preview.projects.find(
        (project: { id: string }) => project.id === root.id,
      ),
    ).toMatchObject({ messageCount: 1, attachmentCount: 1 });
    expect(
      preview.projects.some(
        (project: { id: string }) =>
          project.id === child.id || project.id === sibling.id,
      ),
    ).toBe(false);
    const imported = await app.inject({
      method: "POST",
      url: "/api/database/import",
      payload: importForm(backup, {
        mode,
        selection: [root.id],
        digest: preview.digest,
      }),
    });
    expect(imported.statusCode, imported.body).toBe(200);
    expect(imported.json().importedCount).toBe(1);
    expect(imported.json().renames).toHaveLength(mode === "merge" ? 1 : 0);
    const chats = (await app.inject("/api/chats")).json();
    const newRoot = chats.find(
      (chat: { id: string; projectId: string | null }) =>
        chat.projectId === null &&
        chat.id !== other.id &&
        (mode === "replace" || chat.id !== root.id),
    );
    expect(newRoot?.accent).toBe(accent);
    const project = (
      await app.inject(`/api/chats/${newRoot.id}/project`)
    ).json();
    expect(project).toHaveLength(3);
    const copiedChild = project.find(
      (chat: { projectId: string | null; title: string }) =>
        chat.projectId === newRoot.id && chat.title === "Website",
    );
    const copiedSibling = project.find(
      (chat: { title: string }) => chat.title === "Experiment",
    );
    const copiedMain = project.find(
      (chat: { id: string }) => chat.id === newRoot.id,
    );
    expect(copiedChild).toMatchObject({
      accent,
      manualAlert: true,
      projectId: newRoot.id,
      origin: {
        sourceChatId: newRoot.id,
        sourceNoteId: null,
        sourceNoteCreatedAt: rootNote.createdAt,
        sourceNotePositionId: rootNote.id,
      },
    });
    expect(copiedMain.notes).toEqual([]);
    expect(copiedChild.archivedAt).not.toBeNull();
    expect(copiedChild.notes[0].attachments).toHaveLength(1);
    expect(copiedSibling).toMatchObject({
      projectId: newRoot.id,
      origin: {
        sourceChatId: copiedChild.id,
        sourceNoteId: copiedChild.notes[0].id,
      },
    });
    expect(copiedSibling.notes).toEqual([]);
    expect(copiedChild.id === child.id).toBe(mode === "replace");
    expect(copiedSibling.id === sibling.id).toBe(mode === "replace");
    expect(copiedChild.notes[0].id === childNote.id).toBe(mode === "replace");
    await app.close();
    const path = join(directory, "on-track.sqlite");
    app = buildApp({ database: openDatabase(path), databasePath: path });
    expect(
      (await app.inject(`/api/chats/${copiedSibling.id}/project`)).json(),
    ).toEqual(project);
  },
);

it("does not accept a child as a selected project export", async () => {
  const root = (
    await app.inject({
      method: "POST",
      url: "/api/chats",
      payload: { title: "Website", accent: "ocean" },
    })
  ).json();
  const child = (
    await app.inject({
      method: "POST",
      url: `/api/chats/${root.id}/subthreads`,
      payload: { title: "Child" },
    })
  ).json();
  const result = await app.inject({
    method: "POST",
    url: "/api/database/export",
    payload: { selection: [child.id] },
  });
  expect(result.statusCode).toBe(400);
  expect((await app.inject("/api/chats")).json()).toHaveLength(2);
});

it.each(["merge", "replace"] as const)(
  "refreshes a live search after %s without backing up its index",
  async (mode) => {
    const search = async (query: string) => {
      for (let i = 0; i < 20; i++) {
        const result = await app.inject({
          method: "POST",
          url: "/api/search/messages",
          payload: { query },
        });
        expect(result.statusCode, result.body).toBe(200);
        const page = result.json();
        if (!page.indexing) return page.hits;
      }
      throw Error("Search did not finish");
    };
    expect(await search("decision")).toHaveLength(0);
    const { a, b, backup, preview } = await fixture();
    expect(await search("decision data.txt")).toHaveLength(1);
    const extra = new FormData();
    extra.set("body", "Destination only");
    const saved = await app.inject({
      method: "POST",
      url: "/api/chats/" + b.id + "/notes",
      payload: extra,
    });
    expect(saved.statusCode).toBe(201);
    expect(await search("destination")).toHaveLength(1);
    const result = await app.inject({
      method: "POST",
      url: "/api/database/import",
      payload: importForm(backup, {
        mode,
        selection: [a.id],
        digest: preview.digest,
      }),
    });
    expect(result.statusCode, result.body).toBe(200);
    expect(await search("decision data.txt")).toHaveLength(
      mode === "merge" ? 2 : 1,
    );
    expect(await search("destination")).toHaveLength(mode === "merge" ? 1 : 0);
  },
);
