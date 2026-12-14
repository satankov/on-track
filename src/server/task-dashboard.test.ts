import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { DashboardTask } from "../domain/types.js";
import { buildApp } from "./app.js";
import { ManagedAttachmentStore } from "./attachments/managed-attachment-store.js";
import { ChatService } from "./chat-service.js";
import { MaintenanceGate } from "./database-transfer/maintenance-gate.js";
import { openDatabase } from "./db/database.js";
import { SqliteChatRepository } from "./db/repository.js";

describe("desktop task dashboard reads", () => {
  let directory: string;
  let app: FastifyInstance;
  let service: ChatService;
  let gate: MaintenanceGate;
  const list = async () => {
    const response = await app.inject({ url: "/api/dashboard/tasks" });
    expect(response.statusCode).toBe(200);
    expect(response.headers["cache-control"]).toBe("no-store");
    return response.json<DashboardTask[]>();
  };
  const locate = (id: string) =>
    app.inject({ url: "/api/dashboard/sources/" + encodeURIComponent(id) });

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), "threadstr-board-"));
    const databasePath = join(directory, "app.sqlite");
    const database = openDatabase(databasePath);
    const store = new ManagedAttachmentStore(directory);
    let sequence = 0;
    service = new ChatService(
      new SqliteChatRepository(database),
      () => "id-" + String(++sequence).padStart(4, "0"),
      () => 1000,
      store,
    );
    gate = new MaintenanceGate();
    app = buildApp({
      database,
      databasePath,
      attachmentStore: store,
      maintenanceGate: gate,
    });
  });
  afterEach(async () => {
    await app?.close();
    rmSync(directory, { recursive: true, force: true });
  });

  it("lists one bounded card per saved task across Main and subthreads, including disabled conversations", async () => {
    expect(await list()).toEqual([]);
    const root = service.createChat({ title: "Move", accent: "moss" });
    const other = service.createChat({ title: "Website", accent: "iris" });
    const body = "Confirm the lift. ".repeat(100);
    const original = service.appendNote(root.id, { body, createdAt: 100 });
    service.setTaskStatus(root.id, original.id, {
      expected: null,
      status: "todo",
    });
    service.setNoteLabel(root.id, original.id, "attention", true);
    service.setNoteLabel(root.id, original.id, "pin", true);
    const child = service.createSubthread(root.id, {
      title: "Move day",
      sourceNoteId: original.id,
    });
    const plan = service.appendNote(child.id, {
      body: "",
      createdAt: 200,
      attachments: ["floor plan.txt", "lift.txt"].map((filename) => ({
        filename,
        mediaType: "text/plain",
        content: Buffer.from("x"),
        byteSize: 1,
      })),
    });
    service.setTaskStatus(child.id, plan.id, {
      expected: null,
      status: "in_progress",
    });
    service.updateChat(child.id, { enabledLabels: [] });
    const done = service.appendNote(other.id, {
      body: "Sent map",
      createdAt: 300,
    });
    service.setTaskStatus(other.id, done.id, {
      expected: null,
      status: "done",
    });
    service.appendNote(other.id, { body: "- [ ] Ordinary checklist" });
    const cards = await list();
    expect(cards).toHaveLength(3);
    expect(cards.find((task) => task.id === original.id)).toEqual({
      id: original.id,
      chatId: root.id,
      projectId: root.id,
      body: body.slice(0, 512),
      createdAt: 100,
      taskStatus: "todo",
      attention: true,
      firstFilename: null,
      fileCount: 0,
    });
    expect(cards.find((task) => task.id === plan.id)).toEqual({
      id: plan.id,
      chatId: child.id,
      projectId: root.id,
      body: "",
      createdAt: 200,
      taskStatus: "in_progress",
      attention: false,
      firstFilename: "floor plan.txt",
      fileCount: 2,
    });
    expect(cards.find((task) => task.id === done.id)).toMatchObject({
      projectId: other.id,
      chatId: other.id,
      taskStatus: "done",
    });
    service.setChatArchived(root.id, true);
    expect((await list()).map((task) => task.id)).toEqual([done.id]);
    expect((await locate(plan.id)).statusCode).toBe(404);
    service.setChatArchived(child.id, true);
    service.setChatArchived(root.id, false);
    expect((await list()).map((task) => task.id).sort()).toEqual(
      [original.id, done.id].sort(),
    );
    expect((await locate(plan.id)).statusCode).toBe(404);
    service.setChatArchived(child.id, false);
    expect((await locate(plan.id)).json()).toEqual({ chatId: child.id });
  });

  it("resolves the current owner by message identity after a move and clear, and reports deletion", async () => {
    const root = service.createChat({ title: "Move", accent: "moss" });
    const child = service.createSubthread(root.id, { title: "Move day" });
    const note = service.appendNote(root.id, { body: "Check delivery" });
    service.appendNote(root.id, { body: note.body });
    service.setTaskStatus(root.id, note.id, { expected: null, status: "todo" });
    expect((await locate(note.id)).json()).toEqual({ chatId: root.id });
    await service.batchNotes(root.id, {
      action: "move",
      noteIds: [note.id],
      destinationChatId: child.id,
    });
    expect((await locate(note.id)).json()).toEqual({ chatId: child.id });
    expect(await list()).toMatchObject([
      { id: note.id, projectId: root.id, chatId: child.id },
    ]);
    service.setTaskStatus(child.id, note.id, {
      expected: "todo",
      status: null,
    });
    expect(await list()).toEqual([]);
    expect((await locate(note.id)).json()).toEqual({ chatId: child.id });
    service.deleteNote(child.id, note.id);
    expect((await locate(note.id)).statusCode).toBe(404);
  });

  it("uses the local API and database read boundaries for both lookups", async () => {
    const paths = ["/api/dashboard/tasks", "/api/dashboard/sources/missing"];
    for (const url of paths) {
      expect(
        (await app.inject({ url, headers: { "sec-fetch-site": "cross-site" } }))
          .statusCode,
      ).toBe(403);
      const busy = await gate.runRestore(() => app.inject({ url }));
      expect(busy.statusCode).toBe(503);
    }
    const visible = await gate.runExport(() => list());
    expect(visible).toEqual([]);
    expect((await locate("Sam's move/plan")).statusCode).toBe(404);
  });
});
