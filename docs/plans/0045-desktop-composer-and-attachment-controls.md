# Desktop composer, future messages and attachment controls

**Implemented on the v0.3.0 release branch**, 14 December 2026. Baseline `f21e910`. The [design contract](../../DESIGN.md) and [interactive cookbook](../../branding/threadstr/ui/index.html#messages) cover the desktop controls. The [user guide](../USER_GUIDE.md) describes the workflows.

## Acceptance

| Slice                | User action                                                     | Observable result                                                                         |
| -------------------- | --------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| A1 · Dashboard       | Group tasks by project or subthread                             | Project names have no colored bar. The task status and tree still identify their meaning. |
| A2 · Writing         | Click the chevrons at the top right of a new or edited note     | The editor opens to 12 lines where space permits. A second click restores compact sizing. |
| A3 · Markdown        | Choose Inline code, then type                                   | Text appears between two backticks. Code block has its own button.                        |
| A4 · Timestamp       | Choose a date and time, apply it, then clear it                 | The selection looks like the Chats date filter. History filters never change.             |
| A5 · Future messages | Read past the first future timestamp                            | A divider and glow mark the full future range. Each clock remains until the message time. |
| B · Attachments      | Follow the blocked-file note to General and change the checkbox | The local server enforces the selected policy, including after restart.                   |

## Writing and reading

- The top-right control uses 16px vertical chevrons in a 36px target. One textarea preserves selection, caret, pending files, sender and timestamp. Compact mode grows to eight lines. Expanded mode shows 12 where space allows. A short window keeps the toolbar reachable. A successful send or a change of editing context resets expansion. Failed saves keep the draft expanded.
- The ten Markdown tools use distinct icons and syntax hints. **Inline code** inserts paired backticks or wraps selected text, including embedded backticks. **Code block** uses separate lines even for a single line of text. Cmd/Ctrl+E keeps multiline selections in a block. Formatting that would exceed 10,000 characters preserves the text and selection.
- The project accent marks one **Future message** divider, a clock on each future row and a glow from the divider through the visible future group. The glow follows filtering, date breaks and expanded notes. Forced colors and browsers without CSS anchor positioning retain the divider and clocks without the glow. Timeline timers preserve row identity as the boundary advances. Hidden timestamps still show the clock. **Show more** and **Show less** keep their text color change and underline on hover with a transparent background.

### Timestamp behavior

The composer and sidebar share the [calendar](../../src/client/DateFilter.tsx). One edits a local date and time, the other filters an inclusive date range. The composer rejects nonexistent local times. The draft's `timestampOpen` flag records an applied value. Restored drafts open with the popup closed.

| Action                    | New message                                                       | Edit                                                              |
| ------------------------- | ----------------------------------------------------------------- | ----------------------------------------------------------------- |
| Open                      | Start from an applied draft value or the current local time.      | Start from an applied change or the saved message time.           |
| Cancel, Escape or dismiss | Discard tentative edits.                                          | Discard tentative edits.                                          |
| Apply                     | Save the timestamp with the draft and display the date/time pill. | Display the pill. Write the new time only on Save.                |
| Clear ×                   | Use the time of sending.                                          | Restore the original instant, including seconds and milliseconds. |

## Attachment opening

**Settings → General → Restrict opening by file type** defaults on. The [server policy](../../src/server/attachment-open-policy.ts) checks the displayed and managed file names, mode and setting before dispatch. Show in Folder stays independent. The setting does not change uploads, file bytes or paths.

| Attachment                                                                                                  | Checked, default             | Unchecked            | Settings hint                       |
| ----------------------------------------------------------------------------------------------------------- | ---------------------------- | -------------------- | ----------------------------------- |
| Already allowed, such as PDF or PNG                                                                         | Open                         | Open                 | None                                |
| Other ordinary file, such as JSON or LOG                                                                    | Blocked                      | Ask before each Open | Only while blocked by this checkbox |
| Recognized executable, installer, script, shortcut, launcher, macro-enabled Office file or POSIX executable | Show in Folder only          | Show in Folder only  | None                                |
| Ambiguous name or inconsistent extensions                                                                   | Blocked                      | Blocked              | None                                |
| Missing, unreadable, unsafe or unsupported                                                                  | Explain the actual condition | Same                 | None                                |

The warning names the file and starts with Cancel focused. Cancel and Escape never dispatch. **Open anyway** uses the confirmed action for the displayed revision. The server rechecks the file and policy, including changes from another tab. A revision verifies freshness and can be reused while valid. The UI prompts on each exception. Unknown OS associations can run code even for files recovered from backups. [ADR-0006](../adr/0006-managed-mutable-attachments-and-native-file-actions.md) records the trust boundary.

[Migration 0020](../../drizzle/0020_attachment_opening.sql) adds a checked boolean to `workspace_preferences`. Only the dedicated guarded setting can relax it. Full format-1 exports and replacement always enable protection, including replacement from a modified backup. Selected exports omit the preference row and merge retains local policy. Downgrade requires a pre-upgrade backup. See [ADR-0013](../adr/0013-durable-preferences-and-project-labels.md#local-attachment-protection-in-schema-20). No production dependency changed.

## Verification

- `npm run test:coverage` — 1,445 passed, 9 skipped across 102 files. Coverage reached 91.59% of lines, 90.14% of statements, 85.23% of branches and 91.44% of functions.
- `npm run test:migrations` — 40 passed. Migration 0020 enables restrictions for existing workspaces. Full replacement re-enables them and merge keeps the current choice.
- `npm run build`, `npm run typecheck`, `npm run lint`, `npm run format:check`, `npm run release:check`, `git diff --check` and `node --check branding/threadstr/ui/cookbook.js` passed. Vite reported a main chunk of about 731 kB against the 500 kB warning threshold.
- `npm run security:check` passed its high-severity threshold. [Dependency update PR #101](https://github.com/satankov/on-track/pull/101) tracks the low-severity minimatch advisory GHSA-3924-r96c-gp9w.
- The desktop runs below passed 87 app and offline cookbook tests, 7 task-status tests and 13 local design checks. Eight mixed-width tests are excluded to keep the runs desktop-only. The last Playwright configuration lives in the ignored local mockup directory. The committed `e2e/cookbook.spec.ts` runs with the app suite.
- Checks covered all themes at 1440 × 900 and 1024 × 768, keyboard control, short windows, forced colors, reduced motion and a glow spanning four future messages across three dates. A New York time-zone check rejected an invalid date and a nonexistent local hour.

```sh
npx playwright test --project=desktop-chromium --workers=4 --grep-invert 'search remains usable in read-only examples|creates five compact custom labels|validates inline, aligns rows|keeps labels visible and attachments|attributes participant messages|switches and persists appearance|keeps expanded edit controls reachable|keeps bottom message labels'
npx playwright test --project=desktop-chromium --config=branding/threadstr/task-status/playwright.config.ts
npx playwright test --project=desktop-chromium --config=output/mockups/composer-and-future/playwright.config.cjs
TZ=America/New_York node --experimental-strip-types --input-type=module -e 'import { timestampMillis as ms } from "./src/client/message-timestamp.ts"; import { strict as assert } from "node:assert"; assert.equal(ms("2026-03-08T02:30"), undefined); assert.equal(ms("2026-02-29T09:00"), undefined); assert.equal(ms("2026-03-08T03:30"), Date.parse("2026-03-08T07:30:00Z"))'
```

## Remaining validation

The desktop suite simulates native file dispatch. [Issue #32](https://github.com/satankov/on-track/issues/32) tracks Windows and Linux native checks. [Issue #63](https://github.com/satankov/on-track/issues/63) tracks assistive-technology validation for the history and composer.
