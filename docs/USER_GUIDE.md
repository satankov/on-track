# Using threadstr

[← Back to the overview](../README.md)

Detailed workspace behavior, keyboard shortcuts, data locations, and backup
limits live here. For managed installation and CLI commands, use the
[installation guide](install/README.md), with instructions for
[macOS](install/macos.md), [Linux](install/linux.md), and
[Windows](install/windows.md).

This guide describes the v0.3.0 workspace.
The primary command is `thr`. The `ontrack` alias still works.
Before upgrading, [export a backup](#where-your-data-lives) and finish any open edits.

[Dashboard](#task-dashboard) · [Subthreads](#project-subthreads) ·
[Search and dates](#search-all-projects-and-filter-by-date) ·
[Files and backups](#where-your-data-lives) · [Privacy](#local-use-and-privacy)

## Try the Amsterdam example

Open **🇳🇱 Trip to Amsterdam** under **Examples** to explore a fictional notebook
with plans, checklists, attributed notes, links, and files. The original is
read-only. Choose **Create editable copy** to make your own version; changes to
your copy do not affect the example. Hide Examples in **Settings → General**.

## Manual setup

1. Install [Node.js](https://nodejs.org/en/download): **24** on Windows;
   **24** or **22.16+ on the Node 22 line** on macOS/Linux. npm is included.
2. Download **Source code (zip)** from [Releases](https://github.com/satankov/on-track/releases)
   and extract it, or clone this repository with Git.
3. Open a terminal in the extracted folder and run:

   ```sh
   npm run quickstart
   ```

Open [threadstr](http://127.0.0.1:4173). Keep the terminal open; **Ctrl+C** stops
it. For later starts, run `npm start` from the same folder. To update, stop the
old server and follow the [manual-update instructions](install/README.md#manual-updates),
keeping any custom data path unchanged. On PowerShell, use `npm.cmd` in place of
`npm` if script execution is blocked.

## Workspace features

- Create and switch between personal project chats; click threadstr to return Home.
- Resume each project at its remembered reading position during the current
  browser session. First visits open near current work and the first future
  message; future messages remain accessible through normal scrolling.
- Hover or focus a project or subthread to reveal **Alert**, **Pin/Unpin**,
  **Archive/Restore**, and **Delete**.
  Turn on Alert to keep a red dot on that row until you clear it. Clearing
  Alert reveals any Attention due to that conversation’s message labels.
- Pin important projects above the activity-sorted project list, and independently
  collapse Pinned, Projects, Archive, and Examples. Their state is saved in the database.
- Choose **Edit** to change a project's name, accent, labels, and message display.
  Choose a solid color, a gradient or one of the three neutrals (Graphite, Mist and Linen).
  Label checkboxes on the right enable or
  disable labels. Add up to **5 custom labels** per project, each
  with a name of **1–8 characters** and an optional symbol or emoji. Type directly
  in the empty last row; a new empty row appears as you enter data, until all five
  custom slots are used. Name/symbol errors appear while typing. Use the × to
  the right of a custom label's checkbox, or clear both fields, to remove it on
  Save, including its tags on messages;
  the messages remain. Cleared rows collapse into one empty row.
  Drag the two-line handle to move the whole row and reorder optional labels.
  You can also select a handle and then its destination, or use arrow keys while
  the handle is focused. Built-in names and symbols remain fixed;
  turning a label off preserves existing message assignments. **Back** and **Save changes** stay at the top while the fields scroll. Choose **Save changes** to apply these settings.
- Add multiline Markdown notes with a compact, selection-aware formatting strip
  for bold, italic, links, quotes, lists, checklists, code, and GFM tables. The
  editor grows to eight lines. Click **Expand composer** in the top-right
  corner to write in a 12-line field. Click again to collapse it. Short windows
  leave room for the toolbar.
- Attribute a message to a participant from the compact Sender row. Participant
  messages use neutral bubbles on the left with a stable colored sender name and
  retain the same labels, filters, files, and message actions as your own notes.
- To track a message, open **Label** and choose **To do**, **In progress**, or **Done**. The three choices share their own row above the ordinary label checkboxes. The selected icon sits first beside the message’s labels in the project accent. Its circle is empty for To do, half filled for In progress, and filled with a check for Done. Point to the icon or focus it to change the status. Choose **×** to clear it. Existing Todo assignments become **To do**.
- In **Edit**, the **Task status** checkbox sits above **Project labels**. Turn it off and save to hide the Tasks filter and stop new task assignments. Existing tasks stay editable. Any other filters you selected stay active. Each new subthread starts with the root project’s task setting and can change it independently.
- Use Pin, Attention, Decision, Question, Risk, Milestone and custom labels to
  describe a message independently of task status. The **Alert** history filter
  finds messages marked Attention. The sidebar Alert shortcut marks a whole
  conversation independently.
- Expand and collapse long Markdown notes, with a persisted per-project default
  configured from Edit project.
- Hover anywhere across a message row, including the empty space beside its
  bubble, to reveal **Label** and **More**. Use **Label** to change its labels.
  Open **More** to continue in a subthread, select messages, copy, edit or delete a message.
  Conversation search also offers **Open message in history** there.
  If another window changes the message text, time, sender or attached file
  list while you edit, Save leaves your changes in the composer. Copy the text
  you want to keep, choose **Cancel**, and reopen the latest message.
- Message times appear in the bottom-right corner of each bubble. Uncheck
  **Settings → General → Always show message time** to show a time when you
  hover over its row, focus the message with the keyboard, or tap it.
- Use **Choose timestamp** beside the paperclip, select a local date and time,
  then choose **Apply**. The × restores the original time when editing or uses
  the send time for a new message. The sidebar date filter stays independent.
- **Future message** marks the first future entry in the project accent.
  A soft glow extends from the divider through the last future message.
  A clock appears beside each future time and disappears when that time arrives.
- Scan compact project and subthread titles with today's or earlier Attention
  status in the sidebar. Rows do not display message previews.
- Attach local files to notes, filter messages with files, open eligible files
  through the operating system's default association, and show them in their
  managed folder. By default **Open** supports common document, text, raster
  image, audio, and video formats.
- For more file types such as JSON or LOG, turn off **Settings → General →
  Restrict opening by file type**. Check the filename and source before choosing
  **Open anyway** each time. Files can run code, including files from backups.
  Known executables, installers, scripts, launchers and macro-enabled Office
  files still require **Show in Folder**. Recheck the setting to restore protection.
  Replacing the database always turns protection on. Merging keeps your local choice.
- Add up to 10 files per message, each up to 100 MiB. The conversation can
  preview eligible static JPEG and PNG pictures up to 12 MiB and 24 megapixels.
  Select a preview to enlarge it. Press Escape to return to the conversation.
- Filter messages containing Markdown/GFM links with the automatic Links filter
  after Files. Click **Tasks** below **All** to show every message with a task status. Hover over it or focus it to reveal the three choices to its right. Click a status to show it alone. Hold **⌘** on macOS or **Ctrl** on Windows/Linux to toggle additional choices. Selecting **To do** and **In progress** shows either status. Adding **Pin** keeps only pinned matches. Keyboard users can focus Tasks, move with the arrow keys and use the same modifier with Enter or Space. **All** clears the selection.
- Export selected projects or all projects to one `.on-track-backup` bundle.
- Preview backup projects, then import selected projects by merging independent
  copies or replacing the whole database.
- Keep project data after closing and restarting the application. Reading
  positions and filter/search selections remain session-only. Theme, Examples
  visibility, and sidebar collapse state survive browser-data clearing and restart.
  Existing browser preferences move into the database once when upgrading.
- Use a desktop browser with a pointer or keyboard.
- Run without accounts, telemetry, or an internet connection after installation.

Native Open/Show in Folder has been manually reported working on one macOS host.
Windows and Linux native-action smoke verification, encryption and native
installers are roadmap work. Open delegates to an
installed default application; threadstr does not provide embedded PowerPoint or
document editing.

## Task dashboard

Open **Dashboard**, the leftmost icon in the sidebar footer. Your first visit shows tasks from all active projects, including Main and subthreads. Select a project title to expand it and see its family's tasks. The lighter branches show included subthreads, and the heading keeps their count when folded. Select a child for that conversation alone. Use the blue **Clear selection**, beside **View**, to see all threads again.

You can switch between Chats and Dashboard without losing your place. Chats remembers the conversation, draft, filters and reading position. Dashboard remembers its selected thread, expanded branches, Done pages and scroll position during the session. Choosing a different chat leaves your Dashboard selection in place.

**To do** and **In progress** show the active work. **Done** starts folded with its full count. Open it for the first 20 completions, then use **Show more** to read further. Select a card's message or source path to open that exact message. Browser Back returns to the board.

Drag a card by its grip or use its status selector to update the source message. The selector also clears the status. Existing tasks stay editable when their conversation stops accepting new assignments. Archived conversations leave the board until restored.

Hover or focus **Sort** to choose **Default**, **Attention** or **Date**. Default follows the pinned and activity order of the sidebar, with Main first and messages in chronological order. Attention puts marked tasks first. Date puts newer messages first. Select Attention or Date again to reverse it.

Cards show a short formatted Markdown preview. **View → Compact view** fits it to one line. **Split rows by project** groups cards under their project and shows the child name on cards from a subthread. Turn on **Split by subthread** to give Main and each matching subthread their own row. The row headings then supply the full source path. Sort and View choices also survive reopening the app.

## Project subthreads

Each project is its **Main** conversation. Create a named subthread for a side
topic, or choose **Continue in subthread** on a message to keep a link to that
point. Both start empty: existing messages and files stay in their original
conversation. Continuing from a subthread creates a sibling in the same project,
not another nesting level.

Select a project to reveal its subthreads in the sidebar. The first five are
shown initially; **Show all** reveals the rest. Children share the project's
accent. Labels and message-display settings are copied at creation and then
edited independently; pin and archive state also belong to each conversation.
Each conversation automatically saves one outgoing draft on this computer.
Wait for **Draft saved** before closing the page, especially after attaching files.
Reopening restores the text, files in order, sender and any applied timestamp.
You can edit a sent message and return to your outgoing draft with Save or Cancel.
If someone changes the text, sender, time or file list in another window,
your edit stays open. Copy the changes you want to keep, cancel the edit and
reopen the latest version before saving.
A successful send clears the submitted draft. Backups include the drafts and
attached files in the selected conversations. Message edits and reading positions
belong to the current session.

Follow a continuation's source link to return to its branch point. If the source
message is deleted, its continuation marker stays at that date without retaining
the deleted text. Deleting a source conversation makes its backlink unavailable
but preserves sibling subthreads. Deleting a root project removes Main, all its
subthreads, and their managed attachments; export a backup first when needed.

## Work with selected messages

Open **More → Select messages** on a message, then check the other messages you
want. Use **Select all** to select visible results in the current conversation.
You can work with up to 1,000 messages at a time.

- **Copy** or **Move** sends the selection to another conversation with its
  labels and files. Choose the destination before confirming.
- **Export** opens a preview of the selected messages in chronological order.
  Choose **Markdown** or **Plain text**, choose whether to include message
  labels, then use **Copy text** or download the file. Excerpts show attachment
  counts. To preserve the files themselves, export a project backup.
- **Delete** asks you to confirm the number of messages and the conversation.

## Search all projects and filter by date

In **Chats**, type in **Search all projects** above the list. Titles match as
you type. For messages, enter at least one word or fragment with three or more
characters. The other words can be shorter. All terms must match the same
message. Search includes pinned projects, subthreads and Archive. It skips
unsaved drafts, built-in examples and the contents of attachments.

The first message search after starting the local server prepares a temporary
index. You can keep working while it builds. **Show more** reveals the next
20 results. Select a result to open the original message with nearby context.
Use **Load earlier messages** and **Load later messages** to extend that view.
In a partial conversation, the in-thread search and filter counts cover the
messages loaded so far.

Choose the calendar beside the field, select **From** and **To**, then **Apply**.
Choose the same day twice for a single date. You can use the arrow keys to move
by day or week, Page Up or Page Down to change months, and Enter to select.
Both dates count in your local time. Only chats with a message in the
range appear in the list. A matching subthread stays visible even if Main has
no matches. The open conversation keeps its draft and shows only messages
from those days. A new note outside those dates is still saved.

Select the date label to edit the range, or its × to clear the dates. The ×
inside the search field clears only the words. Dashboard keeps its own
selection. Opening a task source from Dashboard clears the dates so the source
can be shown.

## Navigate long histories and send notes

Use the magnifier beside Edit to search the open conversation. Enable **Project**
to include Main and every subthread, including archives. Project results identify
their conversation and open the matching message there. Type words or fragments;
every term must occur in the same message, in any order. Search includes readable
Markdown text, participant names, and attachment filenames, including missing
files. It excludes attachment contents, hidden link destinations, and unsaved
drafts. Capitalization is ignored; accents remain significant. For example,
`hotel budg` finds `Hotel budget`, and `cat` also finds `vacation`. Quotes and
punctuation are literal, with no special operators or typo correction.

Search combines with Files, Links, or selected label filters and retains
chronological order within each conversation, including future messages. Full text is searched even when
a long message is collapsed; use Show more to read it. Matching text is highlighted,
and the number inside the search field counts messages in the current filter.
Choose **Open message in history** from a result's More menu, or open a project-wide
result directly. The matching row takes on the message-selection color and fades
back within a second. The cross inside the input clears the query and restores your position; the magnifier
or Escape closes search. Each conversation's last query is remembered during this app
session, including after opening a result in history or switching conversations.
Clearing the input forgets it; reloading the app resets all queries. Search stays
local and does not create a persistent search history.

The arrow controls at the history edge jump to the beginning or end of the
current filtered history. Each appears only when there is more content in that
direction. The end includes future-dated messages. Existing reading positions
are retained when switching projects or returning to All.

Click **Add** or press Cmd/Ctrl+Enter to send. Enter still adds a newline. The composer
gives one brief glow in the project color when a valid send or edit save starts.
New notes appear with a small entrance animation after saving. Errors keep the draft. System
reduced-motion settings replace this with a brief static border and no movement.

## Markdown assistance

Press Enter once for a visible line break in your message. A blank line starts a
new paragraph. In a saved checklist such as `- [ ] Book tickets`, click the box
to mark it done or click it again to reopen it. Keyboard users can Tab to the
box and press Space. Editable copies of Examples also support this action.

Use the `M↓` control beside Attach and Timestamp to reveal the compact Markdown
strip. Select text to format it or click **Inline code** to type between a pair
of backticks. **Code block** puts fences on separate lines, even for one line.
Cmd/Ctrl+E uses a block for multiline selections. Quote inserts a
Markdown blockquote (`> text`), and Table inserts a two-column GFM table
skeleton. The same strip is available while adding or editing a message.

The common shortcuts work whenever the message textarea is focused, even while
the strip is closed:

| Action                        | Shortcut           |
| ----------------------------- | ------------------ |
| Bold / Italic / Link / Code   | Cmd/Ctrl+B/I/K/E   |
| Numbered list / Bulleted list | Cmd/Ctrl+Shift+7/8 |
| Checklist / Quote             | Cmd/Ctrl+Shift+9/. |

Cmd/Ctrl+Enter continues to submit the message. Use the Table button to insert a table.

## Participant attribution

Use the sender control beside Markdown, Attachments, and Timestamp to reveal one
compact row. Leave **You** selected for the usual right-aligned note, or enter a
sender name to place that message on the left. The selected name stays in the
composer for consecutive messages until you choose **You**. Sender names are
plain attribution text; threadstr still has no participant accounts or shared
project access.

## Where your data lives

threadstr stores `on-track.sqlite` and managed attachment files in the operating
system's application-data folder, **outside the Git checkout**. The old names
below deliberately preserve existing data discovery; see
[compatibility guidance](compatibility.md):

| Operating system | Default folder                                           |
| ---------------- | -------------------------------------------------------- |
| macOS            | `~/Library/Application Support/On Track/`                |
| Windows          | `%APPDATA%/On Track/`                                    |
| Linux            | `$XDG_DATA_HOME/on-track/` or `~/.local/share/on-track/` |

SQLite databases, journals, backups, exports, and common local development
artifacts are ignored by Git. The release check also fails if a database file is
ever tracked. Use the Settings button at the bottom of the sidebar to export or
import a versioned backup bundle. Export and import lists select all projects by
default, including pinned and archived projects. **Export all** always includes
every project; **Export selected** includes only checked projects and their files.
Each selection includes Main and all of that project's subthreads, including
archives, with combined message/file counts. Subthreads cannot be selected
separately. Export and import preserve continuation links and source positions.

Import first previews the backup. **Merge DB** (the default) adds selected projects
as independent copies, preserving existing projects. Names that exactly match an
existing or another imported project receive a UTC import timestamp, for example
`Roadmap_2026-09-09_14-30-00Z`, and a counter when needed. **Replace whole DB**
removes all current projects and files after confirmation; only the selected
imported projects remain. Neither mode merges individual messages.

Preview and import each transfer the file locally for validation. Do not retry
an import automatically if its result could not be confirmed; refresh and inspect
your projects first. Backups remain plaintext. Each bundle is limited to 2 GiB,
10,000 attachments, 100 MiB per attachment, and 1 GiB total attachment bytes.
Explicit project selections allow up to 10,000 projects and 1 MiB of options.
A merge can grow the workspace beyond one bundle's limits; use selective export
for smaller project sets.

The workspace uses schema 20 and backup format 1. It accepts current
backups and migrates validated schema 3–19 bundles during import. Restoring a
v0.0.3/schema-2 bundle is unsupported. Supported older databases migrate during
startup. Returning to v0.2.2 requires a pre-upgrade backup.
Export a backup before upgrading. You can isolate evaluation data
with an absolute disposable path:

```sh
ON_TRACK_DATA_DIR=/absolute/path/to/threadstr-data npm start
```

PowerShell equivalent:

```powershell
$env:ON_TRACK_DATA_DIR = "C:\absolute\path\to\threadstr-data"
npm start
```

## Local use and privacy

threadstr runs on your computer and opens in your browser at a loopback address.
Normal use works offline. Setup and explicit updates download software.
**Check releases** contacts GitHub on request. Opening an external link visits
that website. Your projects stay on this device.

The database, attachments, drafts, backups and temporary search index are
unencrypted. Workspace search can write readable message text, sender names
and filenames to local temporary storage. The server discards its index on
shutdown or database replacement. Anyone with access to these files can read
their contents. Keep independent backups and keep
confidential, NDA-bound, or irreplaceable information out of the workspace.

Browsers using the same local database share workspace preferences. Replacing
the database always enables file-opening restrictions. For other preferences,
replacement restores the settings in a full backup or keeps your current
settings if the backup omits them. Selected-project backups and backups from
schemas 3–7 omit preferences. Merging keeps all local settings. Custom label
definitions and assignments travel with their projects.

## Uninstall threadstr

`thr uninstall` removes the managed application and its private dependencies,
keeping projects. `thr uninstall --delete-data` also deletes projects and managed
attachments after showing the paths and asking for confirmation. Export a backup
first if needed. See the [complete uninstall instructions](install/README.md#uninstall)
for retained files, manual installations, interrupted cleanup, and Windows receipts.

## Further reading

- [Installation, commands, updates, and troubleshooting](install/README.md)
- [Contribution and development guide](../CONTRIBUTING.md)
- [Changelog](../CHANGELOG.md)
- [Retained compatibility identifiers](compatibility.md)
- [Product vision and roadmap](PROJECT.md)
- [Architecture and data boundaries](ARCHITECTURE.md)
- [v0.0.1 release plan](plans/0002-v0.0.1-release-readiness.md)
- [Localhost stack decision](adr/0001-localhost-typescript-sqlite.md)
- [Encryption posture](adr/0002-defer-at-rest-encryption.md)
- [Source release decision](adr/0003-source-release-pipeline.md)
- [Apache-2.0 license decision](adr/0005-apache-2-license.md)
- [Managed attachment and native-action decision](adr/0006-managed-mutable-attachments-and-native-file-actions.md)
- [Node 22/24 runtime decision](adr/0007-node-22-and-24-runtime-support.md)
- [Managed CLI delivery decision](adr/0008-managed-install-and-cli.md)
- [Security policy](../SECURITY.md)
