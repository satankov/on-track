# threadstr architecture

## Status

Version 0.3.0 adds one nullable task status per message in schema 16.
Format-1 backups include it. The desktop conversation and Tasks filter share
the three states defined in [ADR-0015](adr/0015-message-task-status.md).
The desktop dashboard uses those same records. Schema 17 stores its sort and view choices in workspace preferences. Schema 18 adds the nested-subthread view preference, initially off. [Dashboard design](plans/0042-desktop-task-dashboard.md)

Schema 19 adds `chats.accent_neutral`. The default `none` preserves earlier values. Only plain Slate can carry Graphite, Mist or Linen. The API still accepts a single accent ID and subthreads read all three fields from their root. The sender palette retains its six original families. [Rounded workspace](plans/0043-rounded-workspace.md)

Schema 20 adds `workspace_preferences.restrict_attachment_types`, a checked boolean that defaults to protected. Only the dedicated guarded setting can relax it. [Composer and file controls](plans/0045-desktop-composer-and-attachment-controls.md)

Schema 12 adds a checked boolean to each conversation for manual Alert and a
checked boolean to workspace preferences for timestamp visibility. Both use
the existing database and format-1 backup lifecycle. Schema 13 adds a checked plain or gradient finish alongside the six stored
hues. The API exposes the selection as a single accent ID. Roots supply the effective accent to their subthreads. Schema 14 adds note-owned custom label snapshots for
messages copied or moved between conversations. The managed compatibility
floor remains `0.0.7`. See [workspace controls](plans/0036-v0.2.1-workspace-controls.md)
and [subthread ownership](adr/0014-flat-project-subthreads.md).
The [preferences and labels slice](plans/0031-multi-filters-durable-preferences-custom-labels.md)
adds multi-filters, database preferences (schema 8) and custom labels (schema 9).
See [ADR-0013](adr/0013-durable-preferences-and-project-labels.md).

The [UI cookbook](../branding/threadstr/ui/index.html) imports the application
stylesheet. Keep its specimens and [design contract](../DESIGN.md) in sync
with shared styles and component states.

Core boundaries are recorded in [ADR-0001](adr/0001-localhost-typescript-sqlite.md),
encryption limits in [ADR-0002](adr/0002-defer-at-rest-encryption.md), source
delivery in [ADR-0003](adr/0003-source-release-pipeline.md), licensing in
[ADR-0005](adr/0005-apache-2-license.md), attachments/native actions in
[ADR-0006](adr/0006-managed-mutable-attachments-and-native-file-actions.md),
runtime support in [ADR-0007](adr/0007-node-22-and-24-runtime-support.md), and
managed delivery in [ADR-0008](adr/0008-managed-install-and-cli.md).
[ADR-0010](adr/0010-threadstr-identity-and-cli-transition.md) records the identity
transition; [compatibility guidance](compatibility.md) inventories retained
storage, environment, protocol, and distribution names. Platform validation
remains incomplete; see [plan 0021](plans/0021-managed-install-and-cli.md).

The v0.2.0 baseline includes the
[UI trim](plans/0033-release-candidate-ui-trim.md). It removes derived preview
fields and queries from project summaries while retaining Attention scheduling;
the “Question” label change is presentation-only. No database or backup migration
is required.

## System context

One person runs one trusted Node.js process on their computer and opens the UI in
a normal browser. The process binds to `127.0.0.1`, serves the built UI and a
same-origin JSON API, and owns the SQLite connection and local application-data
directory. Managed diagnostics also live in the separate runtime directory.
There are no accounts, cloud services for projects,
telemetry, remote UI assets, or required internet requests during normal use.
The optional managed CLI downloads software during installation and explicit
updates; it uses a separate private runtime/code directory and does not poll for
updates while the application runs. Home can explicitly check the fixed GitHub
release channel through a guarded local POST. It does not download software or
execute update commands. Normal project work still requires no internet.

```text
Local browser -> loopback Fastify server -> application service -> repository -> SQLite
                     |                         |
                     +-> built React UI        +-> managed files -> native OS adapter
                                               +-> validation/domain contracts
```

## Technology decisions

- [DESIGN.md](../DESIGN.md) defines the UI contract; the
  [visual cookbook](../branding/threadstr/ui/index.html) imports the application
  stylesheet for specimens. Exact color values remain in `src/client/styles.css`.
- React 19 and Vite 8 provide the TypeScript browser UI and production bundle.
- Fastify 5 serves the static bundle and local API on IPv4 loopback.
- `@fastify/rate-limit` limits local database transfer and native-file routes
  that perform filesystem/database or OS-dispatch work.
- `@fastify/multipart` parses local attachment uploads with bounded file and
  part limits.
- `better-sqlite3` owns synchronous database access; Drizzle defines schema and
  applies checked-in, versioned SQL migrations.
- `react-markdown` and `remark-gfm` render user notes as Markdown without raw
  HTML.
- Zod validates untrusted transport/domain input.
- Vitest and Testing Library cover domain, database, API, client, and component
  behavior; Playwright covers the persisted browser journey.
