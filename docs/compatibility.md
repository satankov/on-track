# threadstr compatibility identifiers

Version 0.0.9 introduced **threadstr** and the **thr** command.
v0.3.0 migrates the v0.2.2 workspace from schema 15 to 20. Message task status uses schema 16. The dashboard adds view and sort preferences in schema 17 and subthread grouping in schema 18. Schema 19 adds neutral project accents. Schema 20 adds local attachment-opening protection. Backups use format 1. The repository and existing
published releases retain their real names and URLs.

## Commands and installation

`thr` and `ontrack` select the same active release, private runtime, recorded data
folder, and port. Both support `run`, `stop`, `status`, `logs`, `update`, `uninstall`, `install`,
`maintenance-recover-import`, help, `--version`, and `--describe-runtime` with
existing argument behavior. The alias remains supported throughout 0.x and until
separately approved removal. Removal requires notice in at least two published
releases and a migration review; there is no scheduled removal version.

v0.0.8 users can run `ontrack update`, or rerun the new
installer using the existing root. The old updater can print its old product
name during this transition. New invocations use threadstr. v0.0.7's updater has
a published HTTP 415 defect; use a corrected installer against the same root.
Custom-root users must continue supplying their existing root where required.

Setup/update must stop safely for an unrelated `thr` executable at its target or
on executable PATH. Resolve the reported conflict explicitly and retry. Do not
create a second installation or move project data to work around it. The
`--no-profile` option does not bypass collision checks. Profiles are not sourced
to discover aliases/functions; inspect your shell and use the printed absolute
managed launcher path when needed.

## Deliberately retained identifiers

| Surface                | Retained compatibility contract                                                                                                                                                                                               |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Data folders           | macOS `~/Library/Application Support/On Track`, Windows `%APPDATA%/On Track`, Linux `$XDG_DATA_HOME/on-track` or `~/.local/share/on-track`                                                                                    |
| Runtime folders        | macOS/Windows `On Track Runtime`; Linux `on-track-runtime`; custom recorded roots remain authoritative                                                                                                                        |
| Environment            | `ON_TRACK_DATA_DIR`, `ON_TRACK_PORT`, `ON_TRACK_INSTALL_ROOT`, `ON_TRACK_MANAGED_LAUNCH`, `ON_TRACK_NATIVE_FILE`, `ON_TRACK_PRIVATE_DIRECTORY`, `ONTRACK_BOOTSTRAP_*`, installer template tokens and archive-helper variables |
| Database and ownership | `on-track.sqlite` and sidecars, `.on-track-owner.sqlite`, `.on-track-install-owner.sqlite`, `.on-track-instance.json`, existing update/restore journals, staging and checkpoint names                                         |
| Managed state          | `install.json`, `active.json`, `shim-runtime.json`, `last-update.json`, authenticated control endpoints and protocol shapes                                                                                                   |
| Backups                | `.on-track-backup`, MIME `application/vnd.on-track.backup+sqlite`, application ID `0x4f545242`, `_on_track_bundle*` tables, format 1/schema 20 and supported legacy schema 3–19 descriptors                                   |
| Browser preferences    | `on-track-theme`, `on-track-show-examples`, `on-track-collapsed-sections`: read once for migration to SQLite, then removed; no ongoing browser writes                                                                         |
| Shell profiles         | Existing On Track marker delimiters, allowing reuse without duplicate PATH blocks                                                                                                                                             |
| Distribution           | `satankov/on-track` URLs, `on-track-vX.Y.Z.zip`, installer/bootstrap/manifest filenames, protocol 1 and managed compatibility floor `0.0.7`                                                                                   |

Backup download display names begin `threadstr-`; the format and extension stay
compatible. The identity transition itself requires no database migration or
data-path relocation. v0.2.0 separately migrates schema 9 to 11 for subthreads and
retained source positions. v0.2.1 adds Alerts and timestamp preferences
in schema 12, project accent finishes in schema 13, and message-owned custom labels
for Copy and Move in schema 14. Schema 15 adds outgoing drafts and their managed files.
Schema 16 moves built-in Todo assignments into the message task status. Schema 17 stores the dashboard sort, direction, card density and project grouping in the workspace preferences. Schema 18 remembers whether to split each project row into subthreads. Subthread grouping starts off after an upgrade. Schema 19 adds a checked neutral variant to plain Slate. Existing plain and gradient IDs keep their meaning. Schema 20 enables file restrictions on upgrade and replacement. Merge preserves the destination setting. Earlier binaries refuse newer database schemas. Keep a pre-upgrade backup to reopen the workspace with an earlier binary. Selecting a project for backup includes all its subthreads.
Do not rename existing files, rewrite backup tables, or edit shipped migrations.
Keeping ownership identities also prevents old and new launchers from opening
the same data folder concurrently.

Historical changelogs, release examples, ADR/plan rationale, logo exploration
provenance, negative compatibility fixtures, and data-protection exclusion
patterns retain the old name deliberately. Current guidance supersedes historical
instructions. See [installation](install/README.md) and
[ADR-0010](adr/0010-threadstr-identity-and-cli-transition.md).
