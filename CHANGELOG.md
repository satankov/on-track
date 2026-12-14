# Changelog

All notable changes to threadstr (formerly On Track) are documented here. The project follows
[Semantic Versioning](https://semver.org/spec/v2.0.0.html). While the version is
below `1.0.0`, releases may contain breaking changes.

## [Unreleased]

## [0.3.0] - 2026-12-14

### Added

- Turn a message into a task from **Label**. Choose **To do**, **In progress**
  or **Done**. Change or clear it from the status icon on the message.
  Use **Tasks** to filter a conversation. Hold ⌘ or Ctrl to combine statuses
  with other filters. Each conversation can turn off new tasks in **Edit**.
- Review tasks across active projects on the **Dashboard**. Drag a card or use
  its status selector to update the original message. Open a card to see its
  context. Group by project or subthread, change the sort order, and expand
  **Done** to see completed work.
- **Search all projects** finds titles, message text, senders and filenames
  across Chats and Archive. Open a result in context and load earlier or later
  messages as needed. The calendar filters Chats and messages by local date,
  including both endpoints.
- Choose Graphite, Mist or Linen in addition to the six solid and six gradient
  project accents. Existing projects keep their colors.

### Changed

- Chats and Dashboard use a connected sidebar tree, rounded controls and blue
  selection states. They remember their own selections and reading positions.
  **Back** and **Save changes** stay visible while you scroll in Edit.
- Expand the composer to 12 lines, format inline code and code blocks
  separately, and pick a timestamp from the calendar. A **Future message**
  divider, a tinted background and clocks mark upcoming notes.

### Fixed

- Saving an older edit now detects a change to the sender, timestamp or attached
  files in another window, even if the text is identical. The newer message and
  files are preserved, and your unsaved edit stays in the composer.
- Search previews keep the matching text visible after Unicode case conversion
  or accent normalization, and avoid splitting emoji.
- The task picker keeps all three statuses and the clear button visible when
  enlarged text leaves little space in the label menu.

### Security

- **Restrict opening by file type** starts enabled. If you turn it off, opening
  an additional file type requires confirmation each time. Known executables,
  scripts, installers and macro-enabled Office files remain blocked from Open.
  Only open files you trust, including files restored from a backup.
- The managed app uses [Node.js 24.24.0](https://nodejs.org/en/blog/vulnerability/december-2026-security-releases).
  Existing launchers [retain their original interpreter](SECURITY.md#managed-runtime).
- The lockfile updates [cross-spawn](https://github.com/advisories/GHSA-ghv9-86vm-4v8m)
  to 7.1.2 and [minimatch](https://github.com/advisories/GHSA-3924-r96c-gp9w)
  to 11.0.13. The release audit now includes development dependencies.

### Upgrading from v0.2.2

- **Export a backup before updating.** Wait for **Draft saved**, finish any
  edits and refresh all open tabs after the update. Startup migrates schema 15
  to 20. Existing Todo labels become **To do**. The other migrations store
  Dashboard preferences, neutral accents and attachment protection.
- Format-1 backups from schemas 3 through 20 can be imported. Replacement
  always restores file-opening protection. Merge keeps your local choice.
  Returning to v0.2.2 requires a pre-upgrade backup.
- Managed installation remains experimental. The first workspace search can
  take time in large notebooks. The database, files, backups and temporary
  search index are unencrypted. See [known limitations](docs/PROJECT.md#current-risks).

## [0.2.2] - 2026-11-18

### Fixed

- Restore mobile navigation focus after creating a project without overriding
  a control the user has already focused.

### Maintenance

- Isolate managed-install tests from the runner's command search paths while
  preserving coverage for conflicting commands.
- Keep database schema 15, backup format 1, and managed compatibility floor
  `0.0.7` unchanged from v0.2.1.

## [0.2.1] - 2026-11-17

### Added

- Drafts autosave separately in each conversation, including attached files,
  sender, and message time. Full backups and selected-project backups include drafts.
- Toggle a Markdown task box directly in a saved message. Open a search result
  in its original history to see the matching message briefly highlighted.
- View saved JPEG and PNG attachments in the conversation. Select a picture for
  a larger view. Messages with several pictures show thumbnails beside their filenames.
- Use **More → Select messages** to copy, move, delete, or export several
  messages together. Shift-click selects a range. **Select all** selects the
  current filtered history. Copy and Move preserve times, senders, files, and
  labels, including custom labels. Copies are independent.
- Choose **Export** to preview the selected messages as Markdown or plain text,
  then copy the text or download it. You can include labels. For messages with
  attachments, the excerpt reports how many files were omitted.
- Choose from twelve project accents, including six new gradients that run
  across your messages in a conversation. Existing projects keep their original
  solid color.
- Use the shortcuts on a project or subthread to toggle Alert, pin, archive, or
  delete it. Hover, focus, or tap to reveal the shortcuts. An enabled Alert
  stays visible independently of message labels.

### Changed

- A single Enter in a message now renders a line break.
- Message actions are grouped under **Label** and **More**. Message times are
  visible by default. Turn off **Settings → General → Always show message time**
  to reveal them on hover, focus, or tap.
- The conversation header shares the history background. The workspace has
  fewer dividers, flat rail and header controls, and no “Local only” footer.
  Text fields show the caret without a focus border. Mouse-revealed shortcuts
  and message options close when the pointer leaves. **Save changes** appears
  below the edit fields. Archive and Delete are available in the rail.

### Upgrading from v0.2.0

- Export a backup **before updating** if you may need to return to v0.2.0.
  Opening the workspace in v0.2.1 migrates its database from schema 11 to 15.
  The migrations add alerts and message-time preferences, project accents,
  transferred custom labels, and saved drafts. v0.2.0 cannot open the migrated
  database. v0.2.1 reads format-1 backups from schemas 3 through 15.

### Security

- Update `@fastify/static` and the build and lint tools that use `glob` and
  `minimatch`. The lockfile now resolves `glob` 14.0.6 and `minimatch` 11.0.9,
  which include the fixes for [glob cancellation](https://github.com/advisories/GHSA-3g3m-2fjr-6pw4)
  and [minimatch pattern expansion](https://github.com/advisories/GHSA-g3hv-75wg-m249).

### Known limitations

- The local database, attachments, and backups are unencrypted. See the
  [storage and backup guide](docs/USER_GUIDE.md#where-your-data-lives) before
  choosing what to keep in a project.

## [0.2.0] - 2026-11-02

### Added

- Create empty subthreads within a project, or continue from a message with a
  link back to its source. Subthreads stay one level deep and have independent
  labels, message-display settings, pins, archives, and session drafts.
- Search Main and all subthreads, including archived conversations, with the
  Project option. Open results in their own conversation while retaining the
  search query and unsaved draft during the app session.
- Preserve continuation links at the source message's date after that message
  is deleted, including return navigation, restart, backup, and import.

### Changed

- Simplify the sidebar to compact title-only project and subthread rows, with
  Attention indicators, a shared Attention/pin slot, full-width child hover
  states, and count-free section headings. Remove last-message previews.
- Display the built-in Open question label as Question without changing its
  stored identity, and simplify workspace guidance and filter shortcuts.
- Update the paired React packages, rate limiting, Drizzle ORM, development
  tooling, and pinned checkout, setup-node, and CodeQL actions. Keep the
  supported Node 22.16+/24 platform matrix.
- Advance the database and backup schema from 9 to 11. Project backup selection
  includes Main and every subthread; merge imports preserve their relationships
  with fresh identities. Validated schema 3–10 backups migrate in staging.
  Backup format 1, data paths, the `ontrack` alias, and the managed compatibility
  floor `0.0.7` remain unchanged.

### Known limitations

- This remains a plaintext alpha: databases, attachments, checkpoints, and
  exported backups are not encrypted. Export a backup before upgrading; older
  releases cannot reopen a schema-11 database after activation commits.
- Managed installation remains experimental. Clean-machine installation,
  live published upgrades, native-platform behavior, and assistive-technology
  checks still require evidence. Automated checks do not establish those guarantees.
- Previously deleted sources in a schema-10 development database have no
  recoverable timestamp; their continuation links retain a conversation-only
  fallback. Deleting the source conversation makes its backlink unavailable.
- Moderate glob/minimatch dependency advisories remain; the reviewed application
  path does not expose their documented attack inputs. The audit has no
  high/critical findings; remediation and exposure details are tracked in
  [the release plan](docs/plans/0035-v0.2.0-release-preparation.md#dependency-audit-follow-up).

## [0.1.1] - 2026-10-29

### Added

- Combine history filters with Command/Control selection on desktop or taps on
  touch devices. Selected filters intersect with each other and project search.
- Store theme, Examples visibility, and sidebar disclosure preferences in the
  local database so they survive cleared browser storage. Full backups include
  these preferences; selected-project backups and merge imports preserve the
  destination workspace's preferences.
- Configure up to five custom labels per project, with short names, optional
  symbols, enablement, drag ordering, and explicit Save-based removal. Removing
  a label clears its assignments without deleting messages.

### Changed

- Refresh the workspace with a consistent flat visual design, compact controls,
  and project-label editing. Desktop filter height stays independent of composer
  growth.
- Advance the database schema from 7 to 9 for preferences and project labels.
  Legacy backups remain importable; backup format 1, existing data paths, the
  `ontrack` alias, and managed compatibility floor `0.0.7` remain unchanged.

### Security

- Update Zod to 4.6.7 to reject oversized bounded collections before allocating
  per-element validation errors, with regression coverage for labels,
  attachments, and backup selection.
- Update `@fastify/static` to 10.1.7, including the case-folded path guard fix,
  and Vitest/coverage to 4.1.12 for the upstream mock-registration fixes.

### Known limitations

- This remains a plaintext alpha: databases, attachments, checkpoints, and
  exported backups are not encrypted. Export a backup before upgrading; older
  releases cannot reopen a schema-9 database after activation commits.
- Managed installation remains experimental. Clean-machine installation,
  published-candidate upgrades, and remaining native-platform and
  assistive-technology checks still require evidence. Local automated checks
  do not establish those guarantees.

## [0.1.0] - 2026-10-22

### Added

- Current-project keyword search matches message text, participant names, and
  filenames, combines with history filters, highlights matches, and opens results
  in context. Queries stay in memory for the app session; no search service or
  database change is required.
- Contextual beginning/end buttons navigate the current project history, with
  keyboard focus and reduced-motion support.
- Sending or saving an edited message gives the composer a brief project-accent
  glow. New messages enter gently after saving. Enter remains a newline;
  Cmd/Ctrl+Enter submits.
- `thr uninstall` removes the managed app and private dependencies while keeping
  projects. Explicit `--delete-data` also removes project data after confirmation.
  Unrecognized files and external exports remain; Windows cleanup reports its
  eventual result separately after the launcher exits.

### Fixed

- Delayed mobile project navigation no longer steals focus from a message or
  attachment control reached before navigation finishes.

### Security

- Enforce loopback Host and exact Origin checks independently of encoded URL
  spelling, reject cross-origin API Fetch Metadata, and preserve development
  proxy compatibility. Backup export now requires JSON POST for all selections;
  GET export is no longer supported.
- Reject unexpected SQLite schema objects, including reserved-name objects,
  before imported candidates or export snapshots can execute their triggers.
- Limit native attachment Open to explicit document/media formats. Other files
  remain accessible through Show in Folder without changing stored data.
- Apply compatible security updates to the server and development dependencies.

### Known limitations

- This remains a plaintext alpha. Back up important projects; local databases,
  attachments, and exported backups are not encrypted.
- Managed installation remains experimental. Clean-machine installation,
  published upgrades, and native Windows/Linux validation remain incomplete.
- Native uninstall and assistive-technology validation remain tracked in issues
  #62 and #63. The Linux/mobile-WebKit attachment focus failure in issue #61
  remains unresolved by local macOS passes.
- Database and backup schema remain 7; the managed compatibility floor remains
  `0.0.7`. Existing data paths, backup formats, and the `ontrack` alias are retained.

## [0.0.9] - 2026-09-16

### Added

- An Examples sidebar group with a simple read-only trip-planning notebook and
  independent editable copies, including its trip-planning attachment. App updates
  maintain the original without changing user copies or adding examples to backups.
- Settings → General → Show examples, enabled by default and saved in this browser.

- Home offers explicit GitHub release checks and installation-aware update
  instructions, with backup/source links and an inert bug-report placeholder.
  Normal project work remains offline; there are no automatic updates.

### Changed

- This release introduces the threadstr identity and primary `thr` command.
  `ontrack` remains a supported compatibility alias; existing data, settings,
  backups, installation paths, and update assets keep their compatibility identifiers.

- Sidebar section collapse choices persist in this browser across reloads.
- Home uses shorter copy and a simpler resource list. External message links open in a
  separate tab with opener and referrer isolation.

### Fixed

- Message-label menus choose available space above or below their trigger and
  stay within the history viewport at narrow widths.

## [0.0.8] - 2026-09-16

### Fixed

- Managed installation with no optional arguments now works with macOS Bash 3.2.
- Managed updates request GitHub release metadata with the correct media type,
  fixing HTTP 415 failures.
- Added installer argument regression tests and system-Bash CI coverage.

### Documentation

- Documented the published v0.0.7 installation workaround and updater limitation.
- Recorded real macOS download/lifecycle tests and remaining platform and
  published-upgrade validation. Managed installation remains experimental.

## [0.0.7] - 2026-09-15

### Added

- Optional managed installation with a private pinned Node runtime and
  `ontrack run`, `stop`, `status`, `logs`, and `update [vX.Y.Z]` commands.
  Background startup, authenticated local control, data ownership, staged
  updates, and database checkpoints preserve the existing manual installation
  workflow. The installer is experimental in v0.0.7: clean end-user installation
  and OS validation are deferred to the next release; automated release gates
  remain required.
- Separate macOS, Windows, and Linux guides covering managed quick setup and
  manual Node/source installation.
- Filesystem drag-and-drop attachments in both new and edited messages, with a
  visible composer drop target and the existing pending-file/save workflow.
- Selective project export and validated import previews with all projects
  selected by default. Import can replace the database with selected projects
  or merge independent copies, renaming title conflicts with the import time.
  Existing projects and attachments remain unchanged during merge.
- Archive project grouping below Projects, with independent sidebar collapse.
  Pinned, Projects, and Archive headers remain visible when empty.
  Archive from Edit project; restore from settings or the plain box sidebar restore icon.
  Archiving clears the project pin and retains editable messages and files.
- Persistent archive state in database and backup schema 7. Exact schema-6
  backups join the previously supported schema-3/4/5 restore paths.

### Changed

- Add and Edit use a full-width, eight-line-growing textarea above a compact
  toolbar; Cancel and Save no longer reduce the text width.

### Fixed

- Backup controls stay within the viewport at 200% zoom, including narrow
  WebKit layouts, with wrapped action labels and constrained form columns.
- Windows helper compatibility when launched through Node from PowerShell 7,
  including private-directory permissions and source archive verification.
- Returning to All after filtering restores its remembered reading position.
  Switching to Files, Links, or a label filter opens around the latest matching
  current message and the first matching future message.

## [0.0.6] - 2026-09-07

### Added

- Compact selection-aware Markdown assistance in the shared add/edit composer,
  with actions for emphasis, links, quotes, lists, checklists, code, and GFM
  tables plus familiar textarea-scoped keyboard shortcuts.
- Home navigation from the On Track brand and independently collapsible Pinned
  and Projects sections, with quiet hover/focus chevrons.
- Per-project reading positions retained during the current browser session.
  First visits open near current work and the first future message; returning
  visits restore the reading position, with future messages in normal scrolling.
- An automatic Links history filter after Files, based on rendered Markdown/GFM
  links without requiring a message label.
- Optional free-form participant attribution for messages, using left-aligned
  neutral bubbles, stable accessible sender-name colors, and the same labels,
  filters, attachments, Markdown, timestamps, and message actions as personal
  notes.
- A compact Sender row in the shared add/edit composer for switching between
  **You** and a named participant without participant settings or accounts.

### Changed

- Unified the Timestamp and Markdown composer utilities around the same compact
  46-pixel row, spacing, label, control, focus, and responsive treatment.
- Sidebar message previews display plain text extracted from Markdown.
- The shared add/edit composer grows to eight lines before scrolling internally.
- The sidebar footer shows only “Local only” beside Settings.
- Advanced the live and backup database schema to version 6. Exact schema-5,
  schema-4, and schema-3 bundles migrate during guarded restore staging; older
  notes migrate as messages from You.

## [0.0.5] - 2026-09-04

### Added

- Per-project long-message display preferences, with accessible Show more/Show
  less controls for rendered Markdown that exceeds the collapsed height.
- A silent full-width fade marks the transition into future-dated messages and
  advances automatically as scheduled timestamps arrive.
- Project-level sidebar pinning with a stable Pinned section that is independent
  of message activity.
- One-line current-time message previews and bright-red/current or
  neutral-grey/earlier Attention indicators based on today versus earlier
  labeled messages.

### Changed

- Kept project pin controls quiet at rest on hover-capable layouts, including
  for pinned projects, while preserving keyboard-focus and touch visibility.
- Replaced sidebar accent dots, generic update copy, and trailing chevrons with
  project previews, dedicated pin controls, and accessible Attention status.
- Kept message labels within the visible history area and made attachment cards
  use the available message width across desktop, narrow, and mobile layouts.
- Advanced the live and backup database schema to version 5. Exact schema-4
  development and schema-3 v0.0.4 backups migrate during guarded restore
  staging; schema 2 remains unsupported.

## [0.0.4] - 2026-09-03

### Added

- A flatter desktop-first workspace with a compact auto-growing composer and a
  vertical project-history filter rail.
- Browser-local Light, Neutral, and Dark appearance themes with accessible
  controls and pre-render application to avoid a theme flash.
- Permanent Pin and Attention labels plus project-enabled Todo, Decision, Open
  question, Risk, and Milestone labels, with multi-label message filtering and
  persistence in the current backup format.
- Node.js 22 support from version 22.16.0 on macOS and Linux while retaining
  Node.js 24 support on Windows, macOS, and Linux, with explicit runtime checks
  and release verification.

### Changed

- Unified text-only and attachment note writes behind one bounded multipart and
  service path.
- Centralized project-list and active-project client state commits to remove
  duplicated mutation synchronization.
- Derived strict current-database schema validation from a trusted database
  built with checked-in migrations instead of a handwritten duplicate schema.

### Breaking

- Current-format backup restore no longer accepts v0.0.3/schema-2 bundles. Live
  v0.0.3 databases still migrate at startup.

### Removed

- Removed the unused browser attachment-download API. Managed Open and Show in
  Folder remain available subject to their existing platform and safety checks.

## [0.0.3] - 2026-09-02

### Added

- Attachment messages with optional text, add/retain/remove behavior while
  editing, compact file cards, and a Files-only project-history filter.
- Managed mutable attachment sidecars with stable identity, external-edit
  metadata refresh, recoverable broken-file states, and guarded native Open/Show
  in Folder actions.
- Versioned `.on-track-backup` export and restore containing the metadata database
  plus all readable attachment files, with bounded staging and interrupted-
  restore recovery.

### Changed

- Replaced the unreleased development attachment BLOB schema with a metadata-only
  v0.0.3 baseline; obsolete development databases require a local data reset.
- Replaced reachable raw SQLite transfer with complete validated backup bundles.

### Security

- Managed paths are server-owned and canonically validated; browser native-action
  requests carry scoped IDs only and use same-origin/Fetch Metadata checks,
  rate limiting, fixed shell-free commands, and executable-file blocking.

### Known limitations

- The database, managed attachment files, and backup bundles remain plaintext.
- Native Open/Show in Folder has been manually reported working on one macOS
  host. Windows and Linux desktop dispatch have automated command-shape coverage
  but remain manually unverified.

## [0.0.2] - 2026-09-01

### Added

- Settings workspace with local SQLite database export and import.
- Markdown rendering for chat messages, including GitHub-flavored Markdown.
- Message copy, edit, timestamp adjustment, and delete actions.
- Optional composer timestamp selection for adding backfilled messages.
- Project edit workspace with project deletion.

### Changed

- Reworked the main project view into a more chat-like message layout with
  right-aligned message bubbles, grouped date dividers, and per-message times.
- Replaced message action text buttons with hover-visible icon controls and
  copied-state feedback.
- Moved message editing into the main composer with compact Save, Cancel, and
  timestamp controls.

### Security

- Database import validates the selected file before replacing local app data.
- Database export and import routes are rate-limited to reduce repeated local
  filesystem/database work from same-origin abuse.
- Project deletion and message deletion run through explicit server-side
  persistence APIs instead of client-only state changes.

## [0.0.1] - 2026-08-31

### Added

- Personal project chats with persistent title and accent customization.
- Multiline plain-text notes in deterministic chronological order.
- Local SQLite persistence owned by a loopback-only application server.
- Responsive, keyboard-accessible desktop and mobile browser workflows.
- One-command source quick start with `npm run quickstart`.
- Apache License 2.0 open-source license, contributor guidance, security policy,
  and automated CI/security/release gates.

### Security

- Host and Origin validation, same-origin production UI/API, strict content
  security policy, parameterized persistence, and literal note rendering.
- Application data defaults to the operating-system data directory and database
  files are excluded from Git.

### Known limitations

- Local data is plaintext and the app has no backup/restore workflow. Do not use
  v0.0.1 for confidential, NDA-bound, or irreplaceable data.
- Distribution is source-based and requires Node.js 24; native installers are not
  included.
