# threadstr project

## Vision

threadstr is an open-source, private-by-default personal project tracker for
managers, project managers, and individuals. It replaces scattered notes,
decisions, meeting records, and progress spreadsheets with a familiar private
chat-like stream: the user writes to their own project, not to a team.

The long-term product promise is user ownership. It should run locally, avoid
third-party data services, and eventually protect copied local data well enough
for confidential work. Version 0.0.3 added managed mutable attachments and
complete versioned backups, but does not yet fulfill the encryption or hardened
recovery parts of that promise.

## Current phase

Version 0.3.0 adds desktop task status and a Tasks filter to conversations. threadstr runs locally under
Apache License 2.0. Its database, attachments, and backups are unencrypted.
Managed installations provide the `thr` CLI and the `ontrack` compatibility
alias. The managed compatibility floor is `0.0.7`.

## Current objective

Track a message through To do, In progress and Done while reading its conversation.
A single status shares the ordinary label line. The Tasks filter supports multiple statuses and works with Files, Links and descriptive labels. See the [desktop prototype and implementation plan](plans/0041-v0.3.0-message-task-status.md).
Projects and subthreads gain an expandable shortcut strip and a persistent Alert.
Messages use a Label and More toolbar and a workspace preference for time
visibility. Schema 13 adds twelve project accent choices to the same persistence and backup
flow. Messages can be selected together and copied, moved, deleted or [exported as Markdown or plain text](plans/0040-selected-message-export.md). Copy and
Move retain every label, including custom names and symbols specific to the
source conversation. Schema 14 preserves these on individual messages. Format 1
supports legacy bundles from schemas 3–15. Schema 15 saves one outgoing draft
per conversation, including its attached files and picker settings. Markdown task
boxes can be checked in place, single newlines display as line breaks, and search
briefly highlights the opened message. See [plan 0039](plans/0039-message-drafts-checklists-and-reading.md). The preceding release scope is in
[plan 0035](plans/0035-v0.2.0-release-preparation.md).

