import { z } from "zod";
import { parseSearchQuery } from "./search-query.js";

const timestamp = z.int().min(-8640000000000000).max(8640000000000000);
export const dateRangeSchema = z
  .strictObject({ from: timestamp, until: timestamp })
  .refine((r) => r.from < r.until);
export type DateRange = z.infer<typeof dateRangeSchema>;
const id = z.string().min(1).max(256);
const cursor = z.strictObject({ id, createdAt: z.int().nonnegative() });
export type HistoryCursor = z.infer<typeof cursor>;
export const historySchema = z
  .strictObject({
    range: dateRangeSchema.optional(),
    before: cursor.optional(),
    after: cursor.optional(),
    around: id.optional(),
    latest: z.literal(true).optional(),
  })
  .refine(
    (r) =>
      !!(r.range || r.before || r.after || r.around || r.latest) &&
      [r.before, r.after, r.around, r.latest].filter(Boolean).length <= 1,
  );
export type HistoryRequest = z.infer<typeof historySchema>;

export function indexable(term: string) {
  return Array.from(term).length >= 3;
}
export const messageSearchSchema = z.strictObject({
  query: z
    .string()
    .max(256)
    .refine(
      (q) => !q.includes("\0") && parseSearchQuery(q).terms.some(indexable),
    ),
  range: dateRangeSchema.optional(),
  before: cursor.optional(),
});
export type MessageSearch = z.infer<typeof messageSearchSchema>;
export interface SearchHit extends HistoryCursor {
  chatId: string;
  excerpt: string;
  filename?: string;
  sender: string | null;
}
export interface SearchPage {
  indexing?: boolean;
  indexed?: number;
  hits: SearchHit[];
  next?: HistoryCursor;
}
