import Database from "better-sqlite3";
import { analyzeMarkdown } from "../domain/markdown-analysis.js";
import { normalize, parseSearchQuery } from "../domain/search-query.js";
import {
  indexable,
  type MessageSearch,
  type SearchHit,
  type SearchPage,
} from "../domain/workspace-search.js";

export interface SearchRecord {
  id: string;
  chatId: string;
  createdAt: number;
  body: string;
  sender: string | null;
  files: string;
}
export type SearchChange = SearchRecord | { id: string; chatId: null };
export type SearchJob =
  { changes: SearchChange[]; seed: boolean } | { request: MessageSearch };

function readable(body: string) {
  // Plain paragraphs are common. Use the shared parser for structural markup.
  if (/[\r\n\\*_\x60[\]<>~&#!|\0]|^\s*(?:[-+=]|\d+[.)])/.test(body))
    return analyzeMarkdown(body).text;
  return body.replace(/\s+/gu, " ").trim();
}

function excerpt(row: SearchRecord, terms: string[]): SearchHit {
  const { id, chatId, createdAt, sender, body } = row;
  const text = normalize(body);
  const position = Math.max(
    0,
    Math.min(
      ...terms.map((term) => text.indexOf(term)).filter((at) => at >= 0),
    ),
  );
  const start = Number.isFinite(position) ? Math.max(0, position - 52) : 0;
  const filename = (JSON.parse(row.files) as string[]).find((name) =>
    terms.some((term) => normalize(name).includes(term)),
  );
  return {
    id,
    chatId,
    createdAt,
    sender,
    filename,
    excerpt:
      (start ? "…" : "") +
      body.slice(start, start + 168) +
      (body.length > start + 168 ? "…" : ""),
  };
}

/** Private, disposable SQLite file. Never attaches to the user's database. */
export class SearchIndex {
  private readonly db = new Database("");
  constructor() {
    this.db.exec(`PRAGMA trusted_schema=OFF;
    PRAGMA cache_size=-16384;
    PRAGMA max_page_count=524288;
    CREATE TABLE documents(id TEXT UNIQUE,chatId TEXT,createdAt INTEGER,body TEXT,sender TEXT,files TEXT);
    CREATE VIRTUAL TABLE terms USING fts5(text,content='',contentless_delete=1,tokenize='trigram case_sensitive 1');`);
  }
  close() {
    this.db.close();
  }
  update(changes: SearchChange[], seed = false) {
    const remove = this.db
      .prepare("DELETE FROM documents WHERE id=? RETURNING rowid")
      .pluck();
    const unindex = this.db.prepare("DELETE FROM terms WHERE rowid=?");
    const write = this.db.prepare(
      "INSERT INTO documents VALUES(@id,@chatId,@createdAt,@body,@sender,@files) ON CONFLICT(id) DO NOTHING",
    );
    const index = this.db.prepare("INSERT INTO terms(rowid,text) VALUES(?,?)");
    this.db.transaction(() => {
      for (const row of changes) {
        const previous = seed ? undefined : remove.get(row.id);
        if (previous !== undefined) unindex.run(previous);
        if (row.chatId === null) continue;
        const body = readable(row.body);
        const fields = [
          body,
          row.sender || "You",
          ...(JSON.parse(row.files) as string[]),
        ];
        const saved = write.run({ ...row, body });
        // A delete and re-insert while scanning is replayed from the change queue.
        if (saved.changes)
          index.run(saved.lastInsertRowid, fields.map(normalize).join(" "));
      }
    })();
  }
  search({ query, range, before }: MessageSearch): SearchPage {
    const { terms } = parseSearchQuery(query);
    const match = terms
      .filter(indexable)
      .map((term) => '"' + term.replaceAll('"', '""') + '"')
      .join(" AND ");
    const short = terms.filter((term) => !indexable(term));
    const values: (string | number)[] = [match];
    let constraints = "";
    if (range) {
      constraints += " AND createdAt>=? AND createdAt<?";
      values.push(range.from, range.until);
    }
    if (before) {
      constraints += " AND (createdAt,id)<(?,?)";
      values.push(before.createdAt, before.id);
    }
    if (short.length) {
      this.db.function(
        "short_terms",
        (body: string, sender: string | null, files: string) => {
          const text = normalize(
            [body, sender || "You", ...JSON.parse(files)].join(" "),
          );
          return Number(short.every((term) => text.includes(term)));
        },
      );
      constraints += " AND short_terms(body,sender,files)";
    }
    const rows = this.db
      .prepare(
        `SELECT d.* FROM terms JOIN documents d ON d.rowid=terms.rowid
      WHERE terms MATCH ?${constraints} ORDER BY createdAt DESC,id DESC LIMIT 21`,
      )
      .all(...values) as SearchRecord[];
    const last = rows[19];
    return {
      hits: rows.slice(0, 20).map((row) => excerpt(row, terms)),
      next:
        rows.length > 20
          ? { id: last.id, createdAt: last.createdAt }
          : undefined,
    };
  }
}
