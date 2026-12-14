import {
  mkdtempSync,
  readFileSync,
  readSync,
  symlinkSync,
  rmSync,
  truncateSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { FastifyInstance } from "fastify";
import Database from "better-sqlite3";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type Mock,
} from "vitest";

import { buildApp } from "./app.js";
import { ManagedAttachmentStore } from "./attachments/managed-attachment-store.js";
import { openDatabase } from "./db/database.js";
import { MaintenanceGate } from "./database-transfer/maintenance-gate.js";
import type { StagedUpload } from "./database-transfer/staged-upload.js";
import type { NativeFileActions } from "./native-file-actions.js";

function noteForm(input: {
  body?: string;
  sender?: string | null;
  createdAt?: number;
  replaceAttachments?: boolean;
}): FormData {
  const form = new FormData();
  if (input.body !== undefined) form.set("body", input.body);
  if (input.sender !== undefined) form.set("sender", input.sender ?? "");
  if (input.createdAt !== undefined) {
    form.set("createdAt", String(input.createdAt));
  }
  if (input.replaceAttachments) form.set("replaceAttachments", "true");
  return form;
}

describe("local project-chat API", () => {
  let directory: string;
  let app: FastifyInstance;
  let sequence: number;
  let maintenanceGate: MaintenanceGate;
  let exportDirectoryCleanup: Mock<(path: string) => void>;
  let stagedUploadCleanup: Mock<(staged: StagedUpload) => void>;
  let nativeFileActions: NativeFileActions;

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), "threadstr-api-"));
    sequence = 0;
    exportDirectoryCleanup = vi.fn((path: string) =>
      rmSync(path, { recursive: true, force: true }),
    );
    stagedUploadCleanup = vi.fn((staged: { dispose(): void }) =>
      staged.dispose(),
    );
    nativeFileActions = {
      supported: true,
      platform: "darwin",
      open: vi.fn(async () => undefined),
      reveal: vi.fn(async () => undefined),
    };
    maintenanceGate = new MaintenanceGate();
    app = buildApp({
      maintenanceGate,
      database: openDatabase(join(directory, "on-track.sqlite")),
      databasePath: join(directory, "on-track.sqlite"),
      idFactory: () => `id-${++sequence}`,
      clock: () => 1_000 + sequence,
      exportDirectoryCleanup,
      stagedUploadCleanup,
      nativeFileActions,
    });
  });

  afterEach(async () => {
    await app.close();
    rmSync(directory, { recursive: true, force: true });
  });

  it("writes one scoped task status, acknowledges retries and rejects stale or invalid writes", async () => {
    const chat = (
      await app.inject({
        method: "POST",
        url: "/api/chats",
        payload: { title: "Work", accent: "ocean" },
      })
    ).json();
    const original = noteForm({ sender: "Maya", createdAt: 42 });
    original.append("files", new File(["map"], "map.txt"));
    const note = (
      await app.inject({
        method: "POST",
        url: `/api/chats/${chat.id}/notes`,
        payload: original,
      })
    ).json();
    const route = `/api/chats/${chat.id}/notes/${note.id}`;
    const set = (expected: string | null, status: string | null) =>
      app.inject({
        method: "PUT",
        url: route + "/task-status",
        payload: { expected, status },
      });
    const read = async () =>
      (await app.inject({ url: "/api/chats/" + chat.id })).json().notes[0];
    expect((await set(null, "in_progress")).json()).toEqual({
      taskStatus: "in_progress",
    });
    expect(note.taskStatus).toBeNull();
    await app.inject({ method: "PUT", url: route + "/labels/pin" });
    expect(await read()).toMatchObject({
      taskStatus: "in_progress",
      labels: ["pin", "todo"],
      sender: "Maya",
      createdAt: 42,
      attachments: [{ id: note.attachments[0].id }],
    });
    expect((await set(null, "in_progress")).statusCode).toBe(200);
    const conflict = await set(null, "done");
    expect(conflict.statusCode).toBe(409);
    expect(conflict.json()).toMatchObject({
      code: "task_status_conflict",
      taskStatus: "in_progress",
    });
    for (const payload of [
      { expected: null, status: "open" },
      { status: "done" },
      { expected: "in_progress" },
      { expected: "in_progress", status: "done", chatId: chat.id },
    ]) {
      expect(
        (
          await app.inject({
            method: "PUT",
            url: route + "/task-status",
            payload,
          })
        ).statusCode,
      ).toBe(400);
    }
    const other = (
      await app.inject({
        method: "POST",
        url: "/api/chats",
        payload: { title: "Other project", accent: "iris" },
      })
    ).json();
    expect(
      (
        await app.inject({
          method: "PUT",
          url: `/api/chats/${other.id}/notes/${note.id}/task-status`,
          payload: { expected: "in_progress", status: "done" },
        })
      ).statusCode,
    ).toBe(404);
    expect((await read()).taskStatus).toBe("in_progress");
    expect((await set("in_progress", "done")).json()).toEqual({
      taskStatus: "done",
    });
    expect((await set("done", null)).json()).toEqual({ taskStatus: null });
    expect((await read()).labels).toEqual(["pin"]);
  });

  it("allows finishing disabled tasks and prevents a legacy Todo toggle from erasing a progressed task", async () => {
    const chat = (
      await app.inject({
        method: "POST",
        url: "/api/chats",
        payload: { title: "Work", accent: "ocean" },
      })
    ).json();
    const note = (
      await app.inject({
        method: "POST",
        url: `/api/chats/${chat.id}/notes`,
        payload: noteForm({ body: "Prepare" }),
      })
    ).json();
    const route = `/api/chats/${chat.id}/notes/${note.id}`;
    const old = (method: "PUT" | "DELETE") =>
      app.inject({ method, url: route + "/labels/todo" });
    const set = (expected: string | null, status: string | null) =>
      app.inject({
        method: "PUT",
        url: route + "/task-status",
        payload: { expected, status },
      });
    expect((await old("PUT")).json()).toEqual(["todo"]);
    expect((await set("todo", "in_progress")).statusCode).toBe(200);
    await app.inject({
      method: "PATCH",
      url: "/api/chats/" + chat.id,
      payload: { enabledLabels: [] },
    });
    expect((await old("PUT")).json()).toEqual(["todo"]);
    expect((await old("DELETE")).statusCode).toBe(409);
    expect((await set("in_progress", "done")).statusCode).toBe(200);
    expect((await old("DELETE")).statusCode).toBe(409);
    expect((await set("done", "todo")).statusCode).toBe(200);
    expect((await old("DELETE")).json()).toEqual([]);
    expect((await old("DELETE")).json()).toEqual([]);
    expect((await set(null, "done")).statusCode).toBe(400);
    expect((await old("PUT")).statusCode).toBe(400);
  });

  it("rejects a stale conditional note body and retains metadata and files", async () => {
    const chat = (
      await app.inject({
        method: "POST",
        url: "/api/chats",
        payload: { title: "Tasks", accent: "ocean" },
      })
    ).json();
    const body = "- [ ] Write\n- [ ] Read";
    const original = noteForm({ body, sender: "Frank", createdAt: 13 });
    original.append("files", new File(["keep"], "keep.txt"));
    const note = (
      await app.inject({
        method: "POST",
        url: `/api/chats/${chat.id}/notes`,
        payload: original,
      })
    ).json();
    const url = `/api/chats/${chat.id}/notes/${note.id}`;
    await app.inject({ method: "PUT", url: url + "/labels/pin" });
    const save = (next: string, expectedBody = body) => {
      const form = new FormData();
      form.set("bodyChange", JSON.stringify({ body: next, expectedBody }));
      return app.inject({ method: "PATCH", url, payload: form });
    };
    const first = body.replace("[ ]", "[x]");
    expect((await save(first)).json()).toMatchObject({
      body: first,
      createdAt: 13,
      sender: "Frank",
      labels: ["pin"],
      attachments: [{ id: note.attachments[0].id }],
    });
    expect((await save("older manual edit")).statusCode).toBe(409);
    expect(
      (await app.inject({ url: `/api/chats/${chat.id}` })).json().notes[0].body,
    ).toBe(first);
    expect((await save("corrected", ` ${first} `)).statusCode).toBe(409);
    expect((await save("  corrected note  ", first)).json().body).toBe(
      "corrected note",
    );
    expect(
      (
        await app.inject({
          method: "POST",
          url: "/api/database/export",
          payload: { selection: "all" },
        })
      ).statusCode,
    ).toBe(200);
  });

  it.each(["file", "time", "sender"])(
    "preserves a concurrent %s change when saving an older edit",
    async (field) => {
      await app.inject({
        method: "POST",
        url: "/api/chats",
        payload: { title: "Edits", accent: "ocean" },
      });
      const original = { body: "Original", createdAt: 42, sender: "Jo" };
      const url = "/api/chats/id-1/notes";
      const note = (
        await app.inject({ method: "POST", url, payload: noteForm(original) })
      ).json();
      const patch = (form: FormData) =>
        app.inject({
          method: "PATCH",
          url: url + "/" + note.id,
          payload: form,
        });
      const other = noteForm({
        ...original,
        createdAt: field === "time" ? 43 : 42,
        sender: field === "sender" ? "Mo" : "Jo",
      });
      if (field === "file")
        other.append("files", new File(["keep"], "new.txt"));
      const saved = await patch(other);
      expect(saved.statusCode).toBe(200);
      const current = saved.json();
      const edit = (expectedMetadata: unknown) => {
        const form = noteForm({
          createdAt: 42,
          sender: "Jo",
          replaceAttachments: true,
        });
        form.set(
          "bodyChange",
          JSON.stringify({
            body: "Edited",
            expectedBody: "Original",
            expectedMetadata,
          }),
        );
        return patch(form);
      };
      const snapshot = { createdAt: 42, sender: "Jo", attachmentIds: [] };
      expect((await edit(snapshot)).statusCode).toBe(409);
      const refreshed = (await app.inject({ url: "/api/chats/id-1" })).json()
        .notes[0];
      expect(refreshed).toMatchObject({
        body: "Original",
        createdAt: current.createdAt,
        sender: current.sender,
        attachments: current.attachments,
      });
      if (field === "file")
        expect(refreshed.attachments[0].status).toBe("available");
      expect(
        (await edit({ ...snapshot, attachmentIds: Array(11).fill("id") }))
          .statusCode,
      ).toBe(400);
      expect(
        (
          await edit({
            createdAt: current.createdAt,
            sender: current.sender,
            attachmentIds: current.attachments.map(
              (file: { id: string }) => file.id,
            ),
          })
        ).statusCode,
      ).toBe(200);
    },
  );

  it("copies, moves and deletes whole message selections across conversations", async () => {
    const create = async (title: string) =>
      (
        await app.inject({
          method: "POST",
          url: "/api/chats",
          payload: { title, accent: "ocean" },
        })
      ).json().id as string;
    const source = await create("Source");
    const target = await create("Target");
    const add = async (body: string) =>
      (
        await app.inject({
          method: "POST",
          url: `/api/chats/${source}/notes`,
          payload: noteForm({ body, sender: "Maya", createdAt: 420 }),
        })
      ).json().id as string;
    const first = await add("First");
    const second = await add("Second");
    const changeStatus = (expected: string | null, status: string) =>
      app.inject({
        method: "PUT",
        url: `/api/chats/${source}/notes/${first}/task-status`,
        payload: { expected, status },
      });
    expect((await changeStatus(null, "in_progress")).statusCode).toBe(200);
    await app.inject({
      method: "PUT",
      url: `/api/chats/${source}/notes/${first}/labels/pin`,
    });
    const batch = (chatId: string, payload: Record<string, unknown>) =>
      app.inject({
        method: "POST",
        url: `/api/chats/${chatId}/notes/batch`,
        payload,
      });
    const notes = async (chatId: string) =>
      (await app.inject({ url: `/api/chats/${chatId}` })).json().notes as {
        id: string;
        body: string;
      }[];
    const transfer = { noteIds: [second, first], destinationChatId: target };
    expect(
      (await batch(source, { action: "copy", ...transfer })).statusCode,
    ).toBe(204);
    const copies = await notes(target);
    expect(copies).toMatchObject([
      {
        body: "First",
        createdAt: 420,
        sender: "Maya",
        labels: ["pin", "todo"],
        taskStatus: "in_progress",
      },
      {
        body: "Second",
        createdAt: 420,
        sender: "Maya",
        labels: [],
        taskStatus: null,
      },
    ]);
    expect(copies.map((n) => n.id)).not.toContain(first);
    expect(await notes(source)).toHaveLength(2);
    expect((await changeStatus("in_progress", "done")).statusCode).toBe(200);
    expect(
      (await batch(source, { action: "move", ...transfer })).statusCode,
    ).toBe(204);
    expect(await notes(source)).toHaveLength(0);
    expect((await notes(target)).find((n) => n.id === first)).toMatchObject({
      taskStatus: "done",
    });
    expect((await notes(target)).map((n) => n.id)).toEqual(
      expect.arrayContaining([first, second]),
    );
    expect(
      (await batch(target, { action: "delete", noteIds: [first, second] }))
        .statusCode,
    ).toBe(204);
    expect(await notes(target)).toEqual(copies);
    expect(
      (
        await batch(target, {
          action: "delete",
          noteIds: [copies[0].id, first],
        })
      ).statusCode,
    ).toBe(404);
    expect(await notes(target)).toEqual(copies);
    expect(
      (
        await batch(target, {
          action: "move",
          noteIds: [copies[0].id],
          destinationChatId: target,
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (
        await batch(target, {
          action: "copy",
          noteIds: [copies[0].id, copies[0].id],
          destinationChatId: source,
        })
      ).statusCode,
    ).toBe(400);
  });

  it("creates scoped subthreads and reads the same whole project from every conversation", async () => {
    const rootResponse = await app.inject({
      method: "POST",
      url: "/api/chats",
      payload: { title: "Website", accent: "ocean" },
    });
    const root = rootResponse.json();
    expect(root).toMatchObject({ projectId: null, origin: null });
    const firstResponse = await app.inject({
      method: "POST",
      url: `/api/chats/${root.id}/subthreads`,
      payload: { title: "Navigation" },
    });
    expect(firstResponse.statusCode).toBe(201);
    const first = firstResponse.json();
    const note = (
      await app.inject({
        method: "POST",
        url: `/api/chats/${first.id}/notes`,
        payload: noteForm({ body: "Origin text" }),
      })
    ).json();
    const secondResponse = await app.inject({
      method: "POST",
      url: `/api/chats/${first.id}/subthreads`,
      payload: { title: "Review", sourceNoteId: note.id },
    });
    expect(secondResponse.statusCode).toBe(201);
    const second = secondResponse.json();
    expect(second).toMatchObject({
      projectId: root.id,
      origin: { sourceChatId: first.id, sourceNoteId: note.id },
    });
    const detail = (
      await app.inject({ url: `/api/chats/${second.id}` })
    ).json();
    expect(detail.notes).toEqual([]);
    const unrelated = (
      await app.inject({
        method: "POST",
        url: "/api/chats",
        payload: { title: "Unrelated", accent: "iris" },
      })
    ).json();
    await app.inject({ method: "PUT", url: `/api/chats/${first.id}/archive` });
    const project = (
      await app.inject({ url: `/api/chats/${second.id}/project` })
    ).json();
    expect(project.map((chat: { id: string }) => chat.id).sort()).toEqual(
      [root.id, first.id, second.id].sort(),
    );
    expect(
      (
        await app.inject({
          method: "PATCH",
          url: `/api/chats/${second.id}`,
          payload: { accent: "coral" },
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (
        await app.inject({
          method: "POST",
          url: `/api/chats/${unrelated.id}/subthreads`,
          payload: { title: "Wrong source", sourceNoteId: note.id },
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (
        await app.inject({
          method: "POST",
          url: `/api/chats/${root.id}/subthreads`,
          payload: { title: " ", sourceNoteId: note.id },
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (
        await app.inject({
          method: "POST",
          url: `/api/chats/${root.id}/subthreads`,
          payload: { title: "Bad", projectId: unrelated.id },
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (await app.inject({ url: "/api/chats/missing/project" })).statusCode,
    ).toBe(404);
    expect(
      (
        await app.inject({
          method: "POST",
          url: "/api/chats/missing/subthreads",
          payload: { title: "Missing" },
        })
      ).statusCode,
    ).toBe(404);
  });

  it("creates five short custom labels, preserves assignments on rename/disable, and rejects stale edits", async () => {
    const created = (
      await app.inject({
        method: "POST",
        url: "/api/chats",
        payload: { title: "Labels", accent: "ocean" },
      })
    ).json();
    const url = `/api/chats/${created.id}`;
    const configuration = {
      revision: 0,
      labels: [
        { id: "pin", name: "Pin", symbol: null, enabled: true },
        { id: "attention", name: "Attention", symbol: null, enabled: true },
        { id: "todo", name: "Todo", symbol: null, enabled: true },
        { id: "decision", name: "Decision", symbol: null, enabled: false },
        {
          id: "open-question",
          name: "Open question",
          symbol: null,
          enabled: false,
        },
        { id: "risk", name: "Risk", symbol: "⚠️", enabled: false },
        { id: "milestone", name: "Milestone", symbol: "🎖️", enabled: true },
        { name: "Review", symbol: "👨‍👩‍👧‍👦", enabled: true },
      ],
    };
    const save = await app.inject({
      method: "PATCH",
      url,
      payload: { labelConfiguration: configuration },
    });
    expect(save.statusCode).toBe(200);
    expect(
      (
        await app.inject({
          method: "PATCH",
          url,
          payload: { labelConfiguration: configuration, enabledLabels: [] },
        })
      ).statusCode,
    ).toBe(400);
    const project = save.json();
    const custom = project.labelDefinitions.find(
      (label: { name: string }) => label.name === "Review",
    );
    expect(custom.id).toMatch(/^custom-/);
    const note = (
      await app.inject({
        method: "POST",
        url: `${url}/notes`,
        payload: noteForm({ body: "Review me" }),
      })
    ).json();
    expect(
      (
        await app.inject({
          method: "PUT",
          url: `${url}/notes/${note.id}/labels/${custom.id}`,
        })
      ).statusCode,
    ).toBe(200);
    const labels = project.labelDefinitions.map(
      (label: {
        id: string;
        name: string;
        symbol: string | null;
        enabled: boolean;
      }) => ({
        id: label.id,
        name: label.id === custom.id ? "Checked" : label.name,
        symbol: label.symbol,
        enabled: label.id === custom.id ? false : label.enabled,
      }),
    );
    expect(
      (
        await app.inject({
          method: "PATCH",
          url,
          payload: {
            labelConfiguration: {
              revision: project.labelConfigurationRevision,
              labels,
            },
          },
        })
      ).statusCode,
    ).toBe(200);
    const detail = (await app.inject({ method: "GET", url })).json();
    expect(detail.notes[0].labels).toContain(custom.id);
    expect(detail.labelDefinitions.at(-1)).toMatchObject({
      id: custom.id,
      name: "Checked",
      enabled: false,
    });
    expect(
      (
        await app.inject({
          method: "PATCH",
          url,
          payload: { labelConfiguration: configuration },
        })
      ).statusCode,
    ).toBe(409);
    expect(
      (
        await app.inject({
          method: "PATCH",
          url,
          payload: {
            labelConfiguration: {
              ...configuration,
              revision: 2,
              labels: [
                ...labels,
                { name: "123456789", symbol: null, enabled: true },
              ],
            },
          },
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (
        await app.inject({
          method: "PATCH",
          url,
          payload: {
            labelConfiguration: {
              revision: 2,
              labels: [
                ...labels,
                ...Array.from({ length: 5 }, (_, i) => ({
                  name: `Extra${i}`,
                  symbol: null,
                  enabled: true,
                })),
              ],
            },
          },
        })
      ).statusCode,
    ).toBe(400);
  });

  it("sets a manual alert independently on each conversation without changing activity or Attention", async () => {
    const root = (
      await app.inject({
        method: "POST",
        url: "/api/chats",
        payload: { title: "Root", accent: "ocean" },
      })
    ).json();
    expect(root.manualAlert).toBe(false);
    const child = (
      await app.inject({
        method: "POST",
        url: `/api/chats/${root.id}/subthreads`,
        payload: { title: "Child" },
      })
    ).json();
    const url = `/api/chats/${child.id}`;
    for (const method of ["PUT", "PUT", "DELETE"] as const) {
      const response = await app.inject({ method, url: `${url}/alert` });
      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual({ manualAlert: method === "PUT" });
      expect((await app.inject(url)).json()).toMatchObject({
        manualAlert: method === "PUT",
        latestAttentionAt: null,
        updatedAt: child.updatedAt,
      });
      expect(
        (await app.inject(`/api/chats/${root.id}`)).json().manualAlert,
      ).toBe(false);
    }
    expect(
      (await app.inject({ method: "PUT", url: "/api/chats/missing/alert" }))
        .statusCode,
    ).toBe(404);
  });

  it("keeps the strict schema-16 preference responses usable alongside a dashboard client", async () => {
    const legacy = {
      theme: "light",
      initialized: false,
      showExamples: true,
      alwaysShowMessageTime: true,
      collapsedSections: {
        Pinned: false,
        Projects: false,
        Archive: false,
        Examples: false,
      },
    };
    const path = "/api/preferences";
    expect((await app.inject(path)).json()).toEqual(legacy);
    const initialized = await app.inject({
      method: "POST",
      url: path + "/initialize",
      payload: { theme: "dark" },
    });
    const dark = { ...legacy, theme: "dark", initialized: true };
    expect(initialized.json()).toEqual(dark);
    const dashboard = {
      sort: "date",
      reversed: true,
      compact: true,
      grouped: false,
    };
    const saved = await app.inject({
      method: "PATCH",
      url: path + "?dashboard=1",
      payload: { dashboard },
    });
    expect(saved.json()).toEqual({ ...dark, dashboard });
    const patched = await app.inject({
      method: "PATCH",
      url: path,
      payload: { alwaysShowMessageTime: false },
    });
    const shared = { ...dark, alwaysShowMessageTime: false };
    expect(patched.json()).toEqual(shared);
    expect((await app.inject(path + "?dashboard=1")).json()).toEqual({
      ...shared,
      dashboard,
    });
    const reinitialized = await app.inject({
      method: "POST",
      url: path + "/initialize?dashboard=1",
      payload: {},
    });
    expect(reinitialized.json()).toEqual({ ...shared, dashboard });
    expect((await app.inject(path + "/bootstrap.js")).body).not.toContain(
      '"dashboard":',
    );
    expect(
      (await app.inject(path + "/bootstrap.js?dashboard=1")).body,
    ).toContain(JSON.stringify(dashboard));
  });

  it("preserves nested rows across schema-17 dashboard writes and exposes them to schema-18 clients", async () => {
    const path = "/api/preferences";
    const newVersion = path + "?dashboard=2";
    const first = await app.inject({
      method: "POST",
      url: path + "/initialize?dashboard=2",
      payload: { dashboard: { grouped: true, subthreads: true } },
    });
    expect(first.statusCode).toBe(200);
    expect(first.json().dashboard).toMatchObject({
      grouped: true,
      subthreads: true,
    });
    const previous = {
      sort: "date",
      reversed: false,
      compact: true,
      grouped: false,
    };
    const changed = await app.inject({
      method: "PATCH",
      url: path + "?dashboard=1",
      payload: { dashboard: previous },
    });
    expect(changed.json().dashboard).toEqual(previous);
    expect((await app.inject(path + "?dashboard=1")).json().dashboard).toEqual(
      previous,
    );
    expect(
      (await app.inject(path + "/bootstrap.js?dashboard=1")).body,
    ).not.toContain('"subthreads"');
    expect((await app.inject(newVersion)).json().dashboard).toEqual({
      ...previous,
      subthreads: true,
    });
    expect(
      (await app.inject(path + "/bootstrap.js?dashboard=2")).body,
    ).toContain('"subthreads":true');
    const invalid = await app.inject({
      method: "PATCH",
      url: newVersion,
      payload: { dashboard: { subthreads: "false" } },
    });
    expect(invalid.statusCode).toBe(400);
    const saved = await app.inject({
      method: "PATCH",
      url: newVersion,
      payload: { dashboard: { grouped: true } },
    });
    expect(saved.json().dashboard).toEqual({
      ...previous,
      grouped: true,
      subthreads: true,
    });
  });

  it("persists workspace preferences and lets the database win over stale browser initialization", async () => {
    const get = await app.inject({ method: "GET", url: "/api/preferences" });
    expect(get.statusCode).toBe(200);
    expect(get.json()).toMatchObject({
      theme: "light",
      initialized: false,
      alwaysShowMessageTime: true,
    });
    const initialized = await app.inject({
      method: "POST",
      url: "/api/preferences/initialize",
      payload: {
        theme: "dark",
        showExamples: false,
        alwaysShowMessageTime: false,
        collapsedSections: { Projects: true },
      },
    });
    expect(initialized.json()).toMatchObject({
      theme: "dark",
      initialized: true,
      showExamples: false,
      alwaysShowMessageTime: false,
    });
    await app.inject({
      method: "POST",
      url: "/api/preferences/initialize",
      payload: { theme: "light" },
    });
    await app.inject({
      method: "PATCH",
      url: "/api/preferences",
      payload: { collapsedSections: { Archive: true } },
    });
    const saved = (
      await app.inject({ method: "GET", url: "/api/preferences" })
    ).json();
    expect(saved).toMatchObject({
      theme: "dark",
      showExamples: false,
      alwaysShowMessageTime: false,
      collapsedSections: {
        Projects: true,
        Archive: true,
        Pinned: false,
        Examples: false,
      },
    });
    const bootstrap = await app.inject({
      method: "GET",
      url: "/api/preferences/bootstrap.js",
    });
    expect(bootstrap.headers["cache-control"]).toBe("no-store");
    expect(bootstrap.headers["content-type"]).toContain("javascript");
    expect(bootstrap.body).toContain('"theme":"dark"');
    expect(
      (
        await app.inject({
          method: "PATCH",
          url: "/api/preferences",
          payload: { theme: "pink" },
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (
        await app.inject({
          method: "PATCH",
          url: "/api/preferences",
          payload: { alwaysShowMessageTime: "false" },
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (
        await app.inject({
          method: "PATCH",
          url: "/api/preferences",
          payload: { unknown: true },
        })
      ).statusCode,
    ).toBe(400);
    await app.close();
    app = buildApp({
      database: openDatabase(join(directory, "on-track.sqlite")),
      databasePath: join(directory, "on-track.sqlite"),
    });
    expect(
      (await app.inject({ method: "GET", url: "/api/preferences" })).json(),
    ).toEqual(saved);
  });

  it("exposes safe Home information without contacting a release service", async () => {
    const response = await app.inject({ method: "GET", url: "/api/home/info" });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ version: null, installation: "manual" });
  });

  it("archives projects independently of edits and rejects pinning until restored", async () => {
    const created = await app.inject({
      method: "POST",
      url: "/api/chats",
      payload: { title: "Archive me", accent: "ocean" },
    });
    const project = created.json();
    const url = `/api/chats/${project.id}`;
    await app.inject({ method: "PUT", url: `${url}/pin` });
    const archived = await app.inject({ method: "PUT", url: `${url}/archive` });
    expect(archived.statusCode).toBe(200);
    expect(archived.json()).toEqual({
      archivedAt: expect.any(Number),
      pinnedAt: null,
    });
    expect(
      (await app.inject({ method: "PUT", url: `${url}/archive` })).json(),
    ).toEqual(archived.json());
    expect((await app.inject({ method: "GET", url })).json()).toMatchObject({
      updatedAt: project.updatedAt,
      ...archived.json(),
    });
    expect(
      (await app.inject({ method: "PUT", url: `${url}/pin` })).statusCode,
    ).toBe(409);
    expect(
      (
        await app.inject({
          method: "PATCH",
          url,
          payload: { title: "Still editable" },
        })
      ).json(),
    ).toMatchObject({ title: "Still editable", ...archived.json() });
    expect(
      (await app.inject({ method: "DELETE", url: `${url}/archive` })).json(),
    ).toEqual({ archivedAt: null, pinnedAt: null });
    expect(
      (await app.inject({ method: "DELETE", url: `${url}/archive` })).json(),
    ).toEqual({ archivedAt: null, pinnedAt: null });
    expect(
      (await app.inject({ method: "PUT", url: `${url}/pin` })).statusCode,
    ).toBe(200);
    for (const method of ["PUT", "DELETE"] as const) {
      expect(
        (await app.inject({ method, url: "/api/chats/missing/archive" }))
          .statusCode,
      ).toBe(404);
      expect(
        (
          await app.inject({
            method,
            url: `${url}/archive`,
            headers: { origin: "https://example.com" },
          })
        ).statusCode,
      ).toBe(403);
    }
  });

  it("creates and customizes through JSON and appends through multipart", async () => {
    const created = await app.inject({
      method: "POST",
      url: "/api/chats",
      headers: { host: "127.0.0.1:4173", origin: "http://127.0.0.1:4173" },
      payload: { title: "  Migration  ", accent: "amber" },
    });

    expect(created.statusCode).toBe(201);
    expect(created.json()).toMatchObject({
      id: "id-1",
      title: "Migration",
      accent: "amber",
      collapseLongMessages: true,
    });

    const updated = await app.inject({
      method: "PATCH",
      url: "/api/chats/id-1",
      headers: { host: "127.0.0.1:4173", origin: "http://127.0.0.1:4173" },
      payload: {
        title: "Migration plan",
        accent: "ocean",
        collapseLongMessages: false,
      },
    });
    expect(updated.statusCode).toBe(200);

    const note = await app.inject({
      method: "POST",
      url: "/api/chats/id-1/notes",
      headers: { host: "127.0.0.1:4173", origin: "http://127.0.0.1:4173" },
      payload: noteForm({
        body: "Decision:\nShip the thin slice.",
        sender: "  Maya Chen  ",
      }),
    });
    expect(note.statusCode).toBe(201);

    const detail = await app.inject({
      method: "GET",
      url: "/api/chats/id-1",
      headers: { host: "localhost:4173" },
    });
    expect(detail.statusCode).toBe(200);
    expect(detail.json()).toMatchObject({
      title: "Migration plan",
      accent: "ocean",
      collapseLongMessages: false,
      notes: [
        {
          id: "id-2",
          body: "Decision:\nShip the thin slice.",
          sender: "Maya Chen",
        },
      ],
    });
  });

  it("distinguishes an omitted sender from switching a message back to You", async () => {
    await app.inject({
      method: "POST",
      url: "/api/chats",
      headers: { host: "localhost:4173", origin: "http://localhost:4173" },
      payload: { title: "Launch", accent: "ocean" },
    });
    await app.inject({
      method: "POST",
      url: "/api/chats/id-1/notes",
      headers: { host: "localhost:4173", origin: "http://localhost:4173" },
      payload: noteForm({ body: "First", sender: "Maya Chen" }),
    });

    const bodyOnly = await app.inject({
      method: "PATCH",
      url: "/api/chats/id-1/notes/id-2",
      headers: { host: "localhost:4173", origin: "http://localhost:4173" },
      payload: noteForm({ body: "Still participant" }),
    });
    expect(bodyOnly.json()).toMatchObject({ sender: "Maya Chen" });

    const reset = await app.inject({
      method: "PATCH",
      url: "/api/chats/id-1/notes/id-2",
      headers: { host: "localhost:4173", origin: "http://localhost:4173" },
      payload: noteForm({ sender: null }),
    });
    expect(reset.statusCode).toBe(200);
    expect(reset.json()).toMatchObject({ sender: null });
  });

  it("rejects duplicate sender fields", async () => {
    await app.inject({
      method: "POST",
      url: "/api/chats",
      headers: { host: "localhost:4173", origin: "http://localhost:4173" },
      payload: { title: "Launch", accent: "ocean" },
    });
    const form = noteForm({ body: "Update", sender: "Maya Chen" });
    form.append("sender", "Omar Haddad");

    const response = await app.inject({
      method: "POST",
      url: "/api/chats/id-1/notes",
      headers: { host: "localhost:4173", origin: "http://localhost:4173" },
      payload: form,
    });

    expect(response.statusCode).toBe(400);
  });

  it("pins projects idempotently without changing project activity", async () => {
    const created = await app.inject({
      method: "POST",
      url: "/api/chats",
      headers: { host: "localhost:4173", origin: "http://localhost:4173" },
      payload: { title: "Launch", accent: "amber" },
    });
    const originalUpdatedAt = created.json().updatedAt as number;

    const pinned = await app.inject({
      method: "PUT",
      url: "/api/chats/id-1/pin",
      headers: { host: "localhost:4173", origin: "http://localhost:4173" },
    });
    const pinnedAgain = await app.inject({
      method: "PUT",
      url: "/api/chats/id-1/pin",
      headers: { host: "localhost:4173", origin: "http://localhost:4173" },
    });
    const listed = await app.inject({
      method: "GET",
      url: "/api/chats",
      headers: { host: "localhost:4173" },
    });
    const unpinned = await app.inject({
      method: "DELETE",
      url: "/api/chats/id-1/pin",
      headers: { host: "localhost:4173", origin: "http://localhost:4173" },
    });
    const missing = await app.inject({
      method: "PUT",
      url: "/api/chats/missing/pin",
      headers: { host: "localhost:4173", origin: "http://localhost:4173" },
    });

    expect(pinned.statusCode).toBe(200);
    expect(pinned.json()).toEqual({ pinnedAt: 1_001 });
    expect(pinnedAgain.json()).toEqual(pinned.json());
    expect(listed.json()[0]).toMatchObject({
      pinnedAt: 1_001,
      updatedAt: originalUpdatedAt,
    });
    expect(unpinned.json()).toEqual({ pinnedAt: null });
    expect(missing.statusCode).toBe(404);
  });

  it("accepts an optional timestamp when appending a note", async () => {
    await app.inject({
      method: "POST",
      url: "/api/chats",
      headers: { host: "127.0.0.1:4173", origin: "http://127.0.0.1:4173" },
      payload: { title: "Backfill", accent: "amber" },
    });

    const note = await app.inject({
      method: "POST",
      url: "/api/chats/id-1/notes",
      headers: { host: "127.0.0.1:4173", origin: "http://127.0.0.1:4173" },
      payload: noteForm({ body: "From the past", createdAt: 250 }),
    });

    expect(note.statusCode).toBe(201);
    expect(note.json()).toMatchObject({
      id: "id-2",
      body: "From the past",
      createdAt: 250,
    });
  });

  it("configures project labels and applies message labels through scoped routes", async () => {
    await app.inject({
      method: "POST",
      url: "/api/chats",
      headers: { host: "localhost:4173", origin: "http://localhost:4173" },
      payload: { title: "Launch", accent: "amber" },
    });
    await app.inject({
      method: "POST",
      url: "/api/chats/id-1/notes",
      headers: { host: "localhost:4173", origin: "http://localhost:4173" },
      payload: noteForm({ body: "Prepare rollout" }),
    });

    const configured = await app.inject({
      method: "PATCH",
      url: "/api/chats/id-1",
      headers: { host: "localhost:4173", origin: "http://localhost:4173" },
      payload: { enabledLabels: ["decision", "risk"] },
    });
    expect(configured.statusCode).toBe(200);
    expect(configured.json().enabledLabels).toEqual(["decision", "risk"]);

    const applied = await app.inject({
      method: "PUT",
      url: "/api/chats/id-1/notes/id-2/labels/risk",
      headers: { host: "localhost:4173", origin: "http://localhost:4173" },
    });
    expect(applied.statusCode).toBe(200);
    expect(applied.json()).toEqual(["risk"]);
    expect(
      (
        await app.inject({
          method: "PUT",
          url: "/api/chats/id-1/notes/id-2/labels/todo",
          headers: {
            host: "localhost:4173",
            origin: "http://localhost:4173",
          },
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (
        await app.inject({
          method: "PUT",
          url: "/api/chats/other/notes/id-2/labels/pin",
          headers: {
            host: "localhost:4173",
            origin: "http://localhost:4173",
          },
        })
      ).statusCode,
    ).toBe(404);

    const removed = await app.inject({
      method: "DELETE",
      url: "/api/chats/id-1/notes/id-2/labels/risk",
      headers: { host: "localhost:4173", origin: "http://localhost:4173" },
    });
    expect(removed.statusCode).toBe(200);
    expect(removed.json()).toEqual([]);
  });

  it("creates an attachment message without exposing a download route", async () => {
    await app.inject({
      method: "POST",
      url: "/api/chats",
      headers: { host: "127.0.0.1:4173", origin: "http://127.0.0.1:4173" },
      payload: { title: "Files", accent: "amber" },
    });
    const form = new FormData();
    form.set("body", "Deck context");
    form.set("createdAt", "250");
    form.append(
      "files",
      new File([new Uint8Array([1, 2, 3])], "roadmap.pptx", {
        type: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
      }),
    );

    const note = await app.inject({
      method: "POST",
      url: "/api/chats/id-1/notes",
      headers: { host: "127.0.0.1:4173", origin: "http://127.0.0.1:4173" },
      payload: form,
    });

    expect(note.statusCode).toBe(201);
    expect(note.json()).toMatchObject({
      id: "id-2",
      body: "Deck context",
      createdAt: 250,
      attachments: [
        {
          id: "id-3",
          noteId: "id-2",
          filename: "roadmap.pptx",
          byteSize: 3,
        },
      ],
    });

    const attachment = await app.inject({
      method: "GET",
      url: "/api/chats/id-1/notes/id-2/attachments/id-3",
      headers: { host: "localhost:4173" },
    });

    expect(attachment.statusCode).toBe(404);
  });

  describe("picture previews", () => {
    const imageHeaders = {
      "sec-fetch-site": "same-origin",
      "sec-fetch-mode": "no-cors",
      "sec-fetch-dest": "image",
    };
    const png = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=",
      "base64",
    );

    async function uploadPicture(filename = "picture.PNG") {
      const chat = await app.inject({
        method: "POST",
        url: "/api/chats",
        payload: { title: "Photos", accent: "moss" },
      });
      const form = new FormData();
      form.append(
        "files",
        new File([new Uint8Array(png)], filename, {
          type: "application/octet-stream",
        }),
      );
      const note = await app.inject({
        method: "POST",
        url: `/api/chats/${chat.json().id}/notes`,
        payload: form,
      });
      expect(note.statusCode).toBe(201);
      const { id, attachments } = note.json();
      const db = new Database(join(directory, "on-track.sqlite"), {
        readonly: true,
      });
      try {
        const row = db
          .prepare("SELECT storage_path FROM note_attachments WHERE id = ?")
          .get(attachments[0].id) as { storage_path: string };
        return {
          url: `/api/chats/${chat.json().id}/notes/${id}/attachments/${attachments[0].id}/preview`,
          path: join(directory, row.storage_path),
        };
      } finally {
        db.close();
      }
    }

    it("serves the current, scoped image bytes with a verified media type", async () => {
      const { url, path } = await uploadPicture();
      const resource = await app.inject({ url, headers: imageHeaders });
      expect(resource.statusCode).toBe(200);
      expect(resource.rawPayload).toEqual(png);
      expect(resource.headers).toMatchObject({
        "content-type": "image/png",
        "cache-control": "no-store",
        "x-content-type-options": "nosniff",
        "cross-origin-resource-policy": "same-origin",
      });
      for (const segment of ["id-1", "id-2", "id-3"]) {
        expect(
          (
            await app.inject({
              url: url.replace(segment, "other"),
              headers: imageHeaders,
            })
          ).statusCode,
        ).toBe(404);
      }
      writeFileSync(path, "edited to plain text");
      expect(
        (await app.inject({ url, headers: imageHeaders })).statusCode,
      ).toBe(415);
      truncateSync(path, 12 * 1024 * 1024 + 1);
      expect(
        (await app.inject({ url, headers: imageHeaders })).statusCode,
      ).toBe(413);
      rmSync(path);
      const missing = await app.inject({ url, headers: imageHeaders });
      expect(missing.statusCode).toBe(409);
      expect(missing.json()).toMatchObject({
        code: "attachment_unavailable",
        status: "missing",
      });
      expect(missing.body).not.toContain(directory);
      expect(nativeFileActions.open).not.toHaveBeenCalled();
    });

    it("discards bytes when a picture changes while loading", async () => {
      const { url, path } = await uploadPicture();
      await app.close();
      const databasePath = join(directory, "on-track.sqlite");
      // Simulate an external editor writing into the open managed descriptor.
      let edit = true;
      const attachmentStore = new ManagedAttachmentStore(directory, {
        descriptorRead: (...args) => {
          const count = readSync(...args);
          if (edit) {
            edit = false;
            writeFileSync(path, "external edit");
          }
          return count;
        },
      });
      app = buildApp({
        database: openDatabase(databasePath),
        databasePath,
        attachmentStore,
      });
      const response = await app.inject({ url, headers: imageHeaders });
      expect(response.statusCode).toBe(409);
      expect(response.json().code).toBe("preview_changed");
      expect(response.body).not.toContain(directory);
    });

    it.runIf(process.platform !== "win32")(
      "keeps unsafe managed files outside the preview",
      async () => {
        const { url, path } = await uploadPicture();
        const other = join(directory, "other.png");
        writeFileSync(other, png);
        rmSync(path);
        symlinkSync(other, path);
        const response = await app.inject({ url, headers: imageHeaders });
        expect(response.statusCode).toBe(409);
        expect(response.json()).toMatchObject({
          code: "attachment_unavailable",
          status: "unsafe",
        });
        expect(response.body).not.toContain(directory);
      },
    );

    it("defers picture reads during restore, then serves the image", async () => {
      const { url } = await uploadPicture();
      await maintenanceGate.runRestore(async () => {
        const result = await app.inject({ url, headers: imageHeaders });
        expect(result.statusCode).toBe(503);
        expect(result.json().code).toBe("maintenance_busy");
      });
      expect(
        (await app.inject({ url, headers: imageHeaders })).statusCode,
      ).toBe(200);
    });

    it("bounds simultaneous picture responses and releases capacity after sending", async () => {
      let release!: () => void;
      const hold = new Promise<void>((resolve) => {
        release = resolve;
      });
      let outstanding = 0;
      app.addHook("onSend", async (request, reply) => {
        if (request.url.endsWith("/preview") && reply.statusCode === 200) {
          outstanding++;
          await hold;
        }
      });
      const { url } = await uploadPicture();
      const pending = Promise.all(
        Array.from({ length: 8 }, () =>
          app.inject({ url, headers: imageHeaders }),
        ),
      );
      try {
        await vi.waitFor(() => expect(outstanding).toBe(8));
        const busy = await app.inject({ url, headers: imageHeaders });
        expect(busy.statusCode).toBe(503);
        expect(busy.json().code).toBe("preview_busy");
      } finally {
        release();
      }
      expect(
        (await pending).every((response) => response.statusCode === 200),
      ).toBe(true);
      expect(
        (await app.inject({ url, headers: imageHeaders })).statusCode,
      ).toBe(200);
    });

    it("keeps ordinary file attachments outside the image resource", async () => {
      const { url } = await uploadPicture("report.pdf");
      expect(
        (await app.inject({ url, headers: imageHeaders })).statusCode,
      ).toBe(415);
    });

    it("requires a same-origin image request before resolving the attachment", async () => {
      const url = "/api/chats/a/notes/b/attachments/c/preview";
      for (const headers of [
        {},
        { ...imageHeaders, "sec-fetch-site": "none" },
        { ...imageHeaders, "sec-fetch-site": "same-site" },
        {
          ...imageHeaders,
          "sec-fetch-mode": "navigate",
          "sec-fetch-dest": "document",
        },
        { ...imageHeaders, "sec-fetch-dest": "empty" },
        { ...imageHeaders, "sec-fetch-mode": "cors" },
      ]) {
        expect((await app.inject({ url, headers })).statusCode).toBe(403);
      }
    });
  });

  it("opens and reveals scoped managed attachments through privileged routes", async () => {
    await app.inject({
      method: "POST",
      url: "/api/chats",
      headers: { host: "127.0.0.1:4173", origin: "http://127.0.0.1:4173" },
      payload: { title: "Files", accent: "amber" },
    });
    const form = new FormData();
    form.append("files", new File(["deck"], "roadmap.pptx"));
    await app.inject({
      method: "POST",
      url: "/api/chats/id-1/notes",
      headers: { host: "127.0.0.1:4173", origin: "http://127.0.0.1:4173" },
      payload: form,
    });
    const headers = {
      host: "127.0.0.1:4173",
      origin: "http://127.0.0.1:4173",
      "sec-fetch-site": "same-origin",
      "sec-fetch-mode": "cors",
      "sec-fetch-dest": "empty",
      "content-type": "application/json",
    };

    const opened = await app.inject({
      method: "POST",
      url: "/api/chats/id-1/notes/id-2/attachments/id-3/open",
      headers,
      payload: {},
    });
    const revealed = await app.inject({
      method: "POST",
      url: "/api/chats/id-1/notes/id-2/attachments/id-3/reveal",
      headers,
      payload: {},
    });

    expect(opened.statusCode).toBe(204);
    expect(revealed.statusCode).toBe(204);
    expect(nativeFileActions.open).toHaveBeenCalledOnce();
    expect(nativeFileActions.reveal).toHaveBeenCalledOnce();

    Object.defineProperty(nativeFileActions, "supported", { value: false });
    const unsupported = await app.inject({
      method: "POST",
      url: "/api/chats/id-1/notes/id-2/attachments/id-3/open",
      headers,
      payload: {},
    });
    expect(unsupported.statusCode).toBe(501);
    expect(unsupported.json()).toMatchObject({
      code: "native_action_unsupported",
    });
  });

  it.each([
    {
      name: "missing origin",
      headers: {
        "sec-fetch-site": "same-origin",
        "sec-fetch-mode": "cors",
        "sec-fetch-dest": "empty",
      },
    },
    {
      name: "mismatched origin",
      headers: {
        origin: "http://localhost:4173",
        "sec-fetch-site": "same-origin",
        "sec-fetch-mode": "cors",
        "sec-fetch-dest": "empty",
      },
    },
    {
      name: "cross-site metadata",
      headers: {
        origin: "http://127.0.0.1:4173",
        "sec-fetch-site": "cross-site",
        "sec-fetch-mode": "cors",
        "sec-fetch-dest": "empty",
      },
    },
    {
      name: "missing fetch mode",
      headers: {
        origin: "http://127.0.0.1:4173",
        "sec-fetch-site": "same-origin",
        "sec-fetch-dest": "empty",
      },
    },
  ])("rejects native action requests with $name", async ({ headers }) => {
    const response = await app.inject({
      method: "POST",
      url: "/api/chats/unknown/notes/unknown/attachments/unknown/open",
      headers: {
        host: "127.0.0.1:4173",
        "content-type": "application/json",
        ...headers,
      },
      payload: {},
    });
    expect(response.statusCode).toBe(403);
    expect(nativeFileActions.open).not.toHaveBeenCalled();
  });

  it("rejects non-empty native action bodies before launch", async () => {
    const response = await app.inject({
      method: "POST",
      url: "/api/chats/unknown/notes/unknown/attachments/unknown/open",
      headers: {
        host: "localhost:4173",
        origin: "http://localhost:4173",
        "sec-fetch-site": "same-origin",
        "sec-fetch-mode": "cors",
        "sec-fetch-dest": "empty",
        "content-type": "application/json",
      },
      payload: { path: "/tmp/unsafe" },
    });
    expect(response.statusCode).toBe(400);
    expect(nativeFileActions.open).not.toHaveBeenCalled();
  });

  it("shares a narrow native-action rate limit before service work", async () => {
    const headers = {
      host: "localhost:4173",
      origin: "http://localhost:4173",
      "sec-fetch-site": "same-origin",
      "sec-fetch-mode": "cors",
      "sec-fetch-dest": "empty",
      "content-type": "application/json",
    };
    const responses = [];
    for (let attempt = 0; attempt < 11; attempt += 1) {
      responses.push(
        await app.inject({
          method: "POST",
          url: `/api/chats/missing/notes/missing/attachments/missing/${attempt % 2 ? "open" : "reveal"}`,
          headers,
          payload: {},
        }),
      );
    }

    expect(
      responses.slice(0, 10).map((response) => response.statusCode),
    ).toEqual(Array(10).fill(404));
    expect(responses[10].statusCode).toBe(429);
    // Exhausting the launch quota must never prevent re-enabling protection.
    for (const restricted of [false, true]) {
      const response = await app.inject({
        method: "POST",
        url: "/api/preferences/attachment-opening",
        headers,
        payload: { restricted },
      });
      expect(response.statusCode).toBe(restricted ? 200 : 429);
    }
    expect(responses[10].json()).toEqual({
      code: "native_action_rate_limited",
      message: "Native file actions are temporarily rate-limited.",
    });
  });

  it("guards opt-out and requires a scoped, current confirmation for each additional file type", async () => {
    const headers = {
      host: "localhost:4173",
      origin: "http://localhost:4173",
      "sec-fetch-site": "same-origin",
      "sec-fetch-mode": "cors",
      "sec-fetch-dest": "empty",
      "content-type": "application/json",
    };
    const post = (url: string, payload: object) =>
      app.inject({ method: "POST", url, headers, payload });
    const setting = "/api/preferences/attachment-opening";
    expect(
      (await app.inject({ method: "GET", url: setting, headers })).json(),
    ).toEqual({ restricted: true });
    await post("/api/chats", { title: "Files", accent: "amber" });
    const form = new FormData();
    form.append("files", new File(["{}"], "data.json"));
    await app.inject({
      method: "POST",
      url: "/api/chats/id-1/notes",
      headers: { host: headers.host, origin: headers.origin },
      payload: form,
    });
    const base = "/api/chats/id-1/notes/id-2/attachments/id-3/";
    const actions = async () =>
      (
        await app.inject({
          method: "GET",
          url: "/api/chats/id-1",
          headers: { host: headers.host },
        })
      ).json().notes[0].attachments[0].actions;
    expect(await actions()).toMatchObject({
      open: "restricted",
      reveal: "available",
    });
    for (const url of [setting, base + "open-confirmed"]) {
      expect(
        (
          await app.inject({
            method: "POST",
            url,
            headers: { ...headers, "sec-fetch-site": "cross-site" },
            payload: { restricted: false },
          })
        ).statusCode,
      ).toBe(403);
      expect(
        (await post(url, { restricted: false, path: "untrusted" })).statusCode,
      ).toBe(400);
    }
    expect((await post(setting, { restricted: false })).json()).toEqual({
      restricted: false,
    });
    const { open, revision } = await actions();
    expect(open).toBe("confirm");
    expect(revision).toMatch(/^[a-f0-9]{64}$/);
    expect((await post(base + "open", {})).statusCode).toBe(409);
    expect(
      (await post(base + "open-confirmed", { revision: "0".repeat(64) }))
        .statusCode,
    ).toBe(409);
    expect(nativeFileActions.open).not.toHaveBeenCalled();
    expect((await post(base + "open-confirmed", { revision })).statusCode).toBe(
      204,
    );
    expect(nativeFileActions.open).toHaveBeenCalledOnce();
    expect((await post(setting, { restricted: true })).json()).toEqual({
      restricted: true,
    });
    expect((await post(base + "open-confirmed", { revision })).statusCode).toBe(
      409,
    );
    expect(nativeFileActions.open).toHaveBeenCalledOnce();
  });

  it("returns a recoverable conflict without launching blocked file types", async () => {
    await app.inject({
      method: "POST",
      url: "/api/chats",
      headers: { host: "localhost:4173", origin: "http://localhost:4173" },
      payload: { title: "Files", accent: "amber" },
    });
    const form = new FormData();
    form.append("files", new File(["run"], "INSTALLER.EXE"));
    await app.inject({
      method: "POST",
      url: "/api/chats/id-1/notes",
      headers: { host: "localhost:4173", origin: "http://localhost:4173" },
      payload: form,
    });

    const response = await app.inject({
      method: "POST",
      url: "/api/chats/id-1/notes/id-2/attachments/id-3/open",
      headers: {
        host: "localhost:4173",
        origin: "http://localhost:4173",
        "sec-fetch-site": "same-origin",
        "sec-fetch-mode": "cors",
        "sec-fetch-dest": "empty",
        "content-type": "application/json",
      },
      payload: {},
    });

    expect(response.statusCode).toBe(409);
    expect(response.body).not.toContain(directory);
    expect(nativeFileActions.open).not.toHaveBeenCalled();
  });

  it("exports attachment metadata accepted through multipart ingestion", async () => {
    await app.inject({
      method: "POST",
      url: "/api/chats",
      headers: { host: "localhost:4173", origin: "http://localhost:4173" },
      payload: { title: "Files", accent: "amber" },
    });
    const form = new FormData();
    form.append(
      "files",
      new File(["notes"], "C:notes.txt", {
        type: "text/plain; charset=utf-8",
      }),
    );
    const note = await app.inject({
      method: "POST",
      url: "/api/chats/id-1/notes",
      headers: { host: "localhost:4173", origin: "http://localhost:4173" },
      payload: form,
    });

    expect(note.statusCode).toBe(201);
    expect(note.json()).toMatchObject({
      body: "",
      attachments: [{ filename: "C:notes.txt" }],
    });
    const exported = await app.inject({
      method: "POST",
      url: "/api/database/export",
      payload: { selection: "all" },
      headers: { host: "localhost:4173" },
    });
    expect(exported.statusCode).toBe(200);
  });

  it("edits attachment messages through multipart by keeping and adding files", async () => {
    await app.inject({
      method: "POST",
      url: "/api/chats",
      headers: { host: "127.0.0.1:4173", origin: "http://127.0.0.1:4173" },
      payload: { title: "Files", accent: "amber" },
    });
    const createForm = new FormData();
    createForm.set("body", "Original");
    createForm.append("files", new File(["keep"], "keep.pdf"));
    createForm.append("files", new File(["remove"], "remove.pdf"));
    await app.inject({
      method: "POST",
      url: "/api/chats/id-1/notes",
      headers: { host: "127.0.0.1:4173", origin: "http://127.0.0.1:4173" },
      payload: createForm,
    });

    const updateForm = new FormData();
    updateForm.set("body", "Updated");
    updateForm.set("createdAt", "500");
    updateForm.append("keepAttachmentIds", "id-3");
    updateForm.append("files", new File(["new"], "new.pptx"));
    const updated = await app.inject({
      method: "PATCH",
      url: "/api/chats/id-1/notes/id-2",
      headers: { host: "127.0.0.1:4173", origin: "http://127.0.0.1:4173" },
      payload: updateForm,
    });

    expect(updated.statusCode).toBe(200);
    expect(updated.json()).toMatchObject({
      body: "Updated",
      createdAt: 500,
      attachments: [
        { id: "id-3", filename: "keep.pdf" },
        { id: "id-5", filename: "new.pptx" },
      ],
    });
  });

  it("accepts an edit that keeps the maximum attachment count", async () => {
    await app.inject({
      method: "POST",
      url: "/api/chats",
      headers: { host: "127.0.0.1:4173", origin: "http://127.0.0.1:4173" },
      payload: { title: "Maximum files", accent: "amber" },
    });
    const createForm = new FormData();
    createForm.set("body", "Original");
    for (let index = 0; index < 10; index += 1) {
      createForm.append("files", new File([String(index)], `${index}.txt`));
    }
    await app.inject({
      method: "POST",
      url: "/api/chats/id-1/notes",
      headers: { host: "127.0.0.1:4173", origin: "http://127.0.0.1:4173" },
      payload: createForm,
    });

    const updateForm = new FormData();
    updateForm.set("body", "Updated");
    updateForm.set("createdAt", "500");
    updateForm.set("replaceAttachments", "true");
    for (let id = 3; id <= 12; id += 1) {
      updateForm.append("keepAttachmentIds", `id-${id}`);
    }
    const updated = await app.inject({
      method: "PATCH",
      url: "/api/chats/id-1/notes/id-2",
      headers: { host: "127.0.0.1:4173", origin: "http://127.0.0.1:4173" },
      payload: updateForm,
    });

    expect(updated.statusCode).toBe(200);
    expect(updated.json().attachments).toHaveLength(10);
  });

  it("rejects invalid attachment edits without partially changing the message", async () => {
    await app.inject({
      method: "POST",
      url: "/api/chats",
      headers: { host: "127.0.0.1:4173", origin: "http://127.0.0.1:4173" },
      payload: { title: "Files", accent: "amber" },
    });
    const createForm = new FormData();
    createForm.set("body", "Original");
    createForm.append("files", new File(["keep"], "keep.pdf"));
    await app.inject({
      method: "POST",
      url: "/api/chats/id-1/notes",
      headers: { host: "127.0.0.1:4173", origin: "http://127.0.0.1:4173" },
      payload: createForm,
    });

    const emptyEdit = new FormData();
    expect(
      (
        await app.inject({
          method: "PATCH",
          url: "/api/chats/id-1/notes/id-2",
          headers: {
            host: "127.0.0.1:4173",
            origin: "http://127.0.0.1:4173",
          },
          payload: emptyEdit,
        })
      ).statusCode,
    ).toBe(400);

    const emptyReplacement = new FormData();
    emptyReplacement.set("replaceAttachments", "true");
    expect(
      (
        await app.inject({
          method: "PATCH",
          url: "/api/chats/id-1/notes/id-2",
          headers: {
            host: "127.0.0.1:4173",
            origin: "http://127.0.0.1:4173",
          },
          payload: emptyReplacement,
        })
      ).statusCode,
    ).toBe(400);

    const blankBodyOnly = new FormData();
    blankBodyOnly.set("body", "   ");
    expect(
      (
        await app.inject({
          method: "PATCH",
          url: "/api/chats/id-1/notes/id-2",
          headers: {
            host: "127.0.0.1:4173",
            origin: "http://127.0.0.1:4173",
          },
          payload: blankBodyOnly,
        })
      ).statusCode,
    ).toBe(400);

    const tooManyKept = new FormData();
    tooManyKept.set("body", "Too many");
    for (let index = 0; index < 11; index += 1) {
      tooManyKept.append("keepAttachmentIds", `attachment-${index}`);
    }
    expect(
      (
        await app.inject({
          method: "PATCH",
          url: "/api/chats/id-1/notes/id-2",
          headers: {
            host: "127.0.0.1:4173",
            origin: "http://127.0.0.1:4173",
          },
          payload: tooManyKept,
        })
      ).statusCode,
    ).toBe(400);

    const emptyFile = new FormData();
    emptyFile.set("body", "Empty file");
    emptyFile.append("files", new File([], "empty.pdf"));
    expect(
      (
        await app.inject({
          method: "PATCH",
          url: "/api/chats/id-1/notes/id-2",
          headers: {
            host: "127.0.0.1:4173",
            origin: "http://127.0.0.1:4173",
          },
          payload: emptyFile,
        })
      ).statusCode,
    ).toBe(400);

    const chat = await app.inject({
      method: "GET",
      url: "/api/chats/id-1",
      headers: { host: "127.0.0.1:4173", origin: "http://127.0.0.1:4173" },
    });
    expect(chat.json().notes[0]).toMatchObject({
      body: "Original",
      attachments: [{ id: "id-3", filename: "keep.pdf" }],
    });
  });

  it("rejects oversized attachments without creating partial notes", async () => {
    await app.inject({
      method: "POST",
      url: "/api/chats",
      headers: { host: "127.0.0.1:4173", origin: "http://127.0.0.1:4173" },
      payload: { title: "Files", accent: "amber" },
    });
    const form = new FormData();
    form.append(
      "files",
      new File([new Uint8Array(100 * 1024 * 1024 + 1)], "too-big.bin", {
        type: "application/octet-stream",
      }),
    );

    const response = await app.inject({
      method: "POST",
      url: "/api/chats/id-1/notes",
      headers: { host: "127.0.0.1:4173", origin: "http://127.0.0.1:4173" },
      payload: form,
    });
    const detail = await app.inject({
      method: "GET",
      url: "/api/chats/id-1",
      headers: { host: "localhost:4173" },
    });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual({
      code: "invalid_input",
      message: "Please check the submitted values.",
    });
    expect(detail.json().notes).toEqual([]);
  });

  it.each([
    { url: "/api/chats", payload: { title: " ", accent: "coral" } },
    { url: "/api/chats", payload: { title: "Valid", accent: "neon" } },
  ])(
    "rejects malformed input without a partial write",
    async ({ url, payload }) => {
      const response = await app.inject({
        method: "POST",
        url,
        headers: { host: "localhost:4173", origin: "http://localhost:4173" },
        payload,
      });

      expect(response.statusCode).toBe(400);
      expect(response.json()).toEqual({
        code: "invalid_input",
        message: "Please check the submitted values.",
      });

      const list = await app.inject({
        url: "/api/chats",
        headers: { host: "localhost:4173" },
      });
      expect(list.json()).toEqual([]);
    },
  );

  it("returns a non-sensitive not-found response", async () => {
    const response = await app.inject({
      method: "POST",
      url: "/api/chats/missing/notes",
      headers: { host: "localhost:4173", origin: "http://localhost:4173" },
      payload: noteForm({ body: "Keep this draft" }),
    });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({
      code: "not_found",
      message: "Project not found.",
    });
  });

  it("rejects JSON note writes now that multipart is the sole contract", async () => {
    await app.inject({
      method: "POST",
      url: "/api/chats",
      headers: { host: "localhost:4173", origin: "http://localhost:4173" },
      payload: { title: "Multipart only", accent: "coral" },
    });
    const note = await app.inject({
      method: "POST",
      url: "/api/chats/id-1/notes",
      headers: { host: "localhost:4173", origin: "http://localhost:4173" },
      payload: noteForm({ body: "Existing" }),
    });

    const created = await app.inject({
      method: "POST",
      url: "/api/chats/id-1/notes",
      headers: { host: "localhost:4173", origin: "http://localhost:4173" },
      payload: { body: "Legacy JSON" },
    });
    const updated = await app.inject({
      method: "PATCH",
      url: `/api/chats/id-1/notes/${note.json().id as string}`,
      headers: { host: "localhost:4173", origin: "http://localhost:4173" },
      payload: { body: "Legacy JSON update" },
    });

    for (const response of [created, updated]) {
      expect(response.statusCode).toBe(400);
      expect(response.json()).toEqual({
        code: "invalid_input",
        message: "Please check the submitted values.",
      });
    }
    const detail = await app.inject({
      method: "GET",
      url: "/api/chats/id-1",
      headers: { host: "localhost:4173" },
    });
    expect(detail.json().notes).toMatchObject([{ body: "Existing" }]);
  });

  it("returns not found for missing project reads and updates", async () => {
    const read = await app.inject({
      method: "GET",
      url: "/api/chats/missing",
      headers: { host: "localhost:4173" },
    });
    const update = await app.inject({
      method: "PATCH",
      url: "/api/chats/missing",
      headers: { host: "localhost:4173", origin: "http://localhost:4173" },
      payload: { title: "Still missing" },
    });
    const remove = await app.inject({
      method: "DELETE",
      url: "/api/chats/missing",
      headers: { host: "localhost:4173", origin: "http://localhost:4173" },
    });

    expect(read.statusCode).toBe(404);
    expect(update.statusCode).toBe(404);
    expect(remove.statusCode).toBe(404);
  });

  it("deletes a project and its messages through the scoped route", async () => {
    await app.inject({
      method: "POST",
      url: "/api/chats",
      headers: { host: "localhost:4173", origin: "http://localhost:4173" },
      payload: { title: "Disposable", accent: "coral" },
    });
    await app.inject({
      method: "POST",
      url: "/api/chats/id-1/notes",
      headers: { host: "localhost:4173", origin: "http://localhost:4173" },
      payload: noteForm({ body: "Remove me too" }),
    });

    const removed = await app.inject({
      method: "DELETE",
      url: "/api/chats/id-1",
      headers: { host: "localhost:4173", origin: "http://localhost:4173" },
    });
    const read = await app.inject({
      method: "GET",
      url: "/api/chats/id-1",
      headers: { host: "localhost:4173" },
    });
    const list = await app.inject({
      method: "GET",
      url: "/api/chats",
      headers: { host: "localhost:4173" },
    });

    expect(removed.statusCode).toBe(204);
    expect(read.statusCode).toBe(404);
    expect(list.json()).toEqual([]);
  });

  it("updates and deletes notes through project-scoped routes", async () => {
    await app.inject({
      method: "POST",
      url: "/api/chats",
      headers: { host: "localhost:4173", origin: "http://localhost:4173" },
      payload: { title: "Notes", accent: "coral" },
    });
    await app.inject({
      method: "POST",
      url: "/api/chats/id-1/notes",
      headers: { host: "localhost:4173", origin: "http://localhost:4173" },
      payload: noteForm({ body: "Original" }),
    });

    const updated = await app.inject({
      method: "PATCH",
      url: "/api/chats/id-1/notes/id-2",
      headers: { host: "localhost:4173", origin: "http://localhost:4173" },
      payload: noteForm({ body: "Revised", createdAt: 750 }),
    });
    expect(updated.statusCode).toBe(200);
    expect(updated.json()).toMatchObject({ body: "Revised", createdAt: 750 });

    const removed = await app.inject({
      method: "DELETE",
      url: "/api/chats/id-1/notes/id-2",
      headers: { host: "localhost:4173", origin: "http://localhost:4173" },
    });
    expect(removed.statusCode).toBe(204);

    const detail = await app.inject({
      method: "GET",
      url: "/api/chats/id-1",
      headers: { host: "localhost:4173" },
    });
    expect(detail.json().notes).toEqual([]);
  });

  it("returns not found for missing note updates and deletes", async () => {
    await app.inject({
      method: "POST",
      url: "/api/chats",
      headers: { host: "localhost:4173", origin: "http://localhost:4173" },
      payload: { title: "Notes", accent: "coral" },
    });

    const updated = await app.inject({
      method: "PATCH",
      url: "/api/chats/id-1/notes/missing",
      headers: { host: "localhost:4173", origin: "http://localhost:4173" },
      payload: noteForm({ body: "Still missing" }),
    });
    const deleted = await app.inject({
      method: "DELETE",
      url: "/api/chats/id-1/notes/missing",
      headers: { host: "localhost:4173", origin: "http://localhost:4173" },
    });

    expect(updated.statusCode).toBe(404);
    expect(deleted.statusCode).toBe(404);
  });

  it("round-trips a versioned backup bundle with managed attachment files", async () => {
    await app.inject({
      method: "POST",
      url: "/api/chats",
      headers: { host: "localhost:4173", origin: "http://localhost:4173" },
      payload: { title: "Exported", accent: "moss" },
    });
    const form = new FormData();
    form.set("body", "Bundled file");
    form.append("files", new File(["sidecar bytes"], "roadmap.txt"));
    await app.inject({
      method: "POST",
      url: "/api/chats/id-1/notes",
      headers: { host: "localhost:4173", origin: "http://localhost:4173" },
      payload: form,
    });

    const exported = await app.inject({
      method: "POST",
      url: "/api/database/export",
      payload: { selection: "all" },
      headers: { host: "localhost:4173" },
    });
    expect(exported.statusCode).toBe(200);
    expect(exported.headers["content-type"]).toContain(
      "application/vnd.on-track.backup+sqlite",
    );
    expect(exported.headers["content-disposition"]).toMatch(
      /^attachment; filename="threadstr-\d{4}-\d{2}-\d{2}\.on-track-backup"$/,
    );

    const importedDirectory = mkdtempSync(join(tmpdir(), "threadstr-import-"));
    const importedPath = join(importedDirectory, "on-track.sqlite");
    const importedDb = openDatabase(importedPath);
    const importedApp = buildApp({
      database: importedDb,
      databasePath: importedPath,
      idFactory: () => "import-id",
      clock: () => 9_000,
    });
    try {
      const imported = await importedApp.inject({
        method: "PUT",
        url: "/api/database/import",
        headers: {
          host: "localhost:4173",
          origin: "http://localhost:4173",
          "content-type": "application/octet-stream",
        },
        payload: exported.rawPayload,
      });
      expect(imported.statusCode).toBe(204);

      const list = await importedApp.inject({
        method: "GET",
        url: "/api/chats",
        headers: { host: "localhost:4173" },
      });
      expect(list.json()).toMatchObject([{ title: "Exported" }]);
      const detail = await importedApp.inject({
        method: "GET",
        url: "/api/chats/id-1",
        headers: { host: "localhost:4173" },
      });
      expect(detail.statusCode).toBe(200);
      expect(detail.json().notes[0].attachments).toMatchObject([
        { id: "id-3", filename: "roadmap.txt", status: "available" },
      ]);

      const inspected = new Database(importedPath, {
        readonly: true,
        fileMustExist: true,
      });
      try {
        const restoredStoragePath = inspected
          .prepare("SELECT storage_path FROM note_attachments WHERE id = ?")
          .pluck()
          .get("id-3") as string;
        expect(
          readFileSync(join(importedDirectory, restoredStoragePath)),
        ).toEqual(Buffer.from("sidecar bytes"));
        expect(
          inspected
            .prepare("SELECT name FROM pragma_table_info('note_attachments')")
            .pluck()
            .all(),
        ).not.toContain("content");
        expect(
          inspected
            .prepare(
              "SELECT name FROM sqlite_schema WHERE name LIKE '_on_track_bundle%'",
            )
            .pluck()
            .all(),
        ).toEqual([]);
      } finally {
        inspected.close();
      }
    } finally {
      await importedApp.close();
      rmSync(importedDirectory, { recursive: true, force: true });
    }
  });

  it("keeps successful transfers successful when temporary cleanup fails", async () => {
    exportDirectoryCleanup.mockImplementationOnce(() => {
      throw new Error("export cleanup failed");
    });
    const exported = await app.inject({
      method: "POST",
      url: "/api/database/export",
      payload: { selection: "all" },
      headers: { host: "localhost:4173" },
    });

    expect(exported.statusCode).toBe(200);
    await vi.waitFor(() =>
      expect(exportDirectoryCleanup).toHaveBeenCalledOnce(),
    );

    stagedUploadCleanup.mockImplementationOnce(() => {
      throw new Error("staging cleanup failed");
    });
    const imported = await app.inject({
      method: "PUT",
      url: "/api/database/import",
      headers: {
        host: "localhost:4173",
        origin: "http://localhost:4173",
        "content-type": "application/octet-stream",
      },
      payload: exported.rawPayload,
    });

    expect(imported.statusCode).toBe(204);
    expect(stagedUploadCleanup).toHaveBeenCalledOnce();
    expect(
      (
        await app.inject({
          method: "GET",
          url: "/api/chats",
          headers: { host: "localhost:4173" },
        })
      ).statusCode,
    ).toBe(200);
  });

  it("rate-limits database exports before repeated filesystem work", async () => {
    const responses = [];
    for (let attempt = 0; attempt < 4; attempt += 1) {
      responses.push(
        await app.inject({
          method: "POST",
          url: "/api/database/export",
          payload: { selection: "all" },
          headers: { host: "localhost:4173" },
        }),
      );
    }

    expect(responses.map((response) => response.statusCode)).toEqual([
      200, 200, 200, 429,
    ]);
    expect(responses[3].json()).toEqual({
      code: "rate_limited",
      message: "Database transfer is temporarily rate-limited.",
    });
    expect(Number(responses[3].headers["retry-after"])).toBeGreaterThan(0);
    expect(Number(responses[3].headers["retry-after"])).toBeLessThanOrEqual(60);
  });

  it("rate-limits database imports before repeated filesystem work", async () => {
    const payload = Buffer.from("not sqlite");
    const responses = [];
    for (let attempt = 0; attempt < 3; attempt += 1) {
      responses.push(
        await app.inject({
          method: "PUT",
          url: "/api/database/import",
          headers: {
            host: "localhost:4173",
            origin: "http://localhost:4173",
            "content-type": "application/octet-stream",
          },
          payload,
        }),
      );
    }

    expect(responses.map((response) => response.statusCode)).toEqual([
      400, 400, 429,
    ]);
    expect(responses[2].json()).toEqual({
      code: "rate_limited",
      message: "Database transfer is temporarily rate-limited.",
    });
    expect(Number(responses[2].headers["retry-after"])).toBeGreaterThan(0);
    expect(Number(responses[2].headers["retry-after"])).toBeLessThanOrEqual(60);
  });

  it("rejects raw and pre-v0.0.3 backup imports without replacing local data", async () => {
    await app.inject({
      method: "POST",
      url: "/api/chats",
      headers: { host: "localhost:4173", origin: "http://localhost:4173" },
      payload: { title: "Keep me", accent: "iris" },
    });
    const before = readFileSync(join(directory, "on-track.sqlite"));
    writeFileSync(join(directory, "not-a-db.sqlite"), "not sqlite");

    const imported = await app.inject({
      method: "PUT",
      url: "/api/database/import",
      headers: {
        host: "localhost:4173",
        origin: "http://localhost:4173",
        "content-type": "application/octet-stream",
      },
      payload: readFileSync(join(directory, "not-a-db.sqlite")),
    });

    expect(imported.statusCode).toBe(400);
    expect(readFileSync(join(directory, "on-track.sqlite"))).toEqual(before);

    const exported = await app.inject({
      method: "POST",
      url: "/api/database/export",
      payload: { selection: "all" },
      headers: { host: "localhost:4173" },
    });
    const legacyPath = join(directory, "legacy.on-track-backup");
    writeFileSync(legacyPath, exported.rawPayload);
    const legacy = new Database(legacyPath);
    legacy.exec("UPDATE _on_track_bundle SET schema_version = 1");
    legacy.close();
    const legacyImport = await app.inject({
      method: "PUT",
      url: "/api/database/import",
      headers: {
        host: "localhost:4173",
        origin: "http://localhost:4173",
        "content-type": "application/octet-stream",
      },
      payload: readFileSync(legacyPath),
    });

    expect(legacyImport.statusCode).toBe(400);
    const list = await app.inject({
      method: "GET",
      url: "/api/chats",
      headers: { host: "localhost:4173" },
    });
    expect(list.json()).toMatchObject([{ title: "Keep me" }]);
  });

  it("rejects a domain-invalid bundle without replacing live data", async () => {
    await app.inject({
      method: "POST",
      url: "/api/chats",
      headers: { host: "localhost:4173", origin: "http://localhost:4173" },
      payload: { title: "Keep me", accent: "iris" },
    });
    const exported = await app.inject({
      method: "POST",
      url: "/api/database/export",
      payload: { selection: "all" },
      headers: { host: "localhost:4173" },
    });
    const invalidPath = join(directory, "invalid-domain.on-track-backup");
    writeFileSync(invalidPath, exported.rawPayload);
    const invalid = new Database(invalidPath);
    invalid.exec("UPDATE chats SET created_at = 'not-a-timestamp'");
    invalid.close();

    const imported = await app.inject({
      method: "PUT",
      url: "/api/database/import",
      headers: {
        host: "localhost:4173",
        origin: "http://localhost:4173",
        "content-type": "application/octet-stream",
      },
      payload: readFileSync(invalidPath),
    });
    const list = await app.inject({
      method: "GET",
      url: "/api/chats",
      headers: { host: "localhost:4173" },
    });

    expect(imported.statusCode).toBe(400);
    expect(list.json()).toMatchObject([{ title: "Keep me" }]);
  });

  it("reports database transfer as unavailable without a managed database path", async () => {
    const unmanagedDirectory = mkdtempSync(
      join(tmpdir(), "threadstr-unmanaged-"),
    );
    const unmanagedApp = buildApp({
      database: openDatabase(join(unmanagedDirectory, "on-track.sqlite")),
    });
    try {
      const exported = await unmanagedApp.inject({
        method: "POST",
        url: "/api/database/export",
        payload: { selection: "all" },
        headers: { host: "localhost:4173" },
      });
      const imported = await unmanagedApp.inject({
        method: "PUT",
        url: "/api/database/import",
        headers: {
          host: "localhost:4173",
          origin: "http://localhost:4173",
          "content-type": "application/octet-stream",
        },
        payload: Buffer.from("SQLite format 3"),
      });

      expect(exported.statusCode).toBe(501);
      expect(imported.statusCode).toBe(501);
    } finally {
      await unmanagedApp.close();
      rmSync(unmanagedDirectory, { recursive: true, force: true });
    }
  });

  it("rejects an empty backup import before touching local files", async () => {
    const imported = await app.inject({
      method: "PUT",
      url: "/api/database/import",
      headers: {
        host: "localhost:4173",
        origin: "http://localhost:4173",
        "content-type": "application/octet-stream",
      },
      payload: Buffer.alloc(0),
    });

    expect(imported.statusCode).toBe(400);
    expect(imported.json()).toEqual({
      code: "invalid_backup",
      message:
        "The selected file is not a valid supported threadstr backup bundle.",
    });
  });

  it("returns a recoverable conflict when maintenance blocks a mutation", async () => {
    const gate = new MaintenanceGate();
    let release!: () => void;
    const held = gate.runExport(
      () =>
        new Promise<void>((resolve) => {
          release = resolve;
        }),
    );
    const blockedDirectory = mkdtempSync(join(tmpdir(), "threadstr-gated-"));
    const blockedPath = join(blockedDirectory, "on-track.sqlite");
    const blockedApp = buildApp({
      database: openDatabase(blockedPath),
      databasePath: blockedPath,
      maintenanceGate: gate,
    });
    try {
      const response = await blockedApp.inject({
        method: "POST",
        url: "/api/chats",
        headers: { host: "localhost:4173", origin: "http://localhost:4173" },
        payload: { title: "Blocked", accent: "moss" },
      });

      expect(response.statusCode).toBe(503);
      expect(response.json()).toMatchObject({ code: "maintenance_busy" });

      const nativeResponse = await blockedApp.inject({
        method: "POST",
        url: "/api/chats/missing/notes/missing/attachments/missing/open",
        headers: {
          host: "localhost:4173",
          origin: "http://localhost:4173",
          "sec-fetch-site": "same-origin",
          "sec-fetch-mode": "cors",
          "sec-fetch-dest": "empty",
          "content-type": "application/json",
        },
        payload: {},
      });
      expect(nativeResponse.statusCode).toBe(503);
      expect(nativeResponse.json()).toMatchObject({ code: "maintenance_busy" });
    } finally {
      release();
      await held;
      await blockedApp.close();
      rmSync(blockedDirectory, { recursive: true, force: true });
    }
  });

  it("rejects a valid SQLite file that is not a threadstr database", async () => {
    const otherPath = join(directory, "other.sqlite");
    const otherDatabase = openDatabase(otherPath);
    otherDatabase.exec(
      "DROP TABLE subthread_origins; DROP TABLE note_labels; DROP TABLE note_attachments; DROP TABLE project_labels; DROP TABLE notes; DROP TABLE chats;",
    );
    otherDatabase.close();

    const imported = await app.inject({
      method: "PUT",
      url: "/api/database/import",
      headers: {
        host: "localhost:4173",
        origin: "http://localhost:4173",
        "content-type": "application/octet-stream",
      },
      payload: readFileSync(otherPath),
    });

    expect(imported.statusCode).toBe(400);
  });

  it("hides unexpected database details behind a generic error", async () => {
    await app.inject({
      method: "POST",
      url: "/api/chats",
      headers: { host: "localhost:4173", origin: "http://localhost:4173" },
      payload: { title: "First", accent: "coral" },
    });
    sequence = 0;

    const response = await app.inject({
      method: "POST",
      url: "/api/chats",
      headers: { host: "localhost:4173", origin: "http://localhost:4173" },
      payload: { title: "Duplicate id", accent: "moss" },
    });

    expect(response.statusCode).toBe(500);
    expect(response.json()).toEqual({
      code: "internal_error",
      message: "Something went wrong.",
    });
    expect(response.body).not.toContain("UNIQUE");
  });

  it.each([
    { headers: { host: "attacker.example" }, expected: 421 },
    {
      headers: { host: "localhost:4173", origin: "https://attacker.example" },
      expected: 403,
    },
  ])(
    "rejects non-loopback request boundaries",
    async ({ headers, expected }) => {
      const response = await app.inject({
        method: "GET",
        url: "/api/chats",
        headers,
      });
      expect(response.statusCode).toBe(expected);
    },
  );
});
