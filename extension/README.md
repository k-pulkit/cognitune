# cognitune for VS Code

**Right-click code you (or an AI) just wrote, and make sure you actually understand it.**
A lens explains it through one question, a guide puts short notes between its lines, and your
coding agent can write both for you. Everything opens in a panel beside your editor; your code is
never changed. Quizzes, a tutor and spaced review are there when you want them: switch them on in
Settings.

![A data-flow lens open in a panel beside the Explorer](https://raw.githubusercontent.com/k-pulkit/cognitune/main/assets/screenshots/vscode.png)

## Get started

1. Have a model CLI you already use: **Claude Code** (`claude`), **Codex** (`codex`) or **GitHub
   Copilot CLI** (`copilot`), logged in. Or set `ANTHROPIC_API_KEY`. cognitune never asks for a key.
2. Right-click a file or folder in the Explorer, or inside the editor, and open **cognitune**.
3. Pick **Explain**. A notification shows progress; the lens opens in a panel beside the code.

   ![Progress notification: cognitune: Data flow · 2 files: 3s](https://raw.githubusercontent.com/k-pulkit/cognitune/main/assets/screenshots/vscode-progress.png)

4. Want more? In the panel, **Settings → Features** switches on quizzes, a tutor, walk-throughs,
   practice and review. Their items then show up in this menu and the sidebar.

## Right-click: cognitune

Works on one file, several selected files (Ctrl/Cmd+click), a folder (its files, minus
`node_modules`, build output and your `files.exclude`), or the file in the editor.

<img alt="The cognitune submenu in the Explorer's right-click menu, with Quizzes, Tutor, Teach-back and Practice switched on" src="https://raw.githubusercontent.com/k-pulkit/cognitune/main/assets/screenshots/vscode-menu.png" width="420">
<sub>The menu with Quizzes, Tutor, Teach-back and Practice switched on. A new install shows the lenses and Open in cognitune.</sub>

Out of the box:

| Item | What you get |
|---|---|
| **Explain** | The tour: purpose, main pieces, how they connect. |
| **Data flow** | One value followed from where it enters to where it leaves. |
| **Failure modes** | Bad input, timeouts, partial writes, retries. |
| **More lenses…** | State over time, contracts, concepts, trace a run, history, or **your own question**. |
| **Open in cognitune** | The files in the full app: their lenses, guides and code. |

Once switched on in **Settings → Features**, each in its own menu item:

| Item | What you get |
|---|---|
| **Quiz me** | Questions on the selected code; answers are graded and misses become review cards. |
| **Ask the tutor…** | Type what you want to understand; it answers with hints, one step at a time. |
| **Teach it back…** | Explain the code in your own words; it marks what you got right and what you missed. |
| **Walk me through** | One file, block by block, with a check after each block. |
| **Bug hunt** | A copy of the file with a planted bug for you to find. |
| **Practice** | Write a piece of it back yourself. |

In the panel, **open in editor** on any file jumps to it here at that line.

![Practice in VS Code: the key lines cut out of a copy, holes to fill, the original beside it](https://raw.githubusercontent.com/k-pulkit/cognitune/main/assets/screenshots/vscode-practice.png)
<sub>**Practice** (once switched on): the key lines are cut out of a copy for you to write back, with hints. Your folder is not touched.</sub>

## Your coding agent writes into it

**Agent skills** in the sidebar installs skills for Claude Code, Codex and Copilot. Ask your agent
"how does the retry in worker.ts work?" and it saves the answer as a lens; after it changes code it
can leave a guide on the diff, and add review cards for the traps it found. They show up here,
marked as written by your agent.

## Everywhere else in VS Code

- **Activity bar → cognitune**: one-click rows for *Open cognitune*, *Explain this file*, *Open this
  file in cognitune*, *Uncommitted changes* and *Agent skills*; *Quiz me on this file* and *Review
  cards* appear once those features are on, and *Open cognitune* becomes *Today* with Today on. The
  **…** menu has *Restart server*, *Stop server* and *Install agent skills*.
- **Source Control title bar**: *Learn from uncommitted changes* opens the diff of your working tree,
  ready for a lens or a guide on the change itself.
- **Editor title bar**: the cognitune button opens the current file in cognitune at your cursor line.
- **Status bar**:
  - `⊘ cognitune`: off. Click to start it.
  - spinning `cognitune`: starting.
  - `cognitune · Lens 23s`: a job running, with a timer.
  - `🎓 cognitune`: ready. Click to open. With Review on, it shows cards due (`🎓 cognitune · 2 due`)
    and a click opens them.

## Commands

All under **cognitune:** in the Command Palette (Ctrl/Cmd+Shift+P).

| Command | Does |
|---|---|
| Open | cognitune for this folder (Today, once switched on). |
| Explain / Data flow / Failure modes / More lenses… | The same as the right-click items, on the current file. |
| Quiz me / Ask the tutor… / Teach it back… / Walk me through / Bug hunt / Practice / Review due cards | Listed once the feature is switched on. |
| Learn from uncommitted changes | Changes page for the repo. |
| Install agent skills | Install, update or remove the skills for your coding agent. |
| Restart server / Stop server | Control the server this window started. |
| Show log | The server's output. |

## Settings

| Setting | Default | |
|---|---|---|
| `cognitune.port` | `4711` | Port of the cognitune server. A server already running there (for example from `npx cognitune`) is reused; otherwise the extension starts the one bundled inside it. |

## How it runs

The extension carries the cognitune server and starts it with VS Code's own Node, so there is
nothing else to install. It listens on `127.0.0.1` only. When VS Code is connected to WSL, SSH or a
container, the server runs on that side, next to your code, and the panel reaches it through VS
Code's port forwarding.

Your lenses, guides, scores and review cards are plain JSON files in `~/.cognitune` on that machine. The
model reads only the files you pick; cognitune never writes to your folders, and its model calls
do not show up in your own `claude --resume` list.

The same app also runs without VS Code: `npx cognitune ./your-repo` opens it in a browser, with the
same data.

## Tested on

Built and tested on **Windows with VS Code connected to WSL (Ubuntu)**. macOS, a Linux desktop, and
VS Code over SSH or in a container should work the same way, but have not been tried yet. Please
[open an issue](https://github.com/k-pulkit/cognitune/issues) if something is off.

## More

[Project README](https://github.com/k-pulkit/cognitune#readme) · [Changelog](https://github.com/k-pulkit/cognitune/blob/main/CHANGELOG.md) · MIT license
