import { searchExcerpt } from "../domain/search-query.js";
import type { ChatDetail, Note } from "../domain/types.js";
import { analyzeMarkdown } from "../domain/markdown-analysis.js";
import {
  buildSearchDocument,
  matchesSearch,
  type SearchQuery,
} from "./project-search.js";

export interface ProjectSearchResult {
  conversation: ChatDetail;
  note: Note;
  excerpt: string;
}

export function findProjectSearchResults(
  conversations: ChatDetail[],
  query: SearchQuery,
): ProjectSearchResult[] {
  if (!query.key || query.error) return [];
  return conversations.flatMap((conversation) =>
    conversation.notes.flatMap((note) => {
      const analysis = analyzeMarkdown(note.body);
      if (!matchesSearch(buildSearchDocument(note, analysis), query)) return [];
      return [
        {
          conversation,
          note,
          excerpt: searchExcerpt(analysis.text, query.terms, 360, 80),
        },
      ];
    }),
  );
}