The published v0.1.1 release includes the completed flat UI and design cookbook
slice in [plan 0029](plans/0029-flat-ui-and-design-contract.md), plus intersecting
history filters, database-backed preferences and custom project labels in
[plan 0031](plans/0031-multi-filters-durable-preferences-custom-labels.md).
The v0.1.1 release used schema 9. The canonical
standards are [DESIGN.md](../DESIGN.md), with an interactive reference under
[branding/threadstr/ui](../branding/threadstr/ui/README.md). The Zod dependency
fix for issue #72 and the static-serving and paired Vitest updates are published
in v0.1.1; verification and tracker evidence are recorded in
[plan 0025](plans/0025-security-audit-response.md#pre-release-security-maintenance-slice-a-2026-10-29). Security phases 1–4 remain implemented;
optional Phase 5 remains deferred. Identity and compatibility decisions remain
in [ADR-0010](adr/0010-threadstr-identity-and-cli-transition.md) and
[compatibility guidance](compatibility.md).

Local qualification of v0.1.0/schema-7 upgrades, selected backup replacement
and merge, and schema-9 update recovery is recorded in
[plan 0032](plans/0032-release-upgrade-and-recovery-qualification.md).
The [v0.1.1 release workflow](https://github.com/satankov/on-track/actions/runs/40955814178)
passed full verification on Linux Node 22.16.0 and 24 and managed lifecycle/update
checks on Linux x64, Windows x64, and macOS arm64/x64. Clean-machine installation,
real desktop behavior, accessibility, and live published-upgrade evidence remain
separate validation requirements.

Complete installation/platform and upgrade validation, retain the manual Node
matrix and plaintext warnings, and record remaining evidence limits. Desktop is
the primary design target. Browser tests cover the mobile layout.

## v0.0.1 outcome

- The core project-chat workflow works at representative desktop and mobile
  browser widths and is keyboard accessible.
- Notes and project customization persist in a local SQLite database outside the
  source checkout.
- The runtime binds only to loopback and has no account, telemetry, cloud, or
  outbound runtime dependency.
- A fresh user can install/build/start with `npm run quickstart`, stop with
  `Ctrl+C`, and later restart with `npm start`.
- Build, type, lint, format, test, coverage, migration, browser E2E, release, and
  dependency-security gates are reproducible locally and passed on the published
  release commit across the configured GitHub Actions workflows.

## v0.0.2 outcome

- Settings opens as a workspace mode and supports local SQLite database export
  and import.
- Messages render Markdown, display as grouped chat bubbles, and support copy,
  edit, timestamp adjustment, and deletion.
- The main composer can send backfilled messages with a selected timestamp and
  reuses the same timestamp pattern while editing existing messages.
- Projects can be edited and deleted from the workspace without modal dialogs.
- Plaintext warnings remain accurate: exports and the active database are local
  readable SQLite files, and import replaces local data rather than merging.
- Database transfer endpoints are rate-limited as defense in depth around local
  filesystem and database work.

## v0.0.3 outcome

- Attachment bytes live in repository-owned sidecars while SQLite retains stable
  identity and metadata without content BLOBs.
- External edits preserve attachment identity and refresh size/modified metadata;
  missing, unreadable, and unsafe files remain recoverable records.
- Settings exports and restores one validated `.on-track-backup` containing the
  database and every readable attachment, with bounded staging and startup
  recovery for interrupted replacement.
- Eligible managed files can be opened with their operating-system association
  or shown in their folder through scoped, shell-free native actions. Executable
  and launcher-like files are blocked from Open.
- Desktop Chromium and mobile WebKit E2E use a fake adapter to prove native action
  requests, external edits, stable identity, focus refresh, and restart without
  launching desktop applications.

## v0.0.4 outcome

- The main workspace uses a flatter desktop-first hierarchy, compact auto-growing
  composer, and vertical history filters without losing mobile regression
  coverage.
- Light, Neutral, and Dark themes are accessible, apply before React renders,
  and remain browser-local rather than entering project data or backups.
- Messages support several durable built-in labels, and each project controls
  which optional labels appear in its composer and history filters.
- Node.js 22 is supported from 22.16.0 on macOS and Linux; Windows requires
  Node.js 24. Startup enforces that platform-specific policy, and CI exercises
  each supported runtime/operating-system pair.
- Note writes and client project-state updates have one canonical path; backup
  schema validation is derived from checked-in migrations; the unused attachment
  download route and obsolete schema-2 backup restore path are removed.

## v0.0.5 outcome

- Chronological history marks the first future-dated message with a silent,
  square-edged, full-width accent fade and accessible separator. The boundary
  advances or disappears at delivery time without remounting message controls.
- The current project-rail slice adds persistent project pins, current-time
  message previews, and today/earlier Attention status without changing message
  activity ordering.
- Pinned controls stay visually quiet at rest on hover-capable layouts, and long
  Markdown messages can be expanded or collapsed using a project-level default
  that persists through restart and backup restore.

## v0.0.6 outcome

- The shared add/edit composer provides an optional compact Markdown strip with
  selection-aware formatting, GFM table insertion, and familiar textarea-scoped
  shortcuts without changing stored note or backup formats. Timestamp and
  Markdown rows share one compact visual system at desktop and mobile widths.
- The same composer can attribute messages to a free-form participant name.
  Those messages use one neutral left-aligned bubble, stable sender-name color,
  and all existing message labels, filters, files, and actions. Schema 6 and the
  versioned backup contract preserve this optional attribution.
- Home navigation, per-project session reading positions, and independently
  collapsible Pinned and Projects sections improve movement through the private
  notebook without adding persistent navigation data.
- The add/edit composer grows to eight lines, sidebar previews present inert
  plain text extracted from Markdown, and Links filters messages using the same
  parsed Markdown/GFM URL policy as rendering.

## v0.0.7 outcome

- [Archive](plans/0018-project-archive.md) adds a third sidebar section and
  versioned archive state in database/backup schema 7.
- [Selective backups and import](plans/0019-selective-backups-and-project-import.md)
  support project selection, validated previews, independent-copy merges, and
  selected replacement using the existing guarded storage boundaries.
- [Composer and filter fixes](plans/0020-composer-drop-and-filter-scroll.md)
  add visible file-drop targets, restore All reading positions after filtering,
  position other filters near current work, and give add/edit drafts full width
  above a toolbar that remains reachable in short viewports.
- [Managed installation and CLI](plans/0021-managed-install-and-cli.md) is the
  active delivery slice: private Node, Git-free source installation, background
  lifecycle commands, and version-specific updates with database recovery.
  [Separate OS guides](install/README.md) retain full manual instructions.
  Installer assets are published; installation defects and remaining platform
  evidence are recorded in that plan and the OS guides.

## Current capabilities

- [Project subthreads](plans/0034-project-subthreads.md) keep the project as its
  main conversation and add one flat level of independently named conversations.
  Independent subthreads and continuations start empty; continuations retain
  source links without copying messages. Deleting a source message retains its
  continuation links at the source date and keeps return navigation anchored there. Children inherit the root accent
  dynamically and own their labels, message-display setting, pin and archive
  state. Project selection reveals five indented children with Show all for the
  remainder. Each child has its own Edit form and sidebar shortcuts. Search's Project
  checkbox covers Main and every child from any conversation in the project.
  [ADR-0014](adr/0014-flat-project-subthreads.md) records ownership, provenance,
  and backup decisions. AI responses remain a distant product possibility with
  no implementation scope or context-sharing contract yet.

- [Multi-filters, durable preferences and custom labels](plans/0031-multi-filters-durable-preferences-custom-labels.md)
  add intersecting Cmd/Ctrl-selected history filters, database-backed theme,
  Examples visibility and rail disclosures, and up to five custom labels per
  project with eight-character names, optional glyphs, drag ordering, enablement
  and Save-based removal. Cleared/deleted definitions remove only their message
  tags; messages remain. Desktop filter height is independent of composer growth.
  The labels slice introduced schema 9; full backups include preferences and all exports
  preserve project definitions and assignments.

- Conversation keyword search filters loaded message text, participant names,
  and filenames locally. Its compact magnifier/input UI combines with history
  filters, highlights matches, shows counts, restores reading positions, and opens
  matching messages in context. Last queries are remembered per conversation for the
  app session until cleared. Project scope includes Main and every child,
  including archives; query matching remains local. No search index is required. See
  [plan 0028](plans/0028-project-keyword-search.md).

- Current source adds contextual beginning/end history controls, a short accent
  response when sending or saving an edited note, and managed uninstall with separate opt-in data
  deletion. See [plan 0027](plans/0027-history-controls-send-feedback-and-uninstall.md)
  and [uninstall guidance](install/README.md#uninstall-next-release). Keyboard
  shortcuts, database schema, and backup format are unchanged.

- Home preserves project-first navigation and adds explicit GitHub release checks,
  compatible managed/manual update instructions, and curated guide/source links.
  The reserved bug-report block is a noninteractive coming-soon placeholder.
  No polling, automatic updates, diagnostic collection or reporting service is
  introduced. See [plan 0024](plans/0024-home-updates-and-support.md).

- Built-in Examples contains one read-only 🇳🇱 Trip to Amsterdam notebook. Users
  explore its filters and create independent editable projects; originals update
  with the app and stay out of backups. General settings can hide Examples using
  a database preference. See [plan 0022](plans/0022-built-in-examples.md).

- Create and switch between personal project chats, return Home through the
  threadstr brand, and retain reading positions during the current browser session.
- Independently collapse the Pinned, Projects, Archive, and Examples sidebar sections;
  database preferences retain their state across reloads and cleared browser storage.
  Pinned, Projects, and Archive headers remain visible when empty.
- Pin and unpin projects in a stable sidebar section without changing their
  message-activity timestamps.
- Archive and restore projects from the shortcuts on their sidebar row. Archiving clears the pin, preserves all content, and
  leaves projects editable; restoration returns them to Projects.
- Rename a project and select a restrained accent color.
- Add multiline Markdown notes in deterministic chronological order.
- Attribute notes to a named participant from a compact composer row, or switch
  back to You, without creating participant accounts or project settings.
- Format selected or placeholder text from the compact Markdown strip, or use
  Cmd/Ctrl shortcuts for bold, italic, link, quote, lists, checklist, and code.
- Expand and collapse long Markdown notes, and choose each project's initial
  long-message state from Edit project.
- Schedule future-dated messages and see a live, unobtrusive boundary between
  current history and messages whose timestamps have not arrived.
- Add local files to project messages with optional text context, including
  attachment add/remove while editing a message. Drag files onto the highlighted
  composer or use Attach; both add/edit modes use a full-width text field above
  their controls.
- Filter the open project history to messages with attached files or automatically
  detected Markdown/GFM links. Returning to All restores the reading position;
  other filters open around their latest current and first future messages.
- Assign one task status alongside Pin, Attention, Decision, Question, Risk, Milestone and custom labels. Filter by any selected status and all selected ordinary filters.
- Scan project names and see whether an applied Attention label belongs to today
  or an earlier message directly from the sidebar. Current source removes
  last-message previews entirely; Attention still advances at future timestamps
  and local midnight. See [plan 0033](plans/0033-release-candidate-ui-trim.md).
- Open eligible managed files with the operating system's default association,
  or show their safe managed folder. Open uses an explicit document/media
  allowlist; other types remain accessible through Show in Folder.
- Copy, edit, timestamp-adjust, and delete notes.
- Export all or selected projects to a versioned `.on-track-backup` bundle with
  their messages and attachments. Preview and select imported projects, then
  merge independent copies with conflict renaming or replace the whole database.
- Choose Light, Neutral, or Dark appearance from large previews in Settings;
  the database preference applies immediately and survives browser-data clearing.
- Persist state across browser and server restarts.
- Use a responsive, accessible browser interface served from a local process.

## Near-term priorities

1. Complete managed CLI installation and recovery gates, then prepare the next
   release candidate with review and the preserved platform-scoped manual
   Node 22.16/24 verification matrix.
2. Continue hardening backup, restore, integrity checking, recovery, and
   conflict-free import semantics before users entrust irreplaceable data to the
   application.
3. Design the encryption threat model, unlock and recovery experience, encrypted
   database/sidecar/attachment handling, and plaintext migration.
4. Evaluate further label workflows after observing the built-in and bounded
   custom labels in planning, decision, risk, and milestone use.
5. Evaluate native desktop packaging once the storage and key lifecycle are
   credible.

## Long-term direction

Explore an iPhone client and device-to-device synchronization without mandatory
cloud infrastructure. Peer-to-peer sync is a separate architecture phase: it
requires device identity, pairing, encryption in transit, conflict semantics,
offline history, deletion rules, recovery, and relay/discovery decisions. The
current stable IDs, explicit migrations, and repository boundaries preserve
options without pretending those choices are solved.

## Current non-goals

Collaboration, accounts, cross-project or semantic search, encryption,
NDA-safe claims, native installers, mobile apps, peer-to-peer sync, public
hosting, analytics, and telemetry.

## Product decisions

- A chat is a private project notebook, not a cooperative messenger.
- Data is local by default and stored outside the Git checkout.
- Settings is the sole action in the sidebar footer. The user guide and backup
  settings explain the plaintext storage model.
- Manual GitHub source installation supports Node.js 22 from 22.16.0 on macOS
  and Linux and Node.js 24 on Windows, macOS, and Linux. Managed CLI delivery
  adds a private pinned runtime and fixed source assets alongside that workflow;
  no desktop wrapper or global npm package is introduced.
- The project is open source under Apache License 2.0, including commercial use.

## Roadmap and tracker

The public repository and release are:

- [GitHub repository](https://github.com/satankov/on-track)
- [v0.0.1 release](https://github.com/satankov/on-track/releases/tag/v0.0.1)
- [v0.0.2 release tag](https://github.com/satankov/on-track/releases/tag/v0.0.2)
- [v0.0.3 release tag](https://github.com/satankov/on-track/releases/tag/v0.0.3)
- [v0.0.4 release tag](https://github.com/satankov/on-track/releases/tag/v0.0.4)
- [v0.0.5 release tag](https://github.com/satankov/on-track/releases/tag/v0.0.5)
- [v0.0.6 release](https://github.com/satankov/on-track/releases/tag/v0.0.6)
- [Issues](https://github.com/satankov/on-track/issues)

GitHub is the backlog and ownership tracker. The current security audit response
and dependency remediation are recorded in [plan 0025](plans/0025-security-audit-response.md).
Native-action smoke tests are tracked in
[issue #32](https://github.com/satankov/on-track/issues/32), filesystem drag/drop
validation in [issue #33](https://github.com/satankov/on-track/issues/33), and
managed installation/upgrade validation in
[issue #34](https://github.com/satankov/on-track/issues/34).
[Issue #61](https://github.com/satankov/on-track/issues/61) is closed: v0.1.0
introduced the mobile focus fix and regression test, and the v0.1.1 release
workflow passed the attachment-safety browser test on Linux Node 22.16.0 and 24.
[Issue #72](https://github.com/satankov/on-track/issues/72) is closed with the
patched Zod pin and bounded-validation coverage published in v0.1.1.
Native uninstall validation is tracked in
[issue #62](https://github.com/satankov/on-track/issues/62); history/composer
assistive-technology validation is tracked in
[issue #63](https://github.com/satankov/on-track/issues/63).
The [release procedure](RELEASING.md) covers preparation and publication.
Broader product priorities above remain strategy until scoped. Durable decisions
live in `docs/adr/`; significant work lives in `docs/plans/`.

## Current risks

- A copied threadstr database is readable because at-rest encryption is absent.
- Plaintext backup bundles contain readable database metadata and attached file
  bytes. Replace mode removes all current projects and files; Merge mode adds
  selected independent projects. Neither mode merges message histories. A lost
  import response requires checking current projects before retrying.
- Source installation requires a supported Node.js LTS line and a native SQLite
  dependency. Node 22 support ends no later than upstream support, currently
  2027-04-30. The next candidate must pass full verification on Node 22.16 and
  24 on Linux, plus native SQLite install/test coverage on macOS for both lines
  and on Windows for Node 24; every future release candidate must pass those
  gates, and dependency upgrades can still affect portability.
- Managed installation requires additional clean-machine, background-process,
  and interrupted-update evidence for each advertised OS/architecture. Its
  database checkpoints remain plaintext, need free disk space, and are not
  independent backups of attachment files. Existing pre-protocol source releases
  must be stopped and upgraded manually before explicit adoption.
- Dependency advisories require ongoing review and compatible updates. A clean
  audit is a point-in-time check, not a guarantee that every dependency is safe.
  Plan 0025 records the Zod, static-serving and Vitest patches, plus the deferred
  multipart advisory: its affected `saveRequestFiles()` API is unused, while
  application uploads use `request.parts()` and owned staging. Reassess that
  exposure before adopting another multipart API.
- Restoring a v0.0.3/schema-2 backup bundle has been unsupported since v0.0.4.
  Live v0.0.3 databases still migrate at startup. The original compatibility
  decision is recorded in [plan 0012](plans/0012-node-22-and-complexity-simplification.md).
- Native command construction is tested for macOS, Windows, and Linux, but real
  OS dispatch has been manually reported only on one macOS host. Windows and
  Linux desktop integration remains unverified.
- Browser file-drop regressions pass, but actual Finder-origin dragging and
  cancellation remain manually unverified; this is separate from native Open.
- Managed uninstall has passed on disposable macOS arm64 installations under
  Node 22 and the pinned Node 24.14.0 runtime, including the two-process
  dispatcher, default retention, and explicit deletion. The v0.2.0 native CI
  runs also passed the uninstall smoke on Windows and Linux. Remaining native
  recovery and cleanup checks are tracked in [issue #62](https://github.com/satankov/on-track/issues/62).
  It preserves unknown files and small ownership locks; only explicit
  `--delete-data` removes project content. See ADR-0012 and plan 0027.
- Loopback HTTP narrows exposure but is still a trust boundary requiring Host,
  Origin, content-security, and input-validation controls.

## Maintenance rule

Update this file when vision, phase, non-goals, success criteria, or cross-feature
priorities change. Do not use it as a session log.
