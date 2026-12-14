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

![The Harbour radio chat keeps Maya’s suggestion to open with the gulls beside the decision to use take four.](docs/screenshots/project-chat.webp)

![The Dashboard shows the Film club trailer in progress alongside tasks from the box office, print room and café.](docs/screenshots/task-dashboard.webp)

![The Window lights subthread in Stage crew links back to the discussion that started it.](docs/screenshots/project-subthreads.webp)

![A Ridge walks note shows the attached trail map from the jetty to the lookout.](docs/screenshots/files-in-context.webp)

![The Sunday bakery chat shows three steps with separate times below the Future message divider.](docs/screenshots/future-messages.webp)

## What you can do

- **Keep a notebook for each project.** Write Markdown notes, checklists and
  tables in one conversation. Pin decisions and record who said what.
- **Turn messages into tasks.** Drag cards between To do, In progress and Done
  on the [Dashboard](docs/USER_GUIDE.md#task-dashboard). Open a card to return
  to the original message.
- **Explore a side topic.** Start a [subthread](docs/USER_GUIDE.md#project-subthreads)
  from any message and follow the link back when you need the context.
- **Keep files with your notes.** Preview JPEG and PNG images in the conversation
  or open a supported file in its usual app.
- **Plan ahead.** Give a note a future date and time. It stays separate from
  the rest of the conversation until that time arrives.
- **Find an old decision.** [Search across projects](docs/USER_GUIDE.md#search-all-projects-and-filter-by-date)
  by keyword or date, including archived chats. In a conversation, combine
  filters for labels, task status, files and links.
- **Take your work with you.** [Export selected messages](docs/USER_GUIDE.md#work-with-selected-messages)
  as Markdown or plain text, or back up whole projects with their files and drafts.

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
