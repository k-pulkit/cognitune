# cognitune for VS Code

**Right-click code you (or an AI) just wrote, and make sure you actually understand it.**
A lens explains it through one question, a guide puts short notes between its lines, and your
coding agent can write both for you. Everything opens in a panel beside your editor; your code is
never changed.

![An Explain lens on queue.ts open in a panel beside the code, with the cognitune sidebar](https://raw.githubusercontent.com/k-pulkit/cognitune/main/assets/screenshots/vscode.png)

## Get started

1. Have a model CLI you already use: **Claude Code** (`claude`), **Codex** (`codex`) or **GitHub
   Copilot CLI** (`copilot`), logged in. Or set `ANTHROPIC_API_KEY`. cognitune never asks for a key.
2. Right-click a file or folder in the Explorer, or inside the editor, and open **cognitune**.
3. Pick **Explain**. A notification shows progress; the lens opens in a panel beside the code.

   ![Progress notification: cognitune: Explain · 1 file: 15s](https://raw.githubusercontent.com/k-pulkit/cognitune/main/assets/screenshots/vscode-progress.png)

A new install starts small: lenses, guides and the diff of your changes. Quizzes, a tutor and
review wait in **Settings → Features** until you want them.

## Out of the box

### Right-click: cognitune

Works on one file, several selected files (Ctrl/Cmd+click), a folder (its files, minus
`node_modules`, build output and your `files.exclude`), or the file in the editor.

| Item | What you get |
|---|---|
| **Explain** | The tour: purpose, main pieces, how they connect. |
| **Data flow** | One value followed from where it enters to where it leaves. |
| **Failure modes** | Bad input, timeouts, partial writes, retries. |
| **More lenses…** | State over time, contracts, concepts, trace a run, history, or **your own question**. |
| **Open in cognitune** | The files in the full app: their code, lenses and guides. |

In the panel, **open in editor** on any file jumps to it here at that line.

### The sidebar and the rest of VS Code

- **Activity bar → cognitune**: one-click rows for *Open cognitune*, *Explain this file*, *Open this
  file in cognitune*, *Uncommitted changes* and *Agent skills*. The **…** menu has *Restart server*,
  *Stop server* and *Install agent skills*.
- **Source Control title bar**: *Learn from uncommitted changes* opens the diff of your working tree,
  ready for a guide or a lens on the change itself.
- **Editor title bar**: the cognitune button opens the current file in cognitune at your cursor line.
- **Status bar**:
  - `⊘ cognitune`: off. Click to start it.
  - spinning `cognitune`: starting.
  - `cognitune · Lens 23s`: a job running, with a timer.
  - `🎓 cognitune`: ready. Click to open.

### Reading help in the panel

In Explore and in Changes, click a name to light up its uses and list them across the project, and rest
on it for its type and docs. Press **Alt** on a name, or on code you selected, and your agent explains it in place. Press **Alt
twice**, or **Ask** in the status bar, to ask about the project, the change you are reviewing or the selected code.
Answers stay in a card, or with **In code** sit under the lines they are about. Nothing is saved, and no
agent runs before you ask.

![Asking about an uncommitted change: each part of the answer sits under its lines in the diff](https://raw.githubusercontent.com/k-pulkit/cognitune/main/assets/screenshots/ask-in-code.png)

![Alt on a name: its type, then the agent's short explanation with notes on other lines](https://raw.githubusercontent.com/k-pulkit/cognitune/main/assets/screenshots/explain-name.png)

## Your coding agent writes into it

**Agent skills** in the sidebar installs skills for Claude Code, Codex and Copilot. Ask your agent
"how does the retry in worker.ts work?" and it saves the answer as a lens; after it changes code it
can leave a guide on the diff, and add review cards for the traps it found. They show up here,
marked as written by your agent.

Ask for a change and a guide in one go: the agent edits the code, then saves a guide on its own diff.

![Claude Code edits queue.ts and worker.ts, loads the cognitune-guide skill and saves a guide on its diff](https://raw.githubusercontent.com/k-pulkit/cognitune/main/assets/screenshots/agent-guide.png)

**Uncommitted changes** in the sidebar then shows its notes inside the diff it made:

![Changes: the agent's diff with its guide notes inside it and the reading order beside it](https://raw.githubusercontent.com/k-pulkit/cognitune/main/assets/screenshots/agent-guide-changes.png)

Ask how something works and it saves a lens instead:

![Claude Code loads the cognitune-lens skill, reads three files and saves a lens](https://raw.githubusercontent.com/k-pulkit/cognitune/main/assets/screenshots/agent-skill.png)

## Later: switch on more

In the panel, **Settings → Features** has a switch for each of these. Each one switched on adds
its item to the right-click menu and the Command Palette:

| Item | What you get |
|---|---|
| **Quiz me** | Questions on the selected code; answers are graded and misses become review cards. |
| **Ask the tutor…** | Type what you want to understand; it answers with hints, one step at a time. |
| **Teach it back…** | Explain the code in your own words; it marks what you got right and what you missed. |
| **Walk me through** | One file, block by block, with a check after each block. |
| **Bug hunt** | A copy of the file with a planted bug for you to find. |
| **Practice** | Write a piece of it back yourself. |

With **Quizzes** on, the sidebar adds *Quiz me on this file*; with **Review** on, *Review cards*,
and the status bar shows the cards due (`🎓 cognitune · 2 due`). With **Today** on, *Open cognitune*
becomes *Today*: what is due, what changed, where to go next.

<img alt="The cognitune submenu in the Explorer's right-click menu, with Quizzes, Tutor, Teach-back and Practice switched on" src="https://raw.githubusercontent.com/k-pulkit/cognitune/main/assets/screenshots/vscode-menu.png" width="420">

<sub>The menu with Quizzes, Tutor, Teach-back and Practice switched on.</sub>

![Practice in VS Code: the key lines cut out of a copy, holes to fill, the original beside it](https://raw.githubusercontent.com/k-pulkit/cognitune/main/assets/screenshots/vscode-practice.png)
<sub>**Practice**: the key lines are cut out of a copy for you to write back, with hints. Your folder is not touched.</sub>

## Commands

All under **cognitune:** in the Command Palette (Ctrl/Cmd+Shift+P).

| Command | Does |
|---|---|
| Open | cognitune for this folder (Today, once switched on). |
| Explain / Data flow / Failure modes / More lenses… | The same as the right-click items, on the current file. |
| Learn from uncommitted changes | Changes page for the repo. |
| Install agent skills | Install, update or remove the skills for your coding agent. |
| Restart server / Stop server | Control the server this window started. |
| Show log | The server's output. |
| Quiz me / Ask the tutor… / Teach it back… / Walk me through / Bug hunt / Practice / Review due cards | Listed once the feature is switched on. |

## Settings

| Setting | Default | |
|---|---|---|
| `cognitune.port` | `4711` | Port of the cognitune server. A server already running there (for example from `npx cognitune`) is reused; otherwise the extension starts the one bundled inside it. |

## How it runs

The extension carries the cognitune server and starts it with VS Code's own Node, so there is
nothing else to install. It listens on `127.0.0.1` only. When VS Code is connected to WSL, SSH or a
container, the server runs on that side, next to your code, and the panel reaches it through VS
Code's port forwarding.

Your lenses, guides, scores and review cards are plain JSON files in `~/.cognitune` on that machine.
The model reads only the files you pick; cognitune never writes to your folders, and its model calls
do not show up in your own `claude --resume` list.

The same app also runs without VS Code: `npx cognitune ./your-repo` opens it in a browser, with the
same data.

Built and tested on **Windows with VS Code connected to WSL (Ubuntu)**. macOS, a Linux desktop, and
VS Code over SSH or in a container should work the same way, but have not been tried yet. Please
[open an issue](https://github.com/k-pulkit/cognitune/issues) if something is off.

## More

[Full README](https://github.com/k-pulkit/cognitune#readme): every feature, the CLI and model setup ·
[Changelog](https://github.com/k-pulkit/cognitune/blob/main/CHANGELOG.md) · MIT license
