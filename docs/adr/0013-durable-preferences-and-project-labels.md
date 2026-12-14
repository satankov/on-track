# ADR-0013: Durable workspace preferences and project-owned labels

## Status

Accepted, 2026-10-29; approved in plan 0031, Slices 1–3.

[ADR-0015](0015-message-task-status.md) supersedes built-in Todo assignment
storage in schema 16. The project-owned definition continues to control availability.

## Context

Browser storage resets theme and other preferences when a profile or cache is
cleared. Custom project labels need stable identities across renaming, ordering,
assignment and backup transfer, while preserving built-in semantics and compact
filter geometry.

## Decision

Schema 8 adds a typed singleton for theme, Examples visibility and four sidebar
disclosures. A validated no-store script applies the database theme before React.
Legacy browser values initialize an uninitialized database atomically once;
successful reads/writes then remove the legacy keys. Partial API writes preserve
unrelated fields, failures are retryable, focus refreshes reconcile other tabs,
and replacement pauses and invalidates outstanding client writes.

Schema 9 adds project-owned definitions, keeping immutable built-ins and at most
five custom labels. Names allow 1–8 grapheme clusters; symbols allow one. Stable
server-generated custom UUIDs are independent of names and positions. Project
revision checks reject stale edits; composite foreign keys enforce note/project/
label ownership. Disable preserves assignments. Removal uses the custom row's
delete cross or clearing both fields, then saving: omitted custom definitions
and their assignments are deleted in the project transaction; messages remain.
Built-ins cannot be omitted, and stale revisions still reject the entire write.
Definition changes do not reorder projects by activity.

Full backups include preferences. Selected-project exports omit the singleton
row. Replace adopts included initialized preferences and otherwise retains the
destination; merge always retains destination preferences. Legacy schema 3–8
bundles migrate only in validated staging. Merge remaps project and custom-label
identities together; built-in IDs keep their meanings.

## Alternatives considered

- Retaining localStorage as a cache creates two authoritative copies and repeats
  the reset problem. Only temporary legacy migration reads remain.
- Arbitrary JSON settings weaken validation and import guarantees; typed columns
  fit the small fixed preference set.
- Names as label IDs break assignments on rename. Parallel built-in/custom
  assignment tables complicate ownership, ordering and import unnecessarily.
- A drag-and-drop dependency is unnecessary for this bounded list. The initial
  up/down controls were superseded by the user’s 2026-10-29 refinement: native
  Pointer Events handles with keyboard and tap-to-place alternatives, plus an
  always-available trailing empty row. Subsequent corrections make whole rows
  follow the pointer over stable layout slots and allow saving cleared-label removal.

## Consequences

Preferences now belong to one local database, shared across browser profiles and
ports. Full backups carry these settings; project-only exports remain portable.
Schema 9 requires current code and prevents older releases from reopening the
database. Built-in enablement remains compatible with an already-open old UI
without disabling custom labels. Schema 9 kept filter/search selections, drafts and reading anchors in the session.
Schema 15 persists outgoing message drafts and attachments per conversation.
See [message drafts](../plans/0039-message-drafts-checklists-and-reading.md).

Schema 17 adds the dashboard sort, direction, compact cards and project
grouping to the same singleton. Partial writes from different dashboard
controls preserve each other's fields. Full replacement adopts the source
workspace's saved dashboard preferences. A full backup from schemas 8–16 with
initialized preferences adopts chat order, standard cards and ungrouped columns.
Selected exports omit workspace preferences, and merges retain the destination settings.

Schema 18 adds a boolean for showing subthread rows inside project groups.
Schema-17 workspaces keep their existing sort and view, with subthread rows
initially off. Turning off project groups retains the nested preference.

Current clients request `?dashboard=2` on preference reads, writes and the
prepaint bootstrap script. The `?dashboard=1` form returns the original four
dashboard fields, and unqualified endpoints return the schema-16 workspace
fields. Open tabs from either version can continue changing their own settings
after an application upgrade.

## Verification

Domain validation, SQLite migration and ownership tests, preference API/restart
tests, full/selected backup and merge tests, queued-write/focus race tests, and
desktop Chromium/mobile WebKit journeys cover these contracts. Plan 0031 records
the final verification evidence.

## Local attachment protection in schema 20

The checked `restrict_attachment_types` column defaults to 1. The dedicated
native-action guard owns writes. Ordinary preference updates preserve it and
browser initialization cannot opt out. Full exports and database replacement
always set it to 1. Selected exports omit the preference row. Merge keeps the
local setting. This prevents imported preferences from relaxing the handling
of files in the same backup. See [ADR-0006](0006-managed-mutable-attachments-and-native-file-actions.md).
