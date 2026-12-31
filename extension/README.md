# cognitune for VS Code

**Understand the code you (or an AI) just wrote, with the agent you already have.**
Press **Alt+A** in the editor and the name at the cursor, or the code you selected, is explained right there.
Press it **twice** and ask anything about the project. Guides put notes through a whole change, and lenses turn
a question into a lesson you keep, in a panel beside your editor. Your code is never changed.

![Alt+A on inFlight in queue.ts: a box under the line names the agent, explains the name, links five notes on other lines, and has a field to ask more](https://raw.githubusercontent.com/k-pulkit/cognitune/main/assets/screenshots/editor-alt-a.png)

## One key to start with: Alt+A

On a Mac keyboard, Alt is Option ⌥.

| Press, in the editor | And your agent |
|---|---|
| **Alt+A** on a name, or on code you selected | explains it in a box under the line, with short notes on the other lines that matter, in other files too. |
| **Alt+A twice** | asks what you want to know about that name or code, then answers just that. |
| **Alt+S** | opens a question box for the whole project, which you can drag by its title. Each part of the answer sits under the code it is about. No file needs to be open. |
| **Esc** | closes the answer and all its notes. |

- It works in any file of the folder you have open, with edits you have not saved, and on both sides of a diff: your
  changes, a commit, a view of all changes, or the diff a coding agent shows you.
- It works in the Agents window too. The agent looks through the git repository of the file; with no file open, you pick
  the project from a list.
- Links and the arrows on each box take you from note to note. Ask more in the box.
- An answer stays while you switch tabs, until **Esc** or the next **Alt+A**. Nothing is saved, and no agent runs
  before you press.
- Other keys? Search for *cognitune* in VS Code's Keyboard Shortcuts.

## In the panel: Alt and Alt twice

![Alt on a name explains it under its line, Alt on selected lines explains those, and Alt twice answers a question about the project with cards of code](https://raw.githubusercontent.com/k-pulkit/cognitune/main/assets/alt.gif)

<sub>Real answers on the demo repo; the waits are shortened.</sub>

Open the file you are in with the cognitune button in the editor's title bar. In the panel, Alt alone does it:

| Press | And your agent |
|---|---|
| **Alt** on a name, or on code you selected | explains it right there, with short notes on the other lines that matter, in other files too. |
| **Alt twice** anywhere | answers any question about the project, the change you are reviewing or the selected code, with cards that open the code. |

Both work on a file and on the diff of your uncommitted changes. The answer stays until **Esc**, also when you
switch files or pages. **In code** puts each part under the lines it is about, **In pane** keeps it in a card.
Nothing is saved, and no agent runs before you press.

![Asking about an uncommitted change: each part of the answer sits under its lines in the diff](https://raw.githubusercontent.com/k-pulkit/cognitune/main/assets/screenshots/ask-in-code.png)

Click a name to light up its uses and list them across the project; rest on it for its type and docs.

![A clicked name: every use in the file is highlighted, and the list below shows its uses across the project](https://raw.githubusercontent.com/k-pulkit/cognitune/main/assets/screenshots/name-uses.png)

## Get started

1. Have a model CLI you already use: **Claude Code** (`claude`), **Codex** (`codex`) or **GitHub
   Copilot CLI** (`copilot`), logged in. Or set `ANTHROPIC_API_KEY`. cognitune never asks for a key.
2. Open a file, put the cursor on a name and press **Alt+A**.
3. For a longer explanation, right-click a file or folder and pick **cognitune → Explain**. A notification shows
   progress; the lens opens beside the code.

   ![Progress notification: cognitune: Explain · 1 file: 15s](https://raw.githubusercontent.com/k-pulkit/cognitune/main/assets/screenshots/vscode-progress.png)

A new install starts small: Alt+A, Alt+S, Alt and Alt twice, guides, lenses and the diff of your changes. Quizzes, a tutor and
review wait in **Settings → Features** until you want them.

## Out of the box

### Guides: notes through a file or a change

*Learn from uncommitted changes* (Source Control title bar, or the sidebar) opens your diff. Pick **Guide**, and
short notes appear under the lines that matter, in the order to read them, each marked by how much it matters.
The same works on whole files. Select lines and **Ask about these lines** to add your own.

![Changes: an uncommitted change with the guide's notes inside the diff](https://raw.githubusercontent.com/k-pulkit/cognitune/main/assets/screenshots/changes.png)

### Lenses: right-click, cognitune

A lens is a short lesson that answers one question about the code, each step beside its own lines.

![An Explain lens on queue.ts open in a panel beside the code, with the cognitune sidebar](https://raw.githubusercontent.com/k-pulkit/cognitune/main/assets/screenshots/vscode.png)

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
| Open a project… | Pick any project from a list, whatever folder is open. |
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
Lenses and guides are made from the files you pick; with Alt and Alt+A, your agent may also read the rest of the
project. cognitune never writes to your folders, and its model calls
do not show up in your own `claude --resume` list.

The same app also runs without VS Code: `npx cognitune ./your-repo` opens it in a browser, with the
same data.

Built and tested on **macOS**, and on **Windows with VS Code connected to WSL (Ubuntu)**. A Linux desktop, and
VS Code over SSH or in a container, should work the same way, but have not been tried yet. Please
[open an issue](https://github.com/k-pulkit/cognitune/issues) if something is off.

## More

[Full README](https://github.com/k-pulkit/cognitune#readme): every feature, the CLI and model setup ·
[Changelog](https://github.com/k-pulkit/cognitune/blob/main/CHANGELOG.md) · MIT license
