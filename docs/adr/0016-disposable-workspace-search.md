# ADR-0016 · A disposable local index for workspace search

## Status

Accepted on 14 December 2026 for the v0.3.0 release branch.

## Context

Searching all saved conversations requires literal fragments of readable
Markdown, participant names and filenames. A date range also needs to work
before any text search. The local server owns the project database and
validates its schema and backups. See [ADR-0001](0001-localhost-typescript-sqlite.md).

## Decision

Use the existing conversation history index for date membership and paging.
Match conversation names in the browser. Start one worker on the first
eligible message query. It builds a private temporary SQLite FTS5 trigram
index. At least one term must contain three Unicode characters. Shorter terms
can narrow the same message. The worker receives batches of up to 256 records
through the server and has no connection to the project database.

The primary SQLite connection installs temporary triggers on messages and
attachments. They queue stable message IDs in the same transaction as the
change. Replay that queue after the initial scan and before each lookup.
If a write occurs during lookup, ask the client to retry. Replacement and
shutdown discard the worker. A failed worker can rebuild on the next request.

## Alternatives considered

Loading all histories in the browser would transfer and parse every project
before showing a result. Repeated substring scans on the primary connection
would occupy the server during ordinary reads and saves. A permanent index
would reduce restart cost and require a migration, backup policy and lifecycle
for derived plaintext.

## Consequences

The primary schema and backup format stay unchanged. First use after restart
or replacement pays the indexing cost. Writes after activation also maintain
the change queue. Readable text and display metadata may spill to local disk
in an unencrypted temporary database capped at 524,288 pages. Include this
data in future storage protection work under [ADR-0002](0002-defer-at-rest-encryption.md).

## Verification

[Plan 0044](../plans/0044-global-search-and-dates.md) records the synthetic
measurements, remaining performance uncertainty and checks for search,
rollback, paging and both import modes.