- npm lockfile installation and GitHub source releases remain the manual delivery
  model. The managed CLI adds fixed source assets and a pinned private Node
  runtime, without a desktop wrapper or permanent supervisor. Node.js 22 is
  supported for manual use from 22.16.0 on macOS and Linux; Windows
  requires Node.js 24. Odd-numbered and unknown future majors are excluded, and
  server startup enforces this platform-specific contract.

## Managed installation and process lifecycle

Manual `npm run quickstart` still installs/builds/starts in the foreground;
`npm start` reuses that build. Managed setup instead retains versioned source
releases, private Node runtimes, logs, and installation selection beneath
`~/Library/Application Support/On Track Runtime/` on macOS,
`%LOCALAPPDATA%/On Track Runtime/` on Windows, or
`${XDG_DATA_HOME:-~/.local/share}/on-track-runtime/` on Linux. Project data
stays at the existing locations below. The short-lived `thr` CLI (also available as `ontrack`) records an
explicit data path and port, starts the existing server detached from terminal
stdio, and verifies authenticated instance readiness. There is no resident
launcher, login service, or automatic crash restart. Windows helpers restrict
module lookup to their own PowerShell installation's built-in modules, so a
PowerShell 7 parent cannot supply incompatible modules to Windows PowerShell 5.1.
Private-directory ACLs retain only the current user's inheritable full control.

Participating manual and managed startups acquire an OS-held SQLite ownership
lock in an auxiliary `.on-track-owner.sqlite` before import recovery or schema
migration. A different HTTP port does not bypass data ownership. Managed
mutations also require installation ownership. Private IPC capabilities and
instance identity authorize status and graceful stop; these are not browser API
operations. Maintenance freezes admission and drains accepted work before
shutdown. Legacy releases cannot retroactively honor these locks and must be
stopped before adoption.

Updates stage verified source/runtime assets and locked dependency builds before
interruption. Activation journals coordinate selection with a SQLite backup
checkpoint and database-only startup migrations. A candidate cannot accept
project requests before durable commit. Precommit recovery restores the matching
old code/database pair under ownership; committed recovery preserves later
writes. Unknown or corrupt state fails closed. The checkpoint does not copy or
roll back external attachment edits and is independent of portable-export
limits. This feature adds operational metadata, not project tables or a new
portable backup schema.

Release hashes and HTTPS authenticate the chosen distribution channel, not an
independent signing identity. Installer/build code executes with user privileges;
dependency review and native prebuild checks remain release requirements. No
project content is uploaded. Per-platform [installation guides](install/README.md)
cover adoption, offline local commands, and manual fallback. Published installer
URLs require actual release assets. Managed installation remains experimental pending clean-machine checks.

## Components and dependency direction

