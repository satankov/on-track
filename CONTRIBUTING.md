# Contributing to threadstr

Search the [issue tracker](https://github.com/satankov/on-track/issues) before
reporting a bug or proposing a feature. For a bug, include your threadstr
version, operating system, steps to reproduce it, and what you expected to
happen. Use fictional projects and files in reports, screenshots, and tests.
Report suspected vulnerabilities through the [security policy](SECURITY.md).

For changes to storage, packaging, or how data moves between systems, open an
issue to discuss the design and its effect on existing projects. The
[architecture guide](docs/ARCHITECTURE.md) and [decision records](docs/adr/)
describe the existing constraints.

## Development setup

Use Node.js 24 LTS as the preferred maintainer runtime and the locked dependency
tree. On macOS and Linux, Node.js 22 is also supported from version 22.16.0 and
is exercised at its exact floor in CI. Windows development requires Node.js 24.
In PowerShell, use `npm.cmd` and `npx.cmd` if script execution is restricted.

```sh
npm ci
npx playwright install chromium
```

Start the development server with a separate data folder to keep test projects
away from your own workspace. Pick an absolute path on your computer.

**macOS or Linux**

```sh
ON_TRACK_DATA_DIR=/absolute/disposable/path npm run dev
```

**Windows PowerShell**

```powershell
$env:ON_TRACK_DATA_DIR = "C:\absolute\disposable\path"
npm.cmd run dev
```

Open the local URL printed by Vite. Press Ctrl+C in the terminal to stop.

## Change workflow

1. Keep one change focused on one outcome.
2. Write a failing behavioral test before implementation when behavior changes.
3. Implement the smallest passing change, then refactor while tests stay green.
4. Run the [desktop checks](#desktop-verification) before requesting review.
   Record skips and failures. Check the GitHub CI results on the proposed revision.
5. Review the entire diff for data loss, security, regression, and missing tests.
6. Use a [Conventional Commit](https://www.conventionalcommits.org/) title such
   as `feat: add note labels` or `fix: preserve drafts after save failure`.

Keep the entire `output/` directory out of Git. Save feature mockups and their
sample data, prototypes and screenshots under `output/mockups/<feature>/`.
Keep promotional photos and videos under `marketing/`, from originals through
final exports. Never stage or commit these files.

Database changes require a new checked-in migration. Never edit a migration that
has shipped. Tests must use disposable databases and must not inspect a user's
default data directory.

## Desktop verification

Run these commands from the repository root. The exclusion list keeps mixed
tests that resize the viewport outside the local desktop run. CI runs
`npm run verify` with all configured browser projects on Linux and separately
checks native dependencies on macOS, Linux and Windows.

```sh
npm run release:check
npm run build
npm run typecheck
npm run lint
npm run format:check
CI=true npm run test:coverage
npm run test:migrations
npx playwright test --project=desktop-chromium --workers=4 --grep-invert 'search remains usable in read-only examples|creates five compact custom labels|validates inline, aligns rows|keeps labels visible and attachments|attributes participant messages|switches and persists appearance|keeps expanded edit controls reachable|keeps bottom message labels'
npx playwright test --project=desktop-chromium --config=branding/threadstr/task-status/playwright.config.ts
npm run security:check
npm run test:managed-install
npm run test:managed-update
npm run test:managed-uninstall
```

In PowerShell, set `$env:CI = "true"` before `npm.cmd run test:coverage`.
The security check includes development packages. The managed checks use
disposable installations. See [Releasing](docs/RELEASING.md) for archive
verification, published upgrade tests and manual platform coverage.

## Pull requests

Describe the user-visible outcome, tests, migration/data impact, security impact,
and remaining limitations. CI must pass on Linux, macOS, and Windows where the
workflow applies. Maintainers may request an ADR for durable architecture choices.

Do not submit third-party code without explicit maintainer approval and documented
license compatibility. Unless explicitly stated otherwise, an intentionally
submitted contribution is licensed under [Apache License 2.0](LICENSE), as
described in section 5 of that license. Submit only work you have the right to
contribute.
