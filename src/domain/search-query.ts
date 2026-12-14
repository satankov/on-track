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
