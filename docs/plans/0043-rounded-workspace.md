# Rounded desktop workspace

Completed on 14 December 2026 on `release/v0.3.0`, based on `82aafd9`. The [design contract](../../DESIGN.md) and [interactive cookbook](../../branding/threadstr/ui/index.html) define the current controls, colors and states.

## Scope and acceptance

1. Give text commands pill ends and square icon buttons circular surfaces. Keep checks square. Use common neutral hover, accessible blue selection, focus and primary action colors across the three themes. Preserve the wordmark, text scale and spacing.
2. Draw connected tree lines for expanded children in both rails without selection checkmarks. In Chats highlight only the open conversation. In Dashboard select one row and lightly tint the included active children of Main. Show the count even when folded. Retain separate workspace state, including archived and clipped branches.
3. Keep the Dashboard Sort and View triggers neutral regardless of saved preferences. Highlight Clear selection in blue. Retain the current choices in the menus and their keyboard behavior.
4. Pin Back and Save changes above the scrolling Edit fields, including for subthreads. Align all enabled checkboxes at the right edge, allow custom label actions and preserve keyboard and drag reordering.
5. Keep six original plain choices and six colorful gradients. Use OKLCH hue interpolation for the gradients, preserve continuous conversation alignment and provide a fallback. Add Graphite, Mist and Linen. Keep Coral as the default and sender hashing stable.

## Implementation and data

- The [existing twelve accents](0037-plain-and-gradient-project-accents.md) use every combination of six families and two finishes. [Migration 19](../../drizzle/0019_neutral_project_accents.sql) adds a checked neutral variant to plain Slate. The default `none` preserves all previous IDs without rebuilding the table. The API exposes one accent ID. [Root inheritance](../adr/0014-flat-project-subthreads.md) and sender colors are unchanged.
- [Format-1 backup validation](../../src/server/database-transfer/sqlite-backup-bundle.ts) checks supported schemas 3–18 before migration in staging. Current backups preserve neutral choices on merge and replacement. Keep a pre-upgrade backup for downgrades.
- The cookbook uses the [application stylesheet](../../src/client/styles.css). The [desktop journeys](../../e2e/task-dashboard.spec.ts) distinguish the current row from included children. The [Edit tests](../../e2e/preferences-labels-filters.spec.ts) cover right-aligned checkboxes and reordering inside the scrolling fields.

## Verification

Desktop verification passed on 14 December 2026 with disposable data.

The existing [dependency update PR 101](https://github.com/satankov/on-track/pull/101) tracks the `minimatch` advisory.

| Check                                                                                                                             | Outcome                                                                                        |
| --------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `npm run build`                                                                                                                   | Passed with the existing bootstrap script and chunk size warnings                              |
| `npm run typecheck`, `npm run lint`, `npm run format:check`, `git diff --check`, `node --check branding/threadstr/ui/cookbook.js` | Passed. ESLint skips the generated `output/` directory, which contains no tracked files.       |
| `npm run test:coverage`                                                                                                           | 1,390 passed and 9 skipped across 99 files. Statement coverage was 90.61%.                     |
| `npm run test:migrations`                                                                                                         | 39 passed, including upgrade and rollback checks                                               |
| `npx playwright test --project=desktop-chromium --reporter=line --workers=4`                                                      | 86 passed                                                                                      |
| `npx playwright test --project=desktop-chromium --config=branding/threadstr/task-status/playwright.config.ts --reporter=line`     | 7 passed                                                                                       |
| `npm run security:check`                                                                                                          | Passed the high severity threshold. One existing low severity advisory remains in `minimatch`. |

Five additional local checks exercised the offline cookbook at 1440 × 900 and 1024 × 768 and sampled 301 points on each message surface in Light, Neutral and Dark. For body text, links, metadata and labels, the lowest measured contrast across 54,180 combinations was 4.58∶1. Release operations were outside this review.