Managed uninstall (`thr uninstall`, optionally `--delete-data`) previews exact
targets, serializes against managed mutations, authenticates shutdown, and removes
only recorded app artifacts and explicitly selected data. A validated private
removal record supports retry; unknown files and staging remain. Windows defers
runtime removal to an external PowerShell helper with a completion receipt.
Uninstall retains ownership lock files on every platform. See [ADR-0012](adr/0012-managed-uninstall.md) and
[uninstall guidance](install/README.md#uninstall). No schema changes.

- `src/client`: React workspace, styles, and typed API client. It never imports
  server or database modules. A closed Light/Neutral/Dark theme preference is
  validated at the API boundary and stored in SQLite; a same-origin, no-store
  `/api/preferences/bootstrap.js` applies it before React mounts to avoid a theme flash. The
  visible message timeline schedules its next future timestamp and renders one
  project-accented **Future message** divider and a clock on each future row.
  CSS anchors the glow to the divider and the end of the visible message groups.
  Capped timers recheck wall time and preserve row identity as the marker advances.
  Rendered Markdown bodies measure their natural height and expose an accessible
  per-message disclosure when they exceed the project's collapse threshold. A
  pure client helper applies Markdown transformations and returns explicit
  textarea selection offsets; the shared add/edit composer restores those
  offsets after its controlled draft updates. The shared composer grows to eight
  content lines above the add/edit toolbar and expands to 12 lines on request.
  The shared Calendar stages local timestamp changes separately from the sidebar range.
  The draft's `timestampOpen` flag indicates an applied timestamp. Opening the picker
  alone never persists an edit. In short
  viewports, composer content scrolls independently above the visible toolbar;
  opening a utility row brings it into that scroll area's view. Native browser
  file drops into the composer reuse the picker pending-file and multipart save
  flow; window-level file-drop guards prevent accidental browser navigation while
  a chat is active. A Markdown analysis helper reuses unified/remark-parse and GFM
  to derive readable keyword-search text and automatic Links filtering, using
  the renderer's URL policy without fetching destinations. Reading anchors live in the app
  session. Dashboard sort and view, sidebar disclosures, Appearance, Show examples, attachment restrictions and Always show message time persist in
  the database singleton `workspace_preferences`. Partial writes are serialized;
  failed fields remain retryable, focus refreshes are ordered, and import pauses
  pending writes. Valid legacy browser values initialize an uninitialized database
  once, with atomic first-writer precedence; browser keys are removed only after
  success. An initialized database always wins. External message links
  open in a new tab with opener/referrer isolation. Returning to a chat restores
  its message anchor and viewport offset; a first visit positions
  near the current/future boundary. Returning to All restores its isolated anchor;
  each canonical combination of Files, Links, and label filters opens at its own
  current/first-future boundary. Command-click on Apple platforms or Control-click
  elsewhere toggles selection; touch taps toggle directly and modifier-assisted
  keyboard activation follows the same rule. A compact hint follows the last
  filter and shares the send shortcut typography. Desktop filters span history
  and composer height independently of composer growth; overflowing lists scroll
  within the rail. Mobile keeps horizontal filters. All clears the selection. Selected task statuses form a union. The other active filters and search intersect with that union. Counts cover the current conversation or, when Project
  search is enabled, all conversations in that project. The active conversation’s Task status setting controls the Tasks filter in either scope. Disabling it removes the status selections and preserves other active filters. Ordinary refreshes preserve manual scrolling. Future messages stay in
  normal scrolling, including short histories that can show several future rows.
  Contextual history controls scroll to the actual beginning/end of the filtered
  timeline without changing that initial placement policy. An accepted send or
  edit-save attempt paints the project-accent composer glow; only a successfully
  created visible note receives a one-shot entrance. The glow survives leaving
  edit mode. Neither effect is replayed by history restoration.
  Both navigation and feedback respect reduced motion.
  A pure sender helper maps a normalized sender name deterministically onto a closed set of theme-safe color
  roles; only the sender text, not a color value, crosses the API boundary.
- `src/domain`: shared contracts, label definitions, validation, query normalization
  and readable Markdown analysis used by the browser and search worker.
- `src/server/app.ts`: Fastify transport, boundary controls, safe error mapping,
  and route wiring.
- `src/server/chat-service.ts`: use cases and transactional project/note behavior.
- `src/server/attachments` and `src/server/native-file-actions.ts`: canonical
  managed-file resolution and shell-free platform dispatch.
- `src/server/db`: project repositories, schema, migration startup, permissions,
  integrity checks and downgrade refusal.
- `src/server/workspace-search.ts`: reads batches and tracks changes on the
  existing project connection. The search worker owns a separate temporary
  SQLite database. [ADR-0016](adr/0016-disposable-workspace-search.md)
- `src/server/runtime`: shared data ownership, authenticated local process
  control, build identity, and journaled update/checkpoint primitives. Operational
  locks use auxiliary SQLite files outside the project schema.
- `src/server/cli`: managed installation selection, detached process lifecycle,
  and update coordination. It invokes the same server entry point with explicit
  working/data directories and private Node, independently of a user's shell cwd.
- `drizzle/`: immutable checked-in migrations and migration metadata.
- `scripts/`: release-contract validation, managed packaging, and OS bootstrap
  entry points. Release checks inspect filenames/metadata, not user databases.

Dependencies point inward from transport/UI and persistence adapters toward
shared contracts and use cases. Browser code accesses persistence only through
the local API; raw SQL and filesystem paths never cross that boundary.

## Home release information

`src/server/home` owns local version information and read-only release checks.
Startup supplies a safe projection of its already-validated runtime identity;
private process capabilities and data paths do not cross the browser boundary.
Checks reuse the CLI's published-manifest integrity validation, use an explicit
same-origin/Fetch Metadata guarded POST, a six-per-minute process limit, a
12-second total network deadline and a five-minute in-memory result cache. No
startup/focus polling, project upload, persistent cache or runtime downloads occur.

The client retains check results across navigation for the current app session.
Managed instructions validate version/platform/minimum-version and schema/migration
compatibility. Manual or unverified builds receive explicit manual guidance.
Only exact launcher command display may reveal a trusted installation path;
commands remain inert text and are never sent to GitHub. See
[ADR-0011](adr/0011-explicit-home-release-checks.md).

Home links to the guides and source. “Report a bug — coming soon” is a
placeholder. There is no in-app reporting service.

## Data design and location

`chats` stores both root projects (their Main conversation) and subthreads.
Existing `chat_id` ownership, including the historically named `project_labels`
table, is conversation-scoped. A project consists of a root and its direct children;
it is the unit selected for backup transfer and whole-project search.

The migrations create `chats`, `notes`, `note_attachments`,
`project_labels`, `note_labels`, `subthread_origins`, singleton `workspace_preferences`, and single-row
`app_metadata` tables. Migration 9 replaces `chat_enabled_labels` with seven
built-in definitions per project, preserving disabled assignments. Up to five
custom definitions have server-generated stable UUID identities, names of 1–8
grapheme clusters and an optional single-grapheme symbol. Definitions are ordered,
uniquely named per project, and soft-disabled. Pin and Attention remain first
and enabled; built-in names/symbols cannot change. A project revision rejects
stale definition edits; scoped composite foreign keys prevent cross-project
assignments. The editor keeps one empty custom row for immediate entry and
validates limits while typing. Fully cleared custom rows are omitted from Save;
the project transaction removes omitted custom definitions and cascades only
their note-label assignments. Built-ins cannot be omitted. Pointer Events move
whole rows over stable layout slots, using the row center and final pointer
coordinates, with keyboard and tap-to-place alternatives. Every filled custom row
also exposes removal beside its checkbox; removal remains a draft until Save.
Dragging changes only the local draft until Save. Foreign keys and checks enforce ownership,
length/accent rules, unique repository-owned attachment paths, and nonnegative
last-known byte sizes and modification times. Composite primary keys prevent
duplicate label settings and assignments. Indexed `(chat_id, created_at, id)`
ordering makes note history stable; chat activity is ordered using timestamps
with a deterministic ID tie-breaker. Appending, editing, timestamp-adjusting,
and deleting notes keep chat activity consistent with the newest remaining note
in a transaction. Each note has a nullable, trimmed sender of at most 80
characters: null means You, while a name changes only attribution and
presentation. Label changes do not alter message time or project activity.
Project-level `pinned_at` is nullable, nonnegative, and updated separately from
activity. Nullable `archived_at` stores archive time; its check enforces a
nonnegative safe integer and excludes simultaneous pin state. Archive writes
clear the pin atomically without changing activity; restore returns to Projects.
Archive is ordered by archive time descending and ID, and remains fully editable.
Schema 10 adds nullable `chats.project_id`, referencing the root conversation
with cascading deletion. Existing conversations remain roots. Creating from a
child resolves the same root, keeping hierarchy flat. `subthread_origins` records
continued conversations; independent children have no origin row. Nullable
source-chat and source-note foreign keys retain the conversation link after a
message disappears and preserve continued identity after source deletion.
Schema 11 retains the source timestamp and an opaque ordering key independently
of the nullable note reference. Deletion captures the latest source date before
removing the note; history renders a standalone continuation marker at that date,
and the subthread backlink focuses it. These anchors survive restart, export and
merge without retaining deleted message content. Migration backfills existing
live sources; previously deleted schema-10 sources have no recoverable date and
keep the conversation-only fallback. Origin markers and backlinks are derived
metadata, not notes or copied history.

Children receive root labels and message-display settings at creation, with fresh
custom-label identities; subsequent edits are independent. Effective accent is
projected from the root on reads, and child accent writes are rejected. Root-only
parenting, source-note ownership and project provenance are validated at write
and import boundaries. Archiving a root moves its group into Archive, preserving
individual child states. Root deletion gathers every descendant's managed file
paths before cascading deletion; deleting one child preserves sibling forks.

`POST /api/chats/:id/subthreads` creates an empty child from a title and optional
source-note ID transactionally. `GET /api/chats/:id/project` resolves any
conversation to its root and returns Main and all children, including archives,
through the existing detail/attachment-read path. Existing scoped note and chat
mutations serve both roots and children.

Each project also stores a checked integer boolean controlling whether
long messages start collapsed; new and migrated projects default to enabled.
Sidebar reads batch the nearest past/future Attention timestamps across all
projects, then order pinned projects by pin time and other projects by activity.
Current source removes the derived last-message preview and ordinary future
message timestamp fields and queries; sidebar timers track Attention and local
midnight only. The visible timeline keeps its independent future boundary.

The `PUT /api/chats/:id/notes/:noteId/task-status` operation reads and writes
the message inside one immediate SQLite transaction scoped to the conversation.
If the stored status already matches the requested value, a retry succeeds.
Otherwise the expected status must match the stored value, or the API returns
HTTP 409 with the current status. The conversation’s built-in `todo` definition
gates the first assignment. [Storage and older-client behavior](adr/0015-message-task-status.md)

Built-in `open-question` displays as “Question” through a client presentation
helper while retaining its canonical schema-9 name in storage and save payloads;
backup validation is unchanged. See
[plan 0033](plans/0033-release-candidate-ui-trim.md). Owned content cascades with
its conversation or message; provenance references use SET NULL so deleting a
source does not delete a continuation.

Default data directories:

- macOS: `~/Library/Application Support/On Track/`
- Windows: `%APPDATA%/On Track/`
- Linux: `$XDG_DATA_HOME/on-track/` or `~/.local/share/on-track/`

`ON_TRACK_DATA_DIR` may select an absolute alternative. The server creates the
directory with owner-only permissions where the platform supports POSIX modes,
creates `on-track.sqlite`, enables foreign keys and WAL, and restricts database
and sidecar files to the owner. Database, journal, backup, and export patterns are
ignored by Git and forbidden by the release contract if tracked.

Default directory composition uses explicit Windows or POSIX path semantics, so
the macOS, Windows, and Linux rules are testable independently of the CI host.

Migrations are applied at startup. A database with a newer schema version or a
newer migration marker is refused rather than opened by older code. Shipped
migrations are never edited.

Startup also checks for the fixed, owner-only managed-restore journal before
opening SQLite. Restore recovery fails closed on malformed or
ambiguous state, rolls pre-commit states back idempotently, and validates a
committed database plus managed attachment path safety before deleting rollback
state. Exact generated-namespace inventory validation runs before commit.

The scoped `POST /api/chats/:chatId/notes/batch` endpoint copies, moves or deletes
an explicit selection of message IDs. Copy creates independent managed files.
Move retains the files and changes their conversation ownership through the
message. Both retain sender, message time and relative order. The database
commits the group together. Moving or deleting a source message keeps any
existing continuation anchored in its source conversation.

The browser can also export selected messages from one visible timeline as a
readable Markdown or plain-text excerpt. It snapshots the selected bodies,
sender, time, display labels, attachment counts and conversation title. A change
to that snapshot closes the preview. A local worker formats large selections.
Copy text and a browser download use the same preview string. The export uses
client memory and has no server route or database writes.

Built-in labels transfer by canonical ID. A custom label with the same name and
symbol in the destination uses its local definition, including a disabled one.
Otherwise, `note_label_snapshots` records the name and symbol on that message.
Snapshots can be removed in the message label picker and survive another
transfer, restart and selective backup. A transfer leaves the destination’s
configured label slots available for the user.

Message attachments are owner-only files under
`attachments/v1/<generated-namespace>/<attachment-id>/<safe-filename>`.
SQLite stores metadata, a unique repository-owned POSIX relative path, and
last-known size/modified time, but no attachment BLOB. Creation installs files
before committing references; deletion commits reference removal before
best-effort file cleanup. Project reads and scoped native actions refresh metadata
after external edits and preserve missing, unreadable, or unsafe rows as
recoverable DTO states. DTOs also expose server-derived Open/Show capability
states. Scoped POST routes resolve IDs to canonical managed targets and dispatch
eligible files through fixed, shell-free macOS, Windows, or Linux commands.
Ordinary Open requires matching document or media suffixes on the display
and managed names. `GET /api/preferences/attachment-opening` reads the local
policy. A guarded POST to that route accepts only `{restricted: boolean}`.
When relaxed, an additional eligible format prompts for confirmation on every
click. The scoped `open-confirmed` route accepts a file revision signed with a
per-service key that rotates on policy writes. It checks the setting, file
identity, metadata, names, mode and managed location again before dispatch.
Recognized runnable formats, legacy or macro-enabled Office files, ambiguous
names and executable POSIX files stay blocked. An unrecognized association
can run code. The revision verifies freshness only.
Folder reveal remains independent. Browser focus refreshes attachment metadata
after a user returns from an external application. Saved JPEG and PNG pictures have
a scoped, read-only image route bound to the owning conversation, note and file.
The server requires a same-origin image subrequest, enforces a 12 MiB bound on
the open file descriptor, checks the raster structure and limits the dimensions
to 24 megapixels. It returns verified static image bytes with a fixed media type,
same-origin resource policy and private, non-stored responses. The browser
loads at most two inline pictures at once per history and downsizes originals
over 2 megapixels in memory for display. Distant rows release image sources.
The viewer uses the same protected source at original resolution. Other
attachment bytes remain accessible through their existing native and backup workflows.

The browser saves outgoing drafts as bounded multipart requests. Sending uses
a JSON draft revision and optional timestamp. Full message edits send bounded
multipart data with the original text, timestamp, sender and attachment IDs in
the conditional body field. SQLite checks these values in the update transaction
before replacing any files. A stale edit returns HTTP 409. The composer keeps
its unsaved changes. Checklist toggles compare and update the text alone.

The client keeps project summaries and the
active project detail in one canonical server-state value so mutations update
both views atomically without duplicated synchronization branches. Project pin, archive and Alert mutations target an explicit conversation ID
and update only their own state, with archiving also clearing the pin. The client excludes conflicting project mutations and invalidates
stale reads at both request start and completion. The rail derives browser-local
today/earlier Attention state and refreshes at the next future Attention time,
local midnight, and browser focus. A manual Alert takes visual precedence until
cleared and does not change activity timestamps or message labels.

Settings exports all or selected projects to a versioned SQLite
`.on-track-backup` container, including
project label configuration and message assignments. Full exports include initialized
workspace preferences; selected-project exports omit the preference row. Replacement
adopts included preferences, otherwise retains destination preferences; merge always
retains destination preferences. File-opening protection is a local exception.
Full exports and replacement candidates force it on, even for a modified backup.
An online snapshot
temporarily gains reserved payload tables containing every readable
managed file plus size, time, and SHA-256 metadata; strict canonical-schema,
integrity, foreign-key, count, size, hash, and inventory checks run before the
completed private file is streamed. Restore incrementally stages a bounded
upload, rejects raw SQLite, schema-2, and other unsupported bundles, generates
fresh managed paths, removes bundle payload tables, and compacts the current-
schema candidate. Schema 3–19 bundles are checked against their trusted legacy descriptors
before migration to schema 20 in staging. Projects from before schema 13 adopt the plain finish. Older conversations start with manual
Alert off. Older preference rows default to always displaying message time.
It then uses the maintenance gate and
restore journal to replace live state. Exact active-schema expectations come
from a trusted in-memory database built with checked-in migrations; imported SQL
never defines its own validation baseline. Complete schema inventories include
implicit indexes and owning tables; no `sqlite_` name prefix is exempt. Exact
validation precedes candidate mutation and export pruning. Writable live,
candidate, and export connections set `trusted_schema=OFF` as defense in depth;
exact schema validation is still required to reject ordinary SQL triggers.
Selective export prunes the private snapshot before reading attachments and
compacts it to remove excluded content from free pages. Selection never mutates
the source. Selection lists roots with aggregated message/file counts; selecting
a root includes its complete child closure. Graph validation rejects nested,
orphaned and cross-project origins before pruning or activation. Merge remaps
root, child, note and origin identities together, inserting origins after notes.
Full and selected exports preserve these relationships. Import preview streams and fully validates a private upload, returning
project summaries and an incremental SHA-256 digest, then disposes of staging.
Final import reuploads the file with bounded multipart mode/selection/digest
options and repeats validation; excluded payloads cannot bypass validation.
Selection is applied only to the validated candidate, before file extraction.

`database-transfer/routes.ts` owns transfer transport; `project-import.ts` prepares
fresh project, note, custom-label and attachment identities, conflict titles, and managed files; `db/project-import.ts`
inserts explicit project/note/label/attachment records in one transaction.
Replace activates the selected candidate through the existing journal. Merge
uses the exclusive maintenance gate, publishes and flushes only imported files,
then commits remapped records. Existing identities, files, and missing-file
records remain unchanged. Exact case-sensitive title conflicts receive one UTC
operation timestamp and deterministic counters within the title limit.
Rollback cleans only newly published files. A precommit process interruption may
leave unreferenced files, consistent with attachment creation; no broad orphan
cleanup is performed. Connection loss after commit remains an ambiguous result,
so the client does not retry automatically. Successful commits with failed UI
refreshes remain explicitly identified as completed imports.

Export uses JSON POST with an explicit all/selected choice and three attempts per
minute per process; GET export is no longer supported, so navigation cannot
generate a backup. The bundled client uses POST for both choices.
Legacy PUT/replace and multipart POST imports share two. Preview has a separate
two-attempt budget, and only one upload/validation import request runs at a time.
Client previews are serialized. Bundle limits remain 2 GiB, 10,000 attachments,
100 MiB per file, and 1 GiB total file bytes; explicit project lists are capped at
10,000 IDs and 1 MiB options. Merge can grow active data beyond one bundle's
limits, so partial export remains useful. No schema or backup-format version
change is introduced by selection or merge.

## Built-in examples

The server-owned Examples catalog contains one Amsterdam trip story and embedded
plain-text attachment content. Separate example list/detail/copy routes keep
originals outside SQLite and ordinary chat/backup lists. Reading performs no user
content writes. Stable slugs and content revisions travel with installed code;
copy requests check the displayed revision before writing. Copies allocate fresh
IDs and managed files, then use the existing transactional record insertion
boundary. A committed copy returns its ID even when detail refresh fails. Lost
responses never cause automatic copy retries. Current database/service providers
survive backup replacement. No schema or backup-format change is required.

Client example selection remains separate from active user-project state. The
shared timeline has an explicit read-only capability context; edit, label, native
file actions, and composition require an editable copy. The header copy action
replaces Edit. The same composer markup is disabled through a fieldset, with its
read-only notice inside and an 800 ms glow on each blocked interaction. General's Show examples
preference defaults on and is database-backed, like Appearance. Hiding affects
example selection only. Originals are replaced with app updates; copies remain
ordinary user data. See [ADR-0009](adr/0009-application-owned-examples.md).

## Trust and security boundaries

- All requests require a loopback Host and exact same-origin matching when
  Origin is supplied. API routes also reject supplied Fetch Metadata from other
  origins, including same-site requests. Guards and maintenance admission do not
  depend on raw URL spelling; intended headerless local clients remain supported.
  Vite preserves the browser-facing Host when proxying API requests.
- Native file actions and attachment-policy writes require exact same-origin
  Origin and Fetch Metadata headers. Ordinary Open and Show in Folder require
  an empty JSON object. Confirmed Open accepts only a revision, and the
  setting accepts only a boolean `restricted` field. All share a ten-action
  limit per minute. Restoring protection bypasses only the rate limit.
  The server resolves scoped IDs without exposing local paths.
- Production responses set a same-origin content security policy, deny framing,
  suppress referrers, and disable MIME sniffing.
- Input is schema-validated, SQL is parameterized through prepared
  statements/query tooling, and user notes render through a Markdown component
  with raw HTML skipped.
- Multipart note uploads are capped at 100 MiB per file and ten files per
  message. Filenames and media types are treated as untrusted metadata, not
  filesystem paths or execution instructions.
- Database export and import routes are rate-limited before transfer work runs.
- Error responses avoid internal paths and stack details.
- The database, attachments, drafts, search index and backups are plaintext.
  Filesystem permissions and loopback binding reduce
  exposure but do not protect a copied database, exported backup, or an unlocked
  user account.

Before confidential use, encryption must cover the database, WAL/journals,
backups, exports, attachments, indexes, migration, key storage, lock behavior,
forgotten credentials, recovery, and cleanup of plaintext artifacts. Backup
integrity, import conflict handling, recovery UX, and restore failure modes must
be hardened before production-readiness claims.

## Outgoing message drafts

Schema 15 keys one outgoing draft by conversation. Draft attachments share the
managed-file inventory, with exactly one owner and a stable display order.
The composer serializes writes and sends an expected revision with each save.
A send transaction creates the note, reassigns its files and rotates the draft
revision. Replaying the submitted revision recovers the same message after a lost
response. A stale save retains the local composer contents. Edit sessions use a
separate in-memory buffer. Project-scoped backups carry draft text, picker states
and attachment bytes. Merge remaps owners, and restore renews revision tokens.

## Search all projects and filter by date

The Chats rail searches conversation titles directly. A message search waits 150ms and requires at least one normalized term with three Unicode characters. All terms must occur within one saved message across readable Markdown, displayed sender and attachment filenames. Archive participates. Drafts, file contents and read-only Examples do not. Matching text stays literal. The client cancels superseded requests and shows preparation or failure explicitly.

- `POST /api/search/dates` checks for at least one message in each conversation with the existing `(chat_id, created_at, id)` index. The browser supplies local midnight at From and the midnight after To as an exclusive upper bound. This includes both selected dates across clock changes. Dates affect the Chats rail and timeline. Dashboard keeps independent scope. A source jump from Dashboard clears dates.
- `POST /api/search/messages` accepts a query, optional dates and an optional previous result cursor. It returns up to 20 newest excerpts ordered by timestamp and message ID. While the worker builds or refreshes the temporary FTS5 index, the client polls for a consistent page. Clearing the query stops polling. See [ADR-0016](adr/0016-disposable-workspace-search.md) for storage, change tracking and failure handling.
- `POST /api/chats/:id/history` loads up to 100 messages, including the requested result or one adjacent page. Stable cursors track the loaded edges independently of new sends. Only page labels and attachments are hydrated. The rail owns whole-conversation attention summaries. In a partial view, timeline filters and conversation search cover loaded messages. Users can load more at either edge. Ordinary navigation keeps the full chat read. Project search still loads the complete project and applies the dates before matching.

These local reads use validated JSON bodies and non-cacheable responses. No search terms or date choices are written to preferences or backups. First search costs depend on message volume, Markdown complexity and temporary storage. They are distinct from warm query latency.

## Project keyword search

Search defaults to the loaded conversation. Project scope loads the root and all
children, including archives, through the project read endpoint. Matching remains
client-side. Results identify their owning conversation and open its exact
message; `project-search-results.ts` builds these contextual results.
`project-search.ts` reuses cached Markdown analysis for readable text and Links,
then applies normalized literal substring AND matching across body, displayed
sender, and filenames. It intersects existing filters and keeps chronological
ordering within each conversation. Parsed-text caches belong to the mounted
workspace. The App holds last queries and unfinished message edits in memory.
Replacement import clears these caches. Returning
through Home resets filters to All and retains the All reading anchor. Typing updates that map without rendering
the timeline until the debounced query commits. Deletion/replacement clears the
relevant memory. A rehype transform highlights rendered text nodes (including
across inline formatting), preserving link attributes and skipping raw HTML;
Unicode match offsets map back to original graphemes. No raw HTML is injected;
the in-thread query stays in browser memory. The memory-only history-position hook isolates search anchors
from ordinary All/filter navigation. Current-conversation results reuse original message rendering and actions;
project-scope results open the owning conversation before mutation. The context
action restores All, focuses the original message, and briefly highlights its whole row. Project search runs linearly over a fully loaded, unvirtualized project.

## Desktop task dashboard

`GET /api/dashboard/tasks` returns one record for each tracked message whose conversation and root project are active. Each record includes its owner and root IDs, creation time, status, a bounded excerpt, Attention membership, first filename and attachment count. The client renders read-only Markdown and uses the existing sidebar order for project and optional subthread rows. The response includes every eligible completion. The client folds Done to its count and reveals batches of 20 across all visible rows.

The mounted Chats and Dashboard panes retain independent selections, expanded branches and scroll positions. Selecting Main on Dashboard includes all active children, even when folded. Selecting a child limits the board to that conversation. Chats opens only the selected conversation. Dashboard scope changes only through its rail, its toolbar clear action or loss of the selected conversation. Sort and View preferences live in the workspace database.

`GET /api/dashboard/sources/:noteId` resolves the current owner before opening and focusing the original message. Dragging and the keyboard selector call the same expected-status write as Chats. After a write, other tabs receive a content-free invalidation and reread their local data. Window focus and dashboard entry also refresh the board. [Task model](adr/0015-message-task-status.md)

## Critical user journeys

- Search across projects, apply an inclusive range of local dates, open a
  matching subthread or archived message in context and clear either filter
  independently.
- Create an empty independent subthread or continue from a message, follow source
  links, and branch again into a sibling while preserving independent settings
  and saved outgoing drafts.
- Search the current conversation or enable Project to include Main and all
  children, including archives; combine with history filters and open a result
  in its owning conversation without losing the query or composer draft.
- Empty state -> create project -> customize title/accent -> add multiline note.
- Create/switch multiple projects and preserve project-specific histories.
- Pin/unpin projects, preserve pin order across restart/backup, and scan project
  titles and current/earlier Attention status in the project rail.
- Expand and collapse one long message without affecting its neighbors, change
  the project default, and preserve that default through restart and backup.
- Copy, edit, timestamp-adjust, and delete notes while preserving deterministic
  ordering.
- Switch the compact composer between You and a named participant, create a
  left-aligned attributed message, retain its normal labels/files/actions, and
  edit its attribution back to You.
- Select draft text, apply Markdown from the compact add/edit strip or a familiar
  Cmd/Ctrl shortcut, retain the intended selection, and save rendered Quote and
  GFM Table output in the desktop composer.
- Schedule future-dated messages and let the current/future boundary advance
  without losing focus on a message control.
- Export and restore a versioned backup bundle through Settings with validation.
- Choose Light, Neutral, or Dark from accessible preview radios in Appearance,
  reload without a theme flash, and retain preferences through cleared browser
  storage, fresh profiles, restart, and full-backup replacement.
- Attach a local file to a message, edit message attachments, filter the project
  history to messages with attached files, and use separate eligible Open and
  Show in Folder actions. Confirm an additional type, cancel another attempt
  and restore protection from another tab while a confirmation is pending.
- Set, change or clear a message task in Main and in a subthread. Combine
  statuses with ⌘/Ctrl-click, then disable Task status in Edit and verify the
  remaining filters, existing tasks and keyboard focus.
- Add, rename, order and toggle up to five custom project labels with immediate
  limit feedback; apply several labels to one message, combine filters,
  deactivate a label without deleting assignments, or remove a custom definition
  and its tags while preserving messages. Reopen the persisted state after
  restart or backup import.
- Stop and restart the server against the same isolated data directory and
  recover all state.
- Complete the flow in a desktop browser using the pointer and keyboard, with
  visible focus and no unexpected outbound request.

## Quality gates

- `npm run build`: clean and build client/server production output.
- `npm run typecheck`: browser and server TypeScript checks.
- `npm run lint` and `npm run format:check`: static and formatting checks.
- `npm run test:coverage`: unit, component, API, and database suite with enforced
  80% behavior-bearing coverage thresholds.
- `npm run test:migrations`: focused real-SQLite migration/integrity tests.
- After `npm run build`, run the [desktop Chromium command](../CONTRIBUTING.md#desktop-verification)
  with its exclusions for tests that switch to narrow layouts. It covers the
  offline cookbook, task status, subthreads, switching
  workspaces, dashboard source navigation and status edits, keyboard focus,
  attachment actions through a test adapter and server restart.
- `npx playwright test --config=branding/threadstr/task-status/playwright.config.ts --project=desktop-chromium`
  checks the approved design specimen, including its embedded cookbook view.
- `npm run security:check` audits runtime and development dependencies and fails on high or critical findings.
- `npm run release:check`: version, license, required-file, tag, and tracked-data
  contract.
- `npm run verify` is the CI/release aggregate. Its unfiltered E2E step runs
  every configured Playwright project. For local desktop verification run the
  relevant component commands individually and select desktop Chromium.
- `npm run test:managed-uninstall`: disposable real-process retention/purge smoke;
  Node 24 exercises the dispatcher, while Node 22 uses the source CLI directly.

Vitest discovery is scoped to application tests under `src/` and maintainer tests
under `scripts/`, excluding unrelated local tooling and demo suites.
Vitest runs test files sequentially when `CI` is set to reduce competing SQLite,
durable filesystem, and native permission-check work on shared runners. Local
runs retain file parallelism; explicit concurrency inside tests and existing
test/subprocess deadlines are unchanged. Use `CI=true npm run test:coverage`
to reproduce the unit-suite scheduling locally.

GitHub Actions repeats full Linux verification on Node 22.16 and 24, exercises
native SQLite dependency installation/tests for both runtimes on Linux and
macOS and for Node 24 on Windows, includes disposable managed-uninstall smoke in
that native matrix, performs dependency review and CodeQL analysis,
and publishes only a matching tag whose commit is already on `main`. Unit tests
cover every native command shape; current manual dispatch
evidence is limited to one user-reported macOS host, with Windows and Linux
desktop smoke tests pending.

## Architecture constraints

- Keep one local process as the only database writer for this phase.
- Add every schema change as a new migration with rollback/error-path tests.
- Treat native mutable attachments, imports/exports, external URLs, encryption,
  OS integration, and sync as new trust-boundary work requiring dedicated plans
  and security review.
- Do not promise peer-to-peer sync until identity, pairing, transport, conflicts,
  deletion, recovery, and discovery/relay behavior are explicitly designed.
- Do not call the product NDA-safe or production-ready before encryption,
  recovery, and hardened backup/restore semantics are complete.

## Maintenance rule

Update this file when system design, boundaries, data ownership, deployment, or
quality commands change. Preserve superseded rationale in `docs/adr/`.
