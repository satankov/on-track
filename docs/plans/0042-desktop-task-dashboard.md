# Desktop task dashboard

Completed 12 December 2026 on the local `release/v0.3.0` baseline at `6b879a1`. Chats is the initial workspace. The Dashboard destination opens `#dashboard`. The walkthrough below uses two personal projects and one subthread.

[Plan 0043](0043-rounded-workspace.md) supersedes the original switch, rail and toolbar colors below, including acceptance criteria 1, 2 and 4. Use the [current Dashboard design](../../DESIGN.md#desktop-task-dashboard) for selection and hover states.

## Workspace layout

Anchor the wordmark, conversation rail and switch in the same place. Chats and Dashboard each retain their last selection, expanded branches and scroll position across switches. The footer’s rounded capsule contains **Dash, Chats and Settings** from left to right. At desktop rail widths of 260–300px, the capsule is 60% of its previous width, approximately 142–166px. The capsule is anchored 15px from the right rail edge. Three equal cells move the outer icons inward toward Chats. Each target is 38px tall with a 20px glyph. The neutral active zone fills the cell width. Its fully rounded ends sit 3px inside the borderless track. Dash has a rounded board with three unequal columns. Chats uses two rounded speech bubbles. Each icon has an accessible name and a tooltip.

The neutral thumb slides between destinations in 150ms. Choosing Dash extends the rail’s own surface from left to right through the content pane. Returning to Chats retracts it toward the rail. Both layers can reverse mid-animation. Reduced motion switches instantly. Left and Right move focus between destinations. Enter or Space activates one. Settings Back returns to the workspace that opened it.

Place the **Dashboard** heading above a left-aligned row containing **Sort**, **View** and, when scoped, **Clear selection**. These controls use the history-filter family’s 42px row height, type and icon geometry. The rail is the board’s scope control. Dashboard conversation titles use the ordinary text color on a neutral selected row. Chats retains its project-colored selection mark and pin accents. Theme blue identifies the clear action, an alternate sort and a customized view. Use the theme’s `--focus` blue for foregrounds and a tint of it for selected surfaces. The current workspace has a moving thumb. Changed toolbar settings also have the history filter’s leading selection bar. Focus has its own outline. [Design contract](../../DESIGN.md) · [Desktop cookbook](../../branding/threadstr/ui/index.html#task-dashboard)

**To do** and **In progress** split the available board width. **Done** starts folded with its name, glyph, full count and disclosure. Folded Done remains a drop target. Opening it gives all three columns equal width. Each list scrolls independently in the standard layout. At increased desktop zoom the conversation list is available through **Projects**, and columns stack when the reading width is tight.

## Selecting conversations

| Action                               | Result                                                                                                                                                                                                               |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Open Dashboard for the first time    | See tasks across all active personal projects, their Main conversations and subthreads. Later visits restore the last Dashboard scope independently of Chats.                                                        |
| Click a project title                | Select the project and expand its children in one click. Dash includes Main and all eligible children. In Chats, the same title opens Main. Clicking the selected project title again folds or unfolds its children. |
| Click a subthread title              | Limit Dash to that exact conversation. The blue Clear selection action appears beside View.                                                                                                                          |
| Click **Clear selection** after View | Return to all threads and focus View. Keep the tree expansion, the last-read conversation and its draft.                                                                                                             |

Archived roots and their descendants and individually archived subthreads are outside the board’s scope. Restoring a conversation makes its tasks eligible when its parent is active. Editable personal copies of examples participate. If the selected scope becomes unavailable, return to all projects and announce the change.

Each project and subthread controls new assignments independently. Existing tasks remain editable after new assignments are disabled. The dashboard reads the status from the saved message. The flat label structure, five custom slots and Markdown checklists keep their current roles. In Chats, Tasks selects all three statuses. ⌘/Ctrl-click combines individual states and ordinary filters. [Task model](../adr/0015-message-task-status.md) · [Subthread ownership](../adr/0014-flat-project-subthreads.md)

## Sort and View

At rest, Sort is a single history-filter button. Hover, click or keyboard focus reveals a horizontal strip in the same style as Tasks. The options read **Default**, **Attention**, **Date**. Hovering or moving keyboard focus previews the choices. Clicking a choice or pressing Enter or Space applies it. Left and Right cycle through the options. Home and End go to the ends. Escape folds the strip and returns keyboard focus to Sort. At narrow reading widths the strip opens directly beneath the button. View stays reachable after Sort.

| Choice        | Order within each status column                                                                                                                                                                                                                                                                                                                                                                                       |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Default**   | Follow the full Chats tree. Pinned projects come first, newest pin first, then unpinned projects by latest conversation activity. Place each project’s Main first, followed by its own subthreads using the same pin and activity order. A folded branch still contributes all its eligible tasks. Within each conversation use the original message chronology, oldest first. Selecting Default restores this order. |
| **Attention** | Messages with the existing Attention label come first. Click Attention again for unmarked messages first. Both groups follow Default order internally. Every matching task remains visible.                                                                                                                                                                                                                           |
| **Date**      | Newest original message first. Click Date again for oldest first. Resolve ties in chat order, then by message ID.                                                                                                                                                                                                                                                                                                     |

Conversation IDs break equal pin or activity times. Message IDs break equal timestamps in the same conversation. A message-level Pin and a conversation pin have separate meanings. The walkthrough pins Riverside Move. Hover over or focus a project or subthread in the Chats sidebar and choose its **Pin** shortcut to change its order in both workspaces. [Sidebar ordering](../../src/client/App.tsx) · [Board ordering](../../src/client/dashboard-order.ts)

The Sort button is blue whenever Attention or Date is selected, including when folded. The active segment shows the direction. **View** offers two top-level choices.

- **Compact view** reduces padding and uses a one-line excerpt. The Attention mark, status selector and grip remain available.
- **Split rows by project** gives each matching project one row across all three columns. Projects follow sidebar order and tasks within each cell follow the chosen sort. One scrolling surface shares its column headings. A folded Done cell shows the project’s share of the total. Each child card identifies only its subthread. Main cards need no additional source text.
- **Split by subthread** appears under project grouping. Within each project, Main comes first, then matching subthreads in rail order. The headings identify each card’s source. Turning off project grouping remembers the nested choice for next time.

View turns blue while either choice is enabled. Clearing both restores its ordinary appearance. The database remembers sort and view preferences. Existing workspaces start with Default order and both View options off.

## Cards, history and actions

Each card shows up to two lines of the original message as a 0.84rem Markdown preview. Emphasis, code and lists retain their formatting. Links, media and checklists display as read-only content. A file-only message shows its first filename and the number of additional files. Its footer shows the approved status capsule, the Attention dot when applied, and, on the flat board, **Project / Main** or **Project / Subthread**. Group headings replace repeated path text. The source action always names the full path. Reuse the empty circle, half-filled circle and checked filled circle. Source project accents stay on task status controls.

Click the excerpt or source path, or press Enter, to open the exact message in its conversation. Reveal it through an existing history filter or search, scroll to it, focus it and briefly highlight it. Returning via Dash or browser Back restores the board’s scope and the source card’s focus while visible.

Drag a card’s grip to another status or use its always-available status selector. Both update the original message. In grouped views, drop on a status in the task’s own project or subthread row or on a global status heading. The task keeps its project and subthread. The selector supports direct transitions, clearing, arrow keys, Enter, Space and Escape. Announce each change and move focus to the visible card, folded Done heading, adjacent task or surviving column heading.

Opening Done shows the first 20 matching tasks in the chosen order. **Show more** adds up to 20 and focuses the first newly revealed message. All project and subthread rows share this one page limit. Changing scope resets the page. Switching workspaces keeps the Done disclosure, page and board scroll position. The desktop verification fixture creates enough completions to exercise three pages. [Status control](../../src/client/TaskStatusControl.tsx) · [Dashboard journeys](../../e2e/task-dashboard.spec.ts)

## Competitor comparison

- **Linear** groups boards by status and allows drops into hidden columns. threadstr keeps the Done name, count and drop target visible while the completion history is folded. [Linear board layout](https://linear.app/docs/board-layout#hide-columns)
- **GitHub Projects** supports narrowing the board from a side panel and editing the underlying field by moving a sorted card. In threadstr the existing conversation rail supplies the scope, and a move updates the status of its original message. [GitHub Projects board layout](https://docs.github.com/en/issues/planning-and-tracking-with-projects/customizing-views-in-your-project/customizing-the-board-layout)

## Walkthrough

| Date   | Conversation              | Original message                                            | Starting state    |
| ------ | ------------------------- | ----------------------------------------------------------- | ----------------- |
| Dec 8  | Riverside Move / Main     | Pay the van deposit.                                        | To do             |
| Dec 9  | Website redesign / Main   | Proof the contact page on desktop.                          | To do             |
| Dec 10 | Riverside Move / Move day | Confirm the freight lift booking with the building manager. | In progress       |
| Dec 11 | Riverside Move / Move day | Print two copies of the key handover sheet.                 | To do · Attention |
| Dec 7  | Website redesign / Main   | Send the approved logo to the designer.                     | Done              |

1. From Chats, open Dashboard for the first time using the leftmost Dashboard icon. The totals read **3 / 1 / 1**. To do shows the deposit, handover sheet and contact page, in that order. Riverside is pinned, and its Main precedes Move day.
2. Hover Sort and choose **Attention**. The sheet moves first and all three tasks remain in To do. Choose **Date** to see sheet, contact page, deposit. A second click reverses that order. Choose **Default** to restore the rail order.
3. Click **Riverside Move** in the rail. Its child appears and the totals read **2 / 1 / 0**. Select **Move day** for **1 / 1 / 0**. Click **Clear selection** beside View to see all threads.
4. Open View and enable **Compact view** and **Split rows by project**. Drag the handover sheet into Riverside’s folded Done cell. Global totals become **2 / 1 / 2**. Open the lift booking, mark it Done in Chats, and return to Dash. The board reads **2 / 0 / 3**, with two completions in Riverside and one in Website redesign. Turn on **Split by subthread** and expand **Done** to see the key sheet under **Riverside Move → Move day**. Switch to a different conversation in Chats and back. The board keeps its groups and scroll position.

The dashboard read joins each saved task to an active owner and root and projects a 512-character excerpt, Attention membership and attachment summary. Both status paths use the existing expected-status write. The board revalidates on entry, window focus, cross-tab invalidation and ambiguous writes. Opening a task resolves its current owner by message ID. [Repository](../../src/server/db/repository.ts) · [API](../../src/server/app.ts)

## First-slice acceptance criteria

1. The switch is 40% narrower at both desktop rail widths. The right edge stays anchored, both outer glyphs move toward Chats and the selected surface is wider than it is tall. Dash, Chats and Settings have icon-only labels with accessible names and tooltips. Switching preserves rail geometry, expansion and reading position, including during rapid reversal and reduced motion.
2. Project and subthread selection reproduce the walkthrough counts. The dashboard toolbar contains Sort, View and, only while scoped, a blue Clear selection action. Clearing returns to all threads and focuses View. The Chats rail keeps its active project accent and separate selection. Done and each status count reflect all eligible tasks in scope. Multiple labels and continuation links still contribute one card per message.
3. Fresh and restored Default order follows changed root and child pins, activity times and message chronology through collapsed branches. Grouped project rows use the same root order. Attention and Date reverse when selected again. Equal values resolve deterministically. Pointer and keyboard can select, leave and reopen the strip.
4. Sort is blue exactly when its order differs from Default. View is blue exactly when compact cards or project rows are enabled. These states are also exposed in accessible text and selected controls. View exposes Split by subthread inside project grouping. A nested row and its cards display the source titles once. Cards expose their full source through keyboard and assistive technology.
5. With 53 matching Done messages the folded heading says 53 and displays zero cards. Opening and paging show 20, 40 and 53 unique messages across the whole board in each grouping mode. A drop into folded Done updates the count and keeps it folded.
6. A pointer or keyboard can move or clear an existing task, including in a conversation with assignments disabled. Changes reach its source, the board and a second open tab. Clearing preserves ordinary labels and message content. Sources open at the exact saved message, including file-only or identically worded messages. Focus returns to a surviving control.
7. Verify 1440 × 900, 1024 × 768, actual 200% desktop zoom, Light, Neutral, Dark, forced colors and reduced motion. Keep focus, source links, status choices, empty-scope recovery and both toolbar controls reachable.

## Completion evidence

- Twelve dashboard journeys passed within the full 86-test desktop Chromium suite. They cover independent rail and history scroll positions, Done paging, nested rows, cross-window status changes, moved sources and keyboard access at 200% zoom. Repeat with `npm run build` and `npx playwright test --project=desktop-chromium`. [Desktop journeys](../../e2e/task-dashboard.spec.ts)
- `npm run test:coverage` passed 1,383 tests with nine skipped and 92.06% line coverage. All 38 migration tests passed with `npm run test:migrations`, including upgrade and recovery for nested grouping. [Migration tests](../../src/server/db/database.test.ts) · [Dashboard data tests](../../src/server/task-dashboard.test.ts)
- The production dependency audit passed the repository's high-severity gate. The existing low-severity minimatch advisory is tracked by [Dependabot alert 38](https://github.com/satankov/on-track/security/dependabot/38) and [dependency update PR 101](https://github.com/satankov/on-track/pull/101).
