<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="branding/threadstr/v1/wordmark/threadstr-wordmark-on-dark.svg">
    <img src="branding/threadstr/v1/wordmark/threadstr-wordmark-on-light.svg" alt="threadstr" width="300">
  </picture>
</h1>

<p align="center"><strong>A personal project notebook that reads like a chat.</strong></p>

<p align="center">
  Works offline on macOS, Windows, and Linux · <a href="LICENSE">Apache 2.0</a>
</p>

<p align="center">
  <a href="docs/install/README.md"><strong>Install threadstr</strong></a> ·
  <a href="docs/USER_GUIDE.md">User guide</a> ·
  <a href="CHANGELOG.md">Changelog</a> ·
  <a href="CONTRIBUTING.md">Contributing</a> ·
  <a href="https://t.me/threadstr_app"><strong>Telegram community</strong></a>
</p>

## A chat-like knowledge base

Keep a running record of each project. Write notes in Markdown, attribute a
quote to its speaker, and pin decisions beside the checklists they inspired.
Everything stays on your computer.

![The Field recordings chat shows a pinned note, two speakers, a table of takes and a checklist.](docs/screenshots/project-chat.webp)

## A Kanban dashboard for your messages

Give a message a task status to put it on the [Dashboard](docs/USER_GUIDE.md#task-dashboard).
Drag a card between **To do**, **In progress** and **Done**, or use the status
selector. Open the card to jump back to the original conversation.

![The dark Dashboard shows five tasks in each column, with a source project or subthread on each card.](docs/screenshots/task-dashboard.webp)

## Subthreads for side conversations

Start a [subthread](docs/USER_GUIDE.md#project-subthreads) from a message to
explore a question without losing the original discussion. Follow the link at
the top to return to the point where you branched off.

![The Paper tests subthread branches from Harbour Press alongside Cover lettering, Bookshops and Final proofs.](docs/screenshots/project-subthreads.webp)

## File previews in context

Attach files to the notes that explain them. Preview JPEG and PNG pictures in
the conversation, select one to enlarge it, or open a supported file in its
usual application.

![A North Cape poster proof appears inline below feedback on the title, with Open and Show in Folder controls.](docs/screenshots/files-in-context.webp)

## Future messages

Pick a future date and time in the composer. Upcoming notes appear below
**Future message** with a clock beside each time. As the time arrives, the
note becomes part of the regular history.

![The Winter market chat separates today's packing notes from tomorrow's three scheduled messages.](docs/screenshots/future-messages.webp)

## Find and reuse your notes

- **Search all projects** finds titles, messages, senders and filenames, including
  archived conversations. Use a word or fragment of at least three characters
  for messages. The first search builds a temporary local index.
- [Filter by date](docs/USER_GUIDE.md#search-all-projects-and-filter-by-date)
  to narrow both the sidebar and the conversation. Combine task statuses with
  labels, files and links using ⌘-click or Ctrl-click.
- [Export selected messages](docs/USER_GUIDE.md#work-with-selected-messages)
  as Markdown or plain text. For a restorable copy with drafts and attachments,
  use **Settings → Backups**.

## Install with an AI agent

If you use a local coding agent, you can ask it to install threadstr.

```
Install this tool https://github.com/satankov/on-track
```

## Quick start

This guide describes **v0.3.0**. The installers below use the
[latest published release](https://github.com/satankov/on-track/releases/latest).
**Export a backup before upgrading.** Opening a v0.2.2 workspace migrates it
to schema 20. See the [changelog](CHANGELOG.md) for upgrade guidance.

On **macOS or Linux**, run this command in Terminal.

```sh
curl -fsSL \
  https://github.com/satankov/on-track/releases/latest/download/install.sh \
  -o thr-install.sh && bash thr-install.sh --no-open
```

Setup downloads the required runtime, builds the app, and starts it in the
background. Open the address it prints in your browser. You can then close the
terminal. The installer supplies Node.js and works without Git.

**Windows** — follow the [PowerShell quick start](docs/install/windows.md).

Managed installation is experimental. See the detailed guides for
[macOS](docs/install/macos.md), [Linux](docs/install/linux.md), and
[Windows](docs/install/windows.md), or use [manual setup](docs/USER_GUIDE.md#manual-setup).

## Run, stop, and update

After managed setup, use these commands in a new terminal.

| Command         | What it does                                               |
| --------------- | ---------------------------------------------------------- |
| `thr run`       | Start threadstr and open your browser                      |
| `thr stop`      | Stop the local server and keep your projects saved         |
| `thr status`    | Show the server status and local address                   |
| `thr logs`      | Show recent diagnostics                                    |
| `thr uninstall` | Remove the app and its dependencies while keeping projects |
| `thr update`    | Install the latest stable release and restart              |

To remove projects and attachments as well, use `thr uninstall --delete-data`
and review the paths before confirming.

The server keeps running when you close the browser. After a reboot, run
`thr run` again. Before updating, preserve drafts and export a backup. Refresh
your browser tabs when the update finishes. Use `thr --help` for options.

The `ontrack` alias remains supported. See [updates and existing installations](docs/install/README.md#transition-from-on-track)
for custom paths, version-specific updates, and compatibility details.

## Home updates and help

Home includes **Check releases**, which contacts GitHub only when clicked. It
shows recent stable releases and copyable instructions for the running managed
or manual installation. Run the commands in your terminal to update. Results
are cached in memory for five minutes. GitHub receives ordinary connection
metadata. Your project content stays on your computer.

The help area links to the guides and source repository. **Report a bug — coming
soon** marks a planned feature. To report a bug today, use the
[issue tracker](https://github.com/satankov/on-track/issues).

## Platforms and your data

Run threadstr on **macOS, Windows, and Linux**. After a one-time local setup,
open the workspace in your existing web browser.

**Your data lives on your computer, and you own it.** Notes and attachments stay
in a local application-data folder, separate from the app itself. There are no
accounts, analytics, or cloud sync, and threadstr does not upload your project
data. Normal use works offline. Installation and explicit updates download
software.

The database, attachments, temporary search index and backups are unencrypted. Use
**Settings → Backups** to export your projects and files. See the
[user guide](docs/USER_GUIDE.md#where-your-data-lives) for storage locations,
backup options, and limits.

## Guides and community

[Telegram community](https://t.me/threadstr_app) ·
[User guide](docs/USER_GUIDE.md) · [Installation](docs/install/README.md) ·
[Contributing](CONTRIBUTING.md) · [Security](SECURITY.md) ·
[Changelog](CHANGELOG.md) · [Report an issue](https://github.com/satankov/on-track/issues)

## Project direction

See the [product vision and roadmap](docs/PROJECT.md) for what is next, and
[architecture and data boundaries](docs/ARCHITECTURE.md) for how it works.
Encryption and device sync are future work.

## License

[Apache License 2.0](LICENSE) — free to use, modify, and distribute for personal
or commercial purposes under its terms.
