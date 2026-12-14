# Search all projects and filter Chats by date

**Implemented on the v0.3.0 release branch.** [ADR-0016](../adr/0016-disposable-workspace-search.md) records the storage decision. [Issue #103](https://github.com/satankov/on-track/issues/103) tracks the remaining performance validation.

The approved desktop design keeps the 34px field visible above conversations, the calendar icon and a shorter date selection with an independent clear action. Dashboard and its selection stay separate.

## Acceptance

- Find project and subthread titles immediately. After a 150ms pause, search saved readable message text, sender and filenames across user conversations including Archive. Require one term of at least three Unicode characters. Preserve literal matching and apply all terms to one message. Show the newest 20 excerpts, then more on request. Opening a result reveals and focuses the original message.
- From and To include both local days. Apply updates the rail and conversation, including counts, local search and project search. Keep matching pinned and ordinary conversations in order. Keep child-only matches reachable. Cancel discards pending dates. Clear dates and search independently. Keep drafts and ordinary reading positions, with no new preference or change to backup data.
- Use the cookbook rail icon, paper input, Dashboard selection colors, popup geometry and focus rules. Use a single date label for one day and omit redundant month or current year. Verify keyboard, desktop zoom, themes, forced colors, reduced motion, empty results and recovery.

## Approach and evidence

1. Test the local POST boundary, date membership and bounded chronological reads against the existing notes history index. Query values stay out of URLs. Limit labels and file inspection to the requested history page. Preserve existing full chat reads for ordinary navigation.
2. Build a disposable SQLite FTS5 trigram index lazily on a worker. Feed it small batches through the existing connection. Track changes during the session, keep results separate from project data and discard the index on replacement and shutdown. No new dependency, migration or backup object. First search can take longer while preparing data. Protect ordinary actions against slow queries, stale results, partial data and failed builds.
3. Connect the Chats rail, calendar, navigation and history in App, reusing the existing project search and focus behavior. Cover both controls together and separately with component and desktop Chromium tests. Update the design contract, cookbook, architecture and guide.
4. Inspect the diff and run build, typecheck, lint, formatting, coverage, migrations, security and desktop Chromium. Compare real search and ordinary operations on disposable data. Measure cold preparation separately from warm searches. Proposed targets are 200ms p95 after debounce, 100ms for date filtering and no more than 10% regression to ordinary p95 timings on comparable hardware. Report unverified workloads explicitly.

## Outcome on 14 December 2026

Implemented the Chats controls, temporary message index and paged context reads. An open conversation with no matching dates keeps its draft and shows an empty state. A task source jump from Dashboard clears the date selection. Global results omit built-in Examples and unsaved drafts. A partial conversation reports the loaded count and offers earlier or later messages. The existing whole-project option in the in-thread search still reads the full project before matching.

No production dependency, migration or backup-format change was needed. Search and calendar tests cover rollback, moving and copying messages, replacement and merge imports, escaping literal queries, archive visibility, cursor ties, an intervening send, hidden dates, cross-year keyboard selection and stale responses.

### Performance limitations

On an Apple M4, Node 22.18.0 and SQLite 3.53.1, a disposable million-message fixture with 1,000 chats took 29.3 seconds for the first lookup. The worker index is session-local. Progress pauses when the client stops asking. Warm server p95 was 0.36 ms for a rare term, 67.92 ms at 10% prevalence and 141.47 ms for a word in all generated messages. Seven-day chat membership took 0.62 ms and a history page from a 200,000-message chat took 0.69 ms. Timings exclude debounce and browser paint.

The proposed 10% regression bound is **unverified**. On the million-message fixture, save p95 moved from 4.09 to 4.66 ms with pauses between pairs and from 0.48 to 0.69 ms in a burst. A second test alternating 2,000 saves per matched 10,000-message database gave 0.562 ms without search and 0.581 ms with search. These results do not establish a hardware-independent limit. The fixture used short plain-text notes. Large Markdown and attachment workloads, slow machines, launch, draft autosave and edit latency need separate measurement. The temporary SQLite index can spill to local storage, with a 524,288-page ceiling. Reaching the ceiling surfaces a search error.

### Verification

- `npm run build`, `npm run typecheck`, `npm run lint`, `npm run format:check`, `npm run release:check` and `git diff --check` passed. Vite flagged the main client chunk above 500 kB.
- `npm run test:coverage` passed 1,405 tests across 102 files, with nine skipped. Statements reached 90.13%, branches 85.01%, functions 91.45% and lines 91.60%. `npm run test:migrations` passed 39 tests.
- `npx playwright test --project=desktop-chromium --workers=4 --grep-invert 'search remains usable in read-only examples|creates five compact custom labels|validates inline, aligns rows|keeps labels visible and attachments|attributes participant messages|formats Markdown selections|switches and persists appearance|keeps expanded edit controls reachable|keeps bottom message labels'` passed 80 tests. The exclusions avoid mixed tests that explicitly switch to narrow layouts outside desktop scope.
- `npx playwright test --project=desktop-chromium --config=branding/threadstr/task-status/playwright.config.ts` passed seven specimen tests.
- `npm run security:check` passed the high-severity threshold. [Dependency update PR #101](https://github.com/satankov/on-track/pull/101) tracks the existing low-severity minimatch advisory, GHSA-3924-r96c-gp9w.
