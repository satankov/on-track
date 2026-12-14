# Security policy

## Supported versions

Security fixes apply to the [latest release](https://github.com/satankov/on-track/releases/latest).
Older releases receive no backports.

## Reporting a vulnerability

Send suspected vulnerabilities to the maintainers through
[GitHub’s private reporting form](https://github.com/satankov/on-track/security/advisories/new).
Keep technical details private until a fix is available.

Include a concise impact description, affected version, reproduction steps, and
suggested mitigation if known. Do not include real personal data, database files,
credentials, or NDA material. A maintainer should acknowledge a complete report
within seven days and coordinate disclosure after a fix is available.

## Current data-safety posture

threadstr binds to the local loopback interface. Normal project work stays
offline. **Check releases** contacts GitHub when requested. Setup and updates
download software. Opening an external link visits its destination.

The SQLite database, journals, drafts, managed attachments, exported backups
and temporary search data are **unencrypted**. Workspace search can write
readable message text, sender names and filenames to temporary storage.
Anyone with access to those files can read them. Keep confidential, NDA-bound
or irreplaceable material out of the workspace.
[Storage model](docs/adr/0002-defer-at-rest-encryption.md) ·
[Search index](docs/adr/0016-disposable-workspace-search.md)

### Files and backups

- Leave **Settings → General → Restrict opening by file type** enabled.
  If you disable it, check the source of each file before choosing **Open
  anyway**. A system application can execute code when it opens a file.
  Known scripts, executables, launchers, installers and macro-enabled Office
  files stay blocked from Open. Showing a file in its folder does not make it safe.
- Keep a backup outside the application data directory before upgrading or
  restoring. Import defaults to **Merge DB**, which creates independent copies
  and keeps local preferences. **Replace whole DB** removes the current projects
  and files after confirmation and re-enables file-opening protection.
- See [backup limits and recovery guidance](docs/USER_GUIDE.md#where-your-data-lives).
  Keep backups private and use the latest security update on a supported Node.js
  line for manual installations.

### Managed runtime

Fresh v0.3.0 installations use Node.js 24.24.0. Managed upgrades select that
runtime for the application but preserve the original launcher's interpreter
for compatibility. An older Node.js version can therefore still run the
dispatcher. Do not delete retained runtime directories by hand.
