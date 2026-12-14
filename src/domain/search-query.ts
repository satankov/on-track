export interface SearchQuery {
  terms: string[];
  key: string;
  error?: string;
}

export function normalize(value: string): string {
  return value.normalize("NFC").toLowerCase().normalize("NFC");
}

export function parseSearchQuery(value: string): SearchQuery {
  if (value.length > 256)
    return { terms: [], key: "invalid", error: "Use 256 characters or fewer." };
  const terms = [
    ...new Set(normalize(value).split(/\s+/u).filter(Boolean)),
  ].sort();
  return { terms, key: terms.length ? JSON.stringify(terms) : "" };
}

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

export function searchExcerpt(
  body: string,
  terms: string[],
  width: number,
  context: number,
) {
  if (body.length <= width) return body;
  const text = normalize(body);
  const match = Math.min(
    ...terms.map((term) => text.indexOf(term)).filter((at) => at >= 0),
  );
  let position = Number.isFinite(match) ? match : 0;
  const segments = graphemes.segment(body);
  // Lowercasing and NFC can change the number of UTF-16 units before a hit.
  if (position && /\P{ASCII}/u.test(body)) {
    let offset = 0;
    for (const { segment, index } of segments) {
      offset += normalize(segment).length;
      if (offset > match) {
        position = index;
        break;
      }
    }
  }
  // Round inward so an unusually long preceding grapheme cannot hide the hit.
  const target = Math.max(0, position - context);
  const first = segments.containing(target)!;
  const start =
    first.index === target ? target : first.index + first.segment.length;
  const end = segments.containing(start + width)?.index ?? body.length;
  return (
    (start ? "…" : "") + body.slice(start, end) + (end < body.length ? "…" : "")
  );
}
