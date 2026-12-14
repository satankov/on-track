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

### Candidate benchmark on 14 December 2026

[Issue #103](https://github.com/satankov/on-track/issues/103) remains open.
To reproduce from a built checkout on Node 24 with desktop Chromium installed,
run the following command. The opt-in test removes its two disposable workspaces
on exit. Without the environment variable it adds no test to regular CI.

```sh
THREADSTR_BENCHMARK_MESSAGES=1000000 npx playwright test e2e/search-benchmark.spec.ts --project=desktop-chromium --workers=1
```

The run used macOS 15.8.1 arm64, Apple M4, Node 24.24.0, SQLite 3.54.1,
schema 20 and Chromium 159.0.8154.6. Across 100 chats, one chat contains
200,000 of the million generated notes. Five percent include Markdown and
one percent have attachment metadata. There are no file payloads. Two other
chats contain 100 additional notes each for navigation. Both servers share
a process. The control receives no search requests. The order alternates
each round. Shared CPU, filesystem caches and garbage collection can affect
both sides.

The first message search took **21.02 seconds** including polling. Warm
server samples use 120 requests per case. Desktop samples use 20 requests
per case and include Playwright's visibility check and two animation frames
from request start, after the 150 ms debounce. Times are in milliseconds.

| Operation         | Server p50 / p95 | Desktop p50 / p95 |
| ----------------- | ---------------: | ----------------: |
| Rare text (0.01%) |    1.001 / 1.431 |       38.3 / 40.3 |
| Common text (10%) |  41.454 / 47.057 |       142.3 / 159 |
| Filename          |   11.33 / 13.659 |        Unmeasured |
| One local day     |    0.265 / 0.334 |       46.2 / 61.4 |

Desktop p95 met the proposed 200 ms message and 100 ms date targets on this
machine. Startup covers opening the database, creating the server and reading
the chat list, with 10 samples per side before the index exists. It includes
the first launch in the process. Each other row compares 120 matched server
calls, including the draft save endpoint and sending an existing draft.

| Phase and action      | Control p50 / p95 (ms) | Search workspace p50 / p95 (ms) | p95 difference (ms) |
| --------------------- | ---------------------: | ------------------------------: | ------------------: |
| Startup and chat list |          51.9 / 56.318 |                51.835 / 134.087 |              77.769 |
| before · open         |          0.297 / 0.397 |                   0.297 / 0.397 |                   0 |
| before · switch       |          0.258 / 0.311 |                   0.254 / 0.318 |               0.007 |
| before · draft        |           0.23 / 0.316 |                   0.229 / 0.361 |               0.045 |
| before · send         |          0.461 / 0.591 |                   0.463 / 0.667 |               0.076 |
| before · edit         |          0.434 / 0.566 |                   0.432 / 0.559 |              -0.007 |
| during · open         |          0.315 / 0.657 |                   0.317 / 0.594 |              -0.063 |
| during · switch       |          0.286 / 0.431 |                   0.285 / 0.395 |              -0.036 |
| during · draft        |          0.264 / 0.443 |                   0.273 / 0.456 |               0.013 |
| during · send         |          0.627 / 1.262 |                   0.655 / 1.063 |              -0.199 |
| during · edit         |          0.553 / 1.038 |                   0.556 / 0.986 |              -0.052 |
| after · open          |          0.297 / 0.395 |                   0.297 / 0.377 |              -0.018 |
| after · switch        |          0.264 / 0.327 |                   0.262 / 0.313 |              -0.014 |
| after · draft         |          0.232 / 0.321 |                   0.244 / 0.315 |              -0.006 |
| after · send          |          0.607 / 2.513 |                   0.624 / 1.159 |              -1.354 |
| after · edit          |          0.581 / 0.707 |                   0.592 / 0.765 |               0.058 |

The proposed 10% limit remains unverified. Even before indexing, draft and
send p95 differed by over 10% and the first startup skewed the maximum.
While building and after completion, the largest positive p95 difference
in this run was 0.058 ms for edits. Earlier runs produced larger differences.
Repeat on a slower desktop with independent process measurements before
deciding whether the bound is met.

In a separate disposable copy of the build, sampling SQLite page count times
page size at each committed indexing batch gave a peak of **390,836,224
bytes** for the million-note fixture. This excludes journals and filesystem
overhead. Reducing the worker's page limit to 64 in that copy forced a
search failure. The chat and date endpoints still returned the expected data.
Stopping requests partway through a rebuild also left both available.
Closing and reopening the server started a fresh index, which rebuilt
successfully. Real disk exhaustion, peak disk use including spill files,
file removal timing after replacement and slower hardware remain unverified.
