import { Worker } from "node:worker_threads";
import type Database from "better-sqlite3";
import type { MessageSearch, SearchPage } from "../domain/workspace-search.js";
import type { SearchChange, SearchJob } from "./search-index.js";

const pending: SearchPage = { indexing: true, hits: [] };
const fields = `n.chat_id AS chatId,n.body,n.sender,n.created_at AS createdAt,
  (SELECT json_group_array(filename) FROM note_attachments WHERE note_id=n.id) AS files`;

/** The primary connection owns the change queue, including transaction rollback.
 * Only one bounded batch at a time crosses into the worker. */
export class WorkspaceSearch {
  private worker?: Worker;
  private cursor: number | null | undefined;
  private busy = false;
  private indexed = 0;
  constructor(private db: Database.Database) {
    db.exec(
      "CREATE TEMP TABLE IF NOT EXISTS search_dirty(id TEXT PRIMARY KEY) WITHOUT ROWID",
    );
    for (const [table, column, columns] of [
      ["notes", "id", "body,created_at,chat_id,sender,id"],
      ["note_attachments", "note_id", "filename,note_id"],
    ]) {
      for (const action of ["INSERT", "UPDATE", "DELETE"]) {
        const refs =
          action === "INSERT"
            ? ["NEW"]
            : action === "DELETE"
              ? ["OLD"]
              : ["OLD", "NEW"];
        db.exec(`CREATE TEMP TRIGGER IF NOT EXISTS search_${table}_${action}
       AFTER ${action === "UPDATE" ? "UPDATE OF " + columns : action} ON main.${table}
       BEGIN
       ${refs.map((ref) => `INSERT INTO search_dirty SELECT ${ref}.${column} WHERE ${ref}.${column} IS NOT NULL ON CONFLICT DO NOTHING;`).join("\n")}
       END;`);
      }
    }
  }

  private batch(): SearchChange[] {
    const seed = this.cursor !== null;
    const records = seed
      ? this.db
          .prepare(
            `SELECT n.rowid AS key,n.id,${fields}
     FROM notes n ${this.cursor === undefined ? "" : "WHERE n.rowid>?"} ORDER BY n.rowid LIMIT 256`,
          )
          .iterate(...(this.cursor === undefined ? [] : [this.cursor]))
      : this.db
          .prepare(
            `SELECT q.id,${fields} FROM search_dirty q LEFT JOIN notes n ON n.id=q.id LIMIT 256`,
          )
          .iterate();
    const rows: SearchChange[] = [];
    let bytes = 0;
    for (const item of records) {
      const row = item as SearchChange & { key: number };
      rows.push(row);
      if (seed) this.cursor = row.key;
      if (row.chatId !== null) bytes += row.body.length + row.files.length;
      if (bytes >= 256 * 1024) break;
    }
    if (seed && !rows.length) {
      this.cursor = null;
      return this.batch();
    }
    if (!seed && rows.length)
      this.db
        .prepare(
          "DELETE FROM search_dirty WHERE id IN (SELECT value FROM json_each(?))",
        )
        .run(JSON.stringify(rows.map((row) => row.id)));
    return rows;
  }

  private run(job: { request: MessageSearch }): Promise<SearchPage>;
  private run(
    job: Extract<SearchJob, { changes: SearchChange[] }>,
  ): Promise<null>;
  private run(job: SearchJob): Promise<SearchPage | null> {
    if (!this.worker) {
      const url = import.meta.url.endsWith(".ts")
        ? new URL("./search-worker-dev.mjs", import.meta.url)
        : new URL("./search-worker.js", import.meta.url);
      this.worker = new Worker(url);
      this.worker.unref();
    }
    const worker = this.worker;
    return new Promise((resolve, reject) => {
      const done = () => {
        clearTimeout(timeout);
        worker.off("message", receive);
        worker.off("exit", failed);
        worker.off("error", failed);
      };
      const receive = (result: SearchPage | null) => {
        done();
        resolve(result);
      };
      const failed = () => {
        done();
        reject(new Error("Message search unavailable"));
      };
      const timeout = setTimeout(failed, 10_000);
      worker
        .once("message", receive)
        .once("exit", failed)
        .once("error", failed);
      worker.postMessage(job);
    });
  }

  async search(request: MessageSearch): Promise<SearchPage> {
    if (this.busy) return pending;
    this.busy = true;
    try {
      const deadline = performance.now() + 300;
      do {
        const changes = this.batch();
        if (!changes.length) {
          const page = await this.run({ request });
          return this.db.prepare("SELECT 1 FROM search_dirty LIMIT 1").get()
            ? pending
            : page;
        }
        const seed = this.cursor !== null;
        await this.run({ changes, seed });
        if (seed) this.indexed += changes.length;
      } while (performance.now() < deadline);
      return { ...pending, indexed: this.indexed };
    } catch (error) {
      this.close();
      throw error;
    } finally {
      this.busy = false;
    }
  }

  close() {
    void this.worker?.terminate();
    this.worker = undefined;
    this.cursor = undefined;
    this.indexed = 0;
  }
}
