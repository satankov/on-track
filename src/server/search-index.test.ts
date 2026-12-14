import { expect, it } from "vitest";
import { SearchIndex, type SearchRecord } from "./search-index.js";

it.each([
  "İstanbul ".repeat(80),
  "Cafe\u0301 ".repeat(150),
  "🌳".repeat(99) + " ",
  "a" + "\u0301".repeat(400) + " ",
])(
  "keeps a match and intact Unicode characters in a long excerpt %#",
  (prefix) => {
    const index = new SearchIndex();
    try {
      index.update([
        {
          id: "one",
          chatId: "chat",
          createdAt: 1,
          body: prefix + "schedule" + "🌳".repeat(100),
          sender: null,
          files: "[]",
        },
      ]);
      const { excerpt } = index.search({ query: "schedule" }).hits[0];
      expect(excerpt).toContain("schedule");
      expect(Buffer.from(excerpt).toString()).toBe(excerpt);
    } finally {
      index.close();
    }
  },
);

it("keeps UTF-8 fragments, literal operators and short terms within one indexed message", () => {
  const index = new SearchIndex();
  const record: SearchRecord = {
    id: "one",
    chatId: "a",
    body: "**Пла**ны — 🐈🐈🐈 [trip](https://private.example.org)",
    sender: null,
    files: JSON.stringify(["tickets.csv"]),
    createdAt: 23,
  };
  try {
    index.update([
      record,
      {
        ...record,
        id: "two",
        chatId: "b",
        body: "trip OR studio",
        sender: "Ben",
        files: "[]",
      },
    ]);
    const page = index.search({ query: "ты trip" });
    expect(page.hits).toEqual([]);
    const first = index.search({ query: "Планы 🐈🐈🐈 yo .csv" });
    expect(first.hits[0]).toMatchObject({
      filename: "tickets.csv",
      id: "one",
      excerpt: "Планы — 🐈🐈🐈 trip",
    });
    expect(index.search({ query: "private" }).hits).toEqual([]);
    expect(index.search({ query: "trip OR" }).hits.map((h) => h.id)).toEqual([
      "two",
    ]);
    expect(
      index
        .search({
          query: "trip",
          before: { id: "two", createdAt: 23 },
          range: { from: 23, until: 24 },
        })
        .hits.map((h) => h.id),
    ).toEqual(["one"]);
    index.update([
      { ...record, body: "Cancelled", files: "[]" },
      { id: "two", chatId: null },
    ]);
    expect(index.search({ query: "trip" }).hits).toHaveLength(0);
    expect(index.search({ query: "cancelled" }).hits).toHaveLength(1);
  } finally {
    index.close();
  }
});
