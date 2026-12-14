import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "./app.js";
import { openDatabase } from "./db/database.js";
import { SqliteChatRepository } from "./db/repository.js";
import { ChatService } from "./chat-service.js";
import { ManagedAttachmentStore } from "./attachments/managed-attachment-store.js";
import type { SearchPage } from "../domain/workspace-search.js";
import type { ChatDetail } from "../domain/types.js";

describe("workspace search and dates", () => {
  let app: FastifyInstance, folder: string, service: ChatService;
  let db: ReturnType<typeof openDatabase>;
  const post = (url: string, payload: object) =>
    app.inject({ method: "POST", url, payload });
  const search = async (query: string, extra: object = {}) => {
    for (let i = 0; i < 30; i++) {
      const response = await post("/api/search/messages", { query, ...extra });
      expect(response.statusCode, response.body).toBe(200);
      expect(response.headers["cache-control"]).toBe("no-store");
      const result = response.json<SearchPage>();
      if (!result.indexing) return result;
    }
    throw Error("Search did not settle");
  };
  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), "threadstr-search-"));
    const databasePath = join(folder, "notes.sqlite");
    db = openDatabase(databasePath);
    const store = new ManagedAttachmentStore(folder);
    service = new ChatService(
      new SqliteChatRepository(db),
      undefined,
      undefined,
      store,
    );
    app = buildApp({ database: db, databasePath, attachmentStore: store });
  });
  afterEach(async () => {
    await app.close();
    rmSync(folder, { recursive: true, force: true });
  });
  it("checks date membership from actual messages and includes a matching child without Main", async () => {
    const root = service.createChat({ title: "Work", accent: "iris" });
    const child = service.createSubthread(root.id, { title: "Proofs" });
    service.appendNote(root.id, { body: "before", createdAt: 9 });
    service.appendNote(root.id, { body: "after", createdAt: 20 });
    service.appendNote(child.id, { body: "start", createdAt: 10 });
    const reply = await post("/api/search/dates", { from: 10, until: 20 });
    expect(reply.statusCode).toBe(200);
    expect(reply.headers["cache-control"]).toBe("no-store");
    expect(reply.json()).toEqual([child.id]);
  });
  it("matches normalized visible fragments across fields, intersects dates, includes archive and updates in place", async () => {
    const root = service.createChat({ title: "Work", accent: "iris" });
    const other = service.createChat({ title: "Trip", accent: "moss" });
    const n = service.appendNote(root.id, {
      body: "**Ca**fé [vacation](https://hidden.invalid) БЮДЖЕТ C++",
      createdAt: 100,
      sender: "Jo",
      attachments: [
        {
          filename: "report.pdf",
          mediaType: "application/pdf",
          byteSize: 1,
          content: Buffer.from("x"),
        },
      ],
    });
    service.appendNote(other.id, { body: "café vacation", createdAt: 200 });
    service.setChatArchived(root.id, true);
    const range = { from: 100, until: 200 };
    const found = await search("CAFE\u0301 cat jo .pdf бюд C++", { range });
    expect(found.hits).toEqual([
      expect.objectContaining({
        id: n.id,
        chatId: root.id,
        createdAt: 100,
        sender: "Jo",
        filename: "report.pdf",
      }),
    ]);
    expect(JSON.stringify(found)).not.toContain(folder);
    expect((await search("hidden.invalid")).hits).toHaveLength(0);
    expect(
      (await search("vacation", { range })).hits.map((hit) => hit.id),
    ).toEqual([n.id]);
    service.updateNote(root.id, n.id, { body: "revised", createdAt: 300 });
    expect((await search("vacation", { range })).hits).toHaveLength(0);
    expect((await search("revised")).hits[0]?.id).toBe(n.id);
    service.deleteNote(root.id, n.id);
    expect((await search("revised")).hits).toHaveLength(0);
    expect((await search("report.pdf")).hits).toHaveLength(0);
  });
  it("pages tied timestamps, escapes FTS operators, and limits excerpts", async () => {
    const root = service.createChat({ title: "Work", accent: "iris" });
    for (let i = 0; i < 24; i++)
      service.appendNote(root.id, {
        body: "x".repeat(500) + ' match "OR" 100% 123_*',
        createdAt: i === 0 ? 30 : 20,
      });
    const page = await search('match "OR" 100% 123_*');
    expect(page.hits).toHaveLength(20);
    expect(page.hits[0].createdAt).toBe(30);
    expect(page.hits[0].excerpt.length).toBeLessThan(250);
    expect(page.hits[0].excerpt).toContain("match");
    const next = await search("match", { before: page.next });
    expect(next.hits).toHaveLength(4);
    expect(next.next).toBeUndefined();
    expect(new Set([...page.hits, ...next.hits].map((x) => x.id)).size).toBe(
      24,
    );
  });
  it("reads a bounded context with matched labels, both directions, and no unrelated attachments", async () => {
    const root = service.createChat({ title: "Notebook", accent: "ocean" });
    const ids = Array.from(
      { length: 155 },
      (_, index) =>
        service.appendNote(root.id, {
          createdAt: index + 1,
          body: String(index),
        }).id,
    );
    service.setNoteLabel(root.id, ids[75], "pin", true);
    const url = "/api/chats/" + root.id + "/history";
    const result = await post(url, {
      range: { from: 10, until: 140 },
      around: ids[75],
    });
    expect(result.statusCode).toBe(200);
    const page = result.json<ChatDetail>();
    expect(page.notes.map((n) => n.id)).toEqual(ids.slice(25, 125));
    expect(page.notes[50].labels).toContain("pin");
    expect(page.window).toMatchObject({ earlier: true, later: true });
    const newer = await post(url, {
      range: { from: 10, until: 140 },
      after: { id: ids[124], createdAt: 125 },
    });
    expect(newer.json<ChatDetail>().notes.map((n) => n.id)).toEqual(
      ids.slice(125, 139),
    );
    const older = await post(url, {
      range: { from: 10, until: 140 },
      before: { id: ids[25], createdAt: 26 },
    });
    expect(older.json<ChatDetail>().notes.map((n) => n.id)).toEqual(
      ids.slice(9, 25),
    );
    expect(
      (await post(url, { range: { from: 10, until: 140 }, around: ids[0] }))
        .statusCode,
    ).toBe(404);
  });
  it("rejects invalid or unbounded reads before work and leaves the primary schema untouched", async () => {
    const before = db
      .prepare("select name from sqlite_schema order by name")
      .all();
    for (const data of [
      { query: "xx" },
      { query: " " },
      { query: "a".repeat(257) },
      { query: "valid", limit: 1e8 },
      { query: "valid", range: { from: 50, until: 10 } },
    ])
      expect((await post("/api/search/messages", data)).statusCode).toBe(400);
    expect(
      (await post("/api/search/dates", { from: 10, until: 10 })).statusCode,
    ).toBe(400);
    expect((await search("notfound")).hits).toHaveLength(0);
    expect(
      db.prepare("select name from sqlite_schema order by name").all(),
    ).toEqual(before);
  });
  it("reflects copies, moves, rollback and cascading deletion without leaking rolled-back changes", async () => {
    const a = service.createChat({ title: "First", accent: "iris" });
    const b = service.createChat({ title: "Second", accent: "iris" });
    const n = service.appendNote(a.id, { body: "Journal" });
    expect((await search("journal")).hits).toHaveLength(1);
    expect(() =>
      db.transaction(() => {
        service.updateNote(a.id, n.id, { body: "Rolled back" });
        throw Error("cancel");
      })(),
    ).toThrow("cancel");
    expect((await search("journal")).hits[0].id).toEqual(n.id);
    await service.batchNotes(a.id, {
      action: "copy",
      noteIds: [n.id],
      destinationChatId: b.id,
    });
    expect((await search("journal")).hits).toHaveLength(2);
    await service.batchNotes(a.id, {
      action: "move",
      noteIds: [n.id],
      destinationChatId: b.id,
    });
    expect((await search("journal")).hits.map((hit) => hit.chatId)).toEqual([
      b.id,
      b.id,
    ]);
    service.deleteChat(b.id);
    expect((await search("journal")).hits).toHaveLength(0);
  });
  it("updates the seed during a concurrent write and never returns a partial page", async () => {
    const root = service.createChat({ title: "New", accent: "iris" });
    const n = service.appendNote(root.id, { body: "Starting text" });
    const first = post("/api/search/messages", { query: "starting" }).then(
      (reply) => reply.json<SearchPage>(),
    );
    await new Promise((resolve) => setTimeout(resolve, 10));
    const second = await post("/api/search/messages", { query: "starting" });
    expect(second.json()).toEqual({ hits: [], indexing: true });
    service.updateNote(root.id, n.id, { body: "Complete text" });
    const initial = await first;
    expect(initial.hits).toHaveLength(0);
    expect((await search("complete")).hits[0]?.id).toBe(n.id);
  });
});
