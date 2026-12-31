<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/k-pulkit/cognitune/main/assets/banner-dark.svg">
    <img alt="cognitune. Understand any codebase, and prove to yourself that you do." src="https://raw.githubusercontent.com/k-pulkit/cognitune/main/assets/banner-light.svg" width="860">
  </picture>
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/cognitune"><img alt="npm" src="https://img.shields.io/npm/v/cognitune?color=268bd2"></a>
  <img alt="node 20 or newer" src="https://img.shields.io/badge/node-%3E%3D20-859900">
  <img alt="MIT license" src="https://img.shields.io/badge/license-MIT-b58900">
  <img alt="runs locally" src="https://img.shields.io/badge/runs-locally-586e75">
</p>

<p align="center">
  <a href="#two-keys-to-start-with"><b>Alt, Alt Alt</b></a> ·
  <a href="#two-ways-to-run-it"><b>Try it</b></a> ·
  <a href="#what-you-do-in-it"><b>What you do in it</b></a> ·
  <a href="#why-it-works"><b>Why it works</b></a> ·
  <a href="SETUP.md"><b>Setup</b></a> ·
  <a href="CHANGELOG.md"><b>Changelog</b></a> ·
  <a href="CONTRIBUTING.md"><b>Contributing</b></a>
</p>

AI makes code faster to write and easier to not understand.
**cognitune turns the model around: it does not write code for you. It teaches you the code you have, then checks that you got it.**

<p align="center">
  <img alt="Reading queue.ts: Alt on a name explains it under its line, Alt on selected lines explains those, and Alt twice opens a box that answers a question about the project with cards of code" src="https://raw.githubusercontent.com/k-pulkit/cognitune/main/assets/alt.gif" width="860">
  <br>
  <sub>Real answers on the bundled demo repo; the waits are shortened.</sub>
</p>

## Two keys to start with

| Press | And your agent |
|---|---|
| <kbd>Alt</kbd> on a name, or on code you selected | explains it right there in a few sentences, with short notes on the other lines that matter, in other files too. |
| <kbd>Alt</kbd> <kbd>Alt</kbd> anywhere | answers any question about the project, the change you are reviewing or the selected code, with cards that open the code. |

They work while you read a file (**Explore**) and while you review a diff (**Changes**), with the Claude Code, Codex or
Copilot you already have. (On a Mac keyboard, Alt is Option <kbd>⌥</kbd>.) The answer stays until <kbd>Esc</kbd>, also when you switch
files or pages. Nothing is saved, and no agent runs before you press.

### In your VS Code editor: <kbd>Alt</kbd>+<kbd>A</kbd>

The same two answers without leaving your code. <kbd>Alt</kbd>+<kbd>A</kbd> explains the name at the cursor or the
selected code, in a box under the line; <kbd>Alt</kbd>+<kbd>A</kbd> twice asks a question. Notes and cards sit on their
own lines, in other files too, and it works on both sides of any diff. <kbd>Esc</kbd> closes it all.

<p align="center">
  <img alt="VS Code: Alt+A on inFlight in queue.ts. A box under the line names the agent, explains the name, links five notes on other lines, and has a field to ask more" src="https://raw.githubusercontent.com/k-pulkit/cognitune/main/assets/screenshots/editor-alt-a.png" width="860">
</p>

When you want more than a quick answer: **guides** put notes through a whole change or file, and **lenses** turn a
question into a short lesson you keep.

## Two ways to run it

**In the browser**, from any terminal:

```bash
npx cognitune --demo        # a sample repo with canned answers. No model, no login.
npx cognitune ./my-repo     # your own code, with the coding CLI you already use
```

**In VS Code**: install [cognitune from the Marketplace](https://marketplace.visualstudio.com/items?itemName=k-pulkit.cognitune),
or the `.vsix` attached to each [release](https://github.com/k-pulkit/cognitune/releases). Right-click files or a
folder, choose **cognitune > Explain** or **Data flow**, and the lens opens in a panel beside your code. The sidebar
and status bar show what is running. The [extension's page](extension/README.md) has the details.

<p align="center">
  <img alt="Right-click a file: the cognitune menu with Explain, Data flow and Failure modes, plus Quiz me, Ask the tutor, Teach it back and Practice once those features are switched on" src="https://raw.githubusercontent.com/k-pulkit/cognitune/main/assets/screenshots/vscode-menu.png" height="330">
  <img alt="An Explain lens on queue.ts open in a panel beside the code, with the cognitune sidebar" src="https://raw.githubusercontent.com/k-pulkit/cognitune/main/assets/screenshots/vscode.png" height="330">
  <br>
  <sub>Right-click or use the sidebar, pick <b>Explain</b> or <b>Data flow</b>, and the lens opens in a panel. Real output on the demo repo.</sub>
</p>

Both run the same app with the same data, so progress made in one shows in the other.

> [!NOTE]
> Built and tested on macOS, and on Windows with VS Code connected to WSL (Ubuntu). A Linux desktop, and VS Code over
> SSH or in a container, should work the same way, but have not been tried yet. Reports welcome.

- **No new account, no key.** It runs Claude Code, Codex or Copilot with that CLI's own login.
- **Read-only.** cognitune never writes to your folders.
- **Local.** A web app on `127.0.0.1`. Your notes and scores are plain JSON files in `~/.cognitune`.

## What you do in it

A new install starts small: **Alt and Alt twice, guides, lenses, Changes and Library**. Everything else waits in **Settings >
Features** until you want it, so the first thing you meet is a short list, not a dashboard.

### Out of the box

| | |
|---|---|
| **Alt and Alt twice** | **Alt** on a name or on selected code: your agent explains it on the spot. **Alt twice**: ask anything about the project, the change in front of you or the selected code. **In pane** keeps answers in their own card; **In code** puts each part under the lines it is about. Ask more in the same card. |
| **Names** | Click a name to light up its uses, list them across the project or go to its definition; rest on it for its type and docs. |
| **Guide** | Short notes from the model under the lines that matter, inside the code: in Explore as you read a file, and inside the diff in Changes. Pick Light, Standard or Thorough, steer it in your own words, and start from a 3-5 line brief. Step from note to note with ← and →. Select lines and **Ask about these lines**. Notes move with the code, and **Update** asks the model only about what changed. |
| **Lens** | Pick files, pick a question: *Explain*, *Data flow*, *Failure modes*, *Trace a run*, *History*, or your own. You get a lesson where every step shows its own lines of code. Ask a follow-up and the answer joins the same lens. |
| **Changes** | A split diff of two git refs, or of your uncommitted work, with a guide's notes inside it. Good before you merge code you did not write. |
| **Library** | Everything you made in one list, newest first, plus a tab per kind. Topic shelves that **Organize** fills for you, **Code changed** for what is out of date, and **Refresh** for what your agent just added. Beside any open file, **Related** lists what you made for it. |

<table>
  <tr>
    <td width="50%"><img alt="Six selected lines of queue.ts, still marked: the explanation sits under them, with short notes under other lines, numbered 2 to 4 of 4" src="https://raw.githubusercontent.com/k-pulkit/cognitune/main/assets/screenshots/explain-selection.png"></td>
    <td width="50%"><img alt="Alt twice: a box in the middle of the window answers What happens to a job that keeps failing, with numbered cards that show their code and link to each other" src="https://raw.githubusercontent.com/k-pulkit/cognitune/main/assets/screenshots/ask-cards.png"></td>
  </tr>
  <tr>
    <td><sub><b>Alt on selected code.</b> The answer goes under it, with notes on the other lines that matter.</sub></td>
    <td><sub><b>Alt twice.</b> Ask about the project. The answer is cards with their code, linked to each other.</sub></td>
  </tr>
  <tr>
    <td width="50%"><img alt="Alt twice in Changes, with In code on: a question about an uncommitted change, and a part of the answer under its lines in the diff" src="https://raw.githubusercontent.com/k-pulkit/cognitune/main/assets/screenshots/ask-in-code.png"></td>
    <td width="50%"><img alt="Alt on inFlight in queue.ts: its type from the language server, a short explanation from the agent, and notes on three other lines" src="https://raw.githubusercontent.com/k-pulkit/cognitune/main/assets/screenshots/explain-name.png"></td>
  </tr>
  <tr>
    <td><sub><b>In a diff.</b> Ask about the change in front of you: each part of the answer sits under its own lines.</sub></td>
    <td><sub><b>In pane.</b> The same answer in its own card, with the name's type on top.</sub></td>
  </tr>
</table>

<p align="center">
  <img alt="Explore with a guide open: notes sit between the lines of queue.ts, each with a weight, and the brief and reading order on the right" src="https://raw.githubusercontent.com/k-pulkit/cognitune/main/assets/screenshots/guide.png" width="860">
  <br>
  <sub><b>Guide.</b> Notes between the lines of the file you read, each marked by how much it matters.</sub>
</p>

<p align="center">
  <img alt="The Changes page: an uncommitted change to queue.ts and worker.ts as a split diff, with the guide's notes inside the diff" src="https://raw.githubusercontent.com/k-pulkit/cognitune/main/assets/screenshots/changes.png" width="860">
  <br>
  <sub><b>Changes.</b> A guide reads your uncommitted change with you, note by note.</sub>
</p>

<p align="center">
  <img alt="Asking cognitune whether a retry queue still needs jitter: the lens answers with a table, and a code link opens the cited lines beside the text" src="https://raw.githubusercontent.com/k-pulkit/cognitune/main/assets/demo.gif" width="860">
  <br>
  <sub><b>Lens.</b> Ask a question about three files; it answers first, then walks the code. Each citation opens the lines it means. Real model output on the bundled demo repo.</sub>
</p>

<table>
  <tr>
    <td width="50%"><img alt="A follow-up question answered inside the same lens, with file and line references" src="https://raw.githubusercontent.com/k-pulkit/cognitune/main/assets/screenshots/followup.png"></td>
    <td width="50%"><img alt="The Library in the default view: All, Lenses and Guides tabs, lenses on topic shelves" src="https://raw.githubusercontent.com/k-pulkit/cognitune/main/assets/screenshots/library.png"></td>
  </tr>
  <tr>
    <td align="center"><sub><b>Follow-up.</b> Ask more; the answer is added to the lens.</sub></td>
    <td align="center"><sub><b>Library.</b> Shelves by topic, or by code area.</sub></td>
  </tr>
</table>

### Your agent writes into it

Your coding agent (Claude Code, Codex or Copilot) can save into cognitune itself, with its own reasons: a guide
for code it just wrote (`cognitune guide import`), a lens from an explanation it gave you (`cognitune lens
import`), and review cards for traps it hit (`cognitune cards import`). cognitune checks every cited line against
the code and sends a wrong one back. Install the skills from **Settings > Agent skills**, each on its own.

**It wrote the code? It leaves a guide.** Ask for a change and a guide in one go. The agent makes the change, then
saves a guide on its own diff, so you read what it did with its reasons beside the lines. (The terminal pictures
are trimmed renderings of real Claude Code runs on the demo repo.)

<p align="center">
  <img alt="Claude Code asked to let handlers mark an error as permanent: it edits queue.ts and worker.ts, loads the cognitune-guide skill, and runs cognitune guide import, which saves the guide and prints its link" src="https://raw.githubusercontent.com/k-pulkit/cognitune/main/assets/screenshots/agent-guide.png" width="760">
</p>

<table>
  <tr>
    <td width="50%"><img alt="Changes: the agent's diff of queue.ts with its guide notes inside it, Marker error class for handlers and fail takes a permanent flag, and the reading order on the right" src="https://raw.githubusercontent.com/k-pulkit/cognitune/main/assets/screenshots/agent-guide-changes.png"></td>
    <td width="50%"><img alt="Explore: a second guide from the same agent on queue.ts and worker.ts as they are now, with fail decides retry or dead and an attention note on size" src="https://raw.githubusercontent.com/k-pulkit/cognitune/main/assets/screenshots/agent-guide-explore.png"></td>
  </tr>
  <tr>
    <td align="center"><sub><b>In Changes</b>: its notes inside the diff it made, in the order to read them.</sub></td>
    <td align="center"><sub><b>In Explore</b>: asked for a second guide on the whole files, for reading them top to bottom.</sub></td>
  </tr>
</table>

**Asked how something works? It saves a lens.**

<table>
  <tr>
    <td width="50%"><img alt="Claude Code asked how a failed job is retried: it loads the cognitune-lens skill, reads three files, runs cognitune lens import and answers with the link" src="https://raw.githubusercontent.com/k-pulkit/cognitune/main/assets/screenshots/agent-skill.png"></td>
    <td width="50%"><img alt="The lens that run saved, marked by your agent: How a failed job gets retried, with its three files" src="https://raw.githubusercontent.com/k-pulkit/cognitune/main/assets/screenshots/agent-lens.png"></td>
  </tr>
  <tr>
    <td align="center"><sub><b>Ask your agent.</b> It uses the lens skill.</sub></td>
    <td align="center"><sub><b>The lens it saved.</b> Marked "by your agent", ready to reread.</sub></td>
  </tr>
</table>

### Later: switch on more

When reading is not enough, turn on what you want to try, one switch at a time or **Everything** at once. A
switch only changes what shows; your data is kept either way, and **Lens and guides** takes you back.

<p align="center">
  <img alt="Settings, Features: Explore, lenses, guides, Changes and Library are always on; switches for Review, Quizzes, Practice, Teach-back, Tutor, Walk-throughs, Bug hunts, Paths, Map, Today, Progress and Notes, with Review, Quizzes and Tutor ticked" src="https://raw.githubusercontent.com/k-pulkit/cognitune/main/assets/screenshots/features.png" width="760">
  <br>
  <sub><b>Settings > Features.</b> Here Review, Quizzes and Tutor are on.</sub>
</p>

What they add makes a loop: read with a question, prove it, keep it.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/k-pulkit/cognitune/main/assets/loop-dark.svg">
    <img alt="The loop: 1. Read with a question (lens, tutor, walkthrough). 2. Prove it (quiz, teach-back, practice, bug hunt). 3. Keep it (review cards, weak spots, today). What you got wrong comes back." src="https://raw.githubusercontent.com/k-pulkit/cognitune/main/assets/loop-light.svg" width="860">
  </picture>
</p>

#### 1. Read with a question

| | |
|---|---|
| **Tutor** | A Socratic chat. It gives a nudge first, then a hint, then more. Say "just tell me" any time. Click "line 50" in a reply and the code pane jumps there. |
| **Walk-through** | The file in reading order, one block at a time. Each block ends with a question you answer before you go on. |

<table>
  <tr>
    <td width="50%"><img alt="The tutor answers with a nudge, then a hint. Line numbers in its replies are links into the code pane on the right." src="https://raw.githubusercontent.com/k-pulkit/cognitune/main/assets/screenshots/tutor.png"></td>
    <td width="50%"><img alt="A walk-through block: a worked example, the check question, the answer typed and the feedback" src="https://raw.githubusercontent.com/k-pulkit/cognitune/main/assets/screenshots/walk.png"></td>
  </tr>
  <tr>
    <td align="center"><sub><b>Tutor.</b> A nudge, then a hint. Blue line numbers jump the code pane.</sub></td>
    <td align="center"><sub><b>Walk-through.</b> Answer the check, then the next block.</sub></td>
  </tr>
</table>

#### 2. Prove it

| | |
|---|---|
| **Quizzes** | Free-text questions about behaviour and reasons, not names. Mark each answer *sure* or *guess*. The feedback names the line you got wrong. A wrong answer you were sure of is flagged first. |
| **Teach-back** | Explain the code in your own words. Graded 1-5: what is right, what is missing, what is wrong. |
| **Practice** | The key logic is cut out of a copy of your file. Write it back, with hints. |
| **Bug hunts** | Bugs are planted in a copy of the file. Find them and say why. |

Each of these runs on a diff in Changes too.

<p align="center">
  <img alt="A graded quiz: 3 right and 1 wrong while sure, the first question with the answer, feedback citing lines and a good answer to compare with" src="https://raw.githubusercontent.com/k-pulkit/cognitune/main/assets/screenshots/quiz.png" width="860">
  <br>
  <sub><b>Quiz.</b> A wrong answer you were sure of is the one to look at first.</sub>
</p>

<table>
  <tr>
    <td width="50%"><img alt="Practice: two holes cut out of take() and fail() in queue.ts, checked: one right, one with an off-by-one" src="https://raw.githubusercontent.com/k-pulkit/cognitune/main/assets/screenshots/practice.png"></td>
    <td width="50%"><img alt="A graded bug hunt: the planted bug found with the reason, and a false alarm explained" src="https://raw.githubusercontent.com/k-pulkit/cognitune/main/assets/screenshots/hunt.png"></td>
  </tr>
  <tr>
    <td align="center"><sub><b>Practice.</b> Write the missing logic back, then check your work.</sub></td>
    <td align="center"><sub><b>Bug hunt.</b> Found, missed and false alarms, each explained.</sub></td>
  </tr>
</table>

#### 3. Keep it

| | |
|---|---|
| **Weak spots** | A wrong answer is saved as the belief behind it: "you think X, but Y". The next quiz aims at exactly those. A right answer clears one. |
| **Review** | Quiz misses become spaced-repetition cards (FSRS). Each card links back to the quiz or lens it came from. |
| **Today** | Each project opens on what to do now: cards due, weak spots, files that changed, the next stop on your path. |
| **Map, Paths, Progress** | See how the repo hangs together, take an ordered tour of it, and see what you have proved and what is fading. |
| **Notes** | Your own notes, pinned to lines in Explore. |

<table>
  <tr>
    <td width="50%"><img alt="Today: a suggested next step, 2 review cards due, weak spots written as beliefs, and the next learning path stop" src="https://raw.githubusercontent.com/k-pulkit/cognitune/main/assets/screenshots/today.png"></td>
    <td width="50%"><img alt="A review card made from a quiz miss, waiting for your answer before you reveal it" src="https://raw.githubusercontent.com/k-pulkit/cognitune/main/assets/screenshots/review.png"></td>
  </tr>
  <tr>
    <td align="center"><sub><b>Today.</b> What to do now, in about 10 minutes.</sub></td>
    <td align="center"><sub><b>Review.</b> Recall first, then reveal and rate.</sub></td>
  </tr>
  <tr>
    <td width="50%"><img alt="The map of the demo repo: files as dots coloured by what you have proved, arrows for imports, most depended on listed at the side" src="https://raw.githubusercontent.com/k-pulkit/cognitune/main/assets/screenshots/map.png"></td>
    <td width="50%"><img alt="Progress: cards for understood, fading, stale and seen, and folders rolled up with coverage bars" src="https://raw.githubusercontent.com/k-pulkit/cognitune/main/assets/screenshots/progress.png"></td>
  </tr>
  <tr>
    <td align="center"><sub><b>Map.</b> Repos and folders, then files. Click a folder to go in.</sub></td>
    <td align="center"><sub><b>Progress.</b> Per repo, folder and file: proved, fading or stale.</sub></td>
  </tr>
</table>

## Use it when

- You joined a team and must find your way in a repo you did not write.
- An agent wrote the code and you must own it. Open **Changes** and read the guide on the diff (or quiz yourself on it).
- You come back to your own code after six months.
- You review a pull request and want to know what it does, not only that it looks fine.

## Why it works

Three findings from learning research decide how the features you switch on behave.

| The finding | What cognitune does about it |
|---|---|
| **Recall beats re-reading** | Quizzes and teach-back are free text. You write the answer; you do not pick it from a list. |
| **Spacing beats cramming** | Misses come back as review cards on a schedule. Progress marks a file *fading* when you stop recalling it. |
| **Answer first, then read** | The tutor hints before it tells. A lens can ask for your own take first. A missed check asks you to try again. |

## Reference

<details>
<summary><b>All features</b></summary>
<br>

| | |
|---|---|
| **Alt** | On a name or on selected code, in Explore and in Changes: your agent explains it in a few sentences and may leave notes on other lines, in other files too, with arrows to step through them. File and line mentions are links. Ask more in the same card. It stays, and goes on being written, while you open other files and pages; Escape, Close or a new Alt ends it. |
| **Alt twice** | A box for any question about the project (also **Ask** in the status bar). The agent looks through the code itself and answers with cards: a title, the lines, what they do, links between them. In Changes it gets the whole diff. Select code first to ask about that piece. Drag the box by its top edge; Escape closes it. |
| **Alt+A in VS Code** | Both of these in the editor itself, with the cognitune extension: **Alt+A** explains the name at the cursor or the selected code, **Alt+A twice** takes your question about it, **Alt+S** asks about the project. Answers, notes and cards are boxes under their lines; unsaved edits and both sides of a diff work too. **Esc** closes them. |
| **Names** | Click a name to light up its uses. **Where used** lists them across the project, **Definition** goes to where it is made, resting on it shows its type and docs. Exact with the language server (Python, TypeScript/JavaScript, YAML; one click installs it), by text without. |
| **Lenses** | See code through one question: *Explain*, *Data flow*, *State over time*, *Failure modes*, *Contracts*, *Concepts*, *The change*, *Trace a run* (a debugger without running: line by line with the variables), *History* (why it is like this, from git), or your own. Tick **My take first** to write your own guess before the lens; it opens with where you differ. On a diff, that becomes **Predict first**. Ask follow-ups at the end; the answers are added to the same lens. A lens shows a banner when its code changes; a refresh rewrites only the parts that are no longer true. Select any text to **revise** just that part with an instruction (with undo); walkthroughs work the same way. In the Library, **Organize** puts new lenses, quizzes, walkthroughs and the rest on topic shelves shared by every tab (quiz, rework, merge or rename a shelf), or view them by code area. Beside any open file, **Related** lists what you made for it. |
| **Guide** | Notes under the lines that matter, inside the code in Explore and inside the diff in Changes. Light, Standard or Thorough; an optional steer; a 3-5 line brief and a reading order on top. Each note has a weight (Attention, Core, Minor). ← and → step from note to note. One guide per selection, kept: it comes back when you pick the same files. Notes move with lines that moved; **Update** asks the model only about the changed parts. Select lines and **Ask about these lines**; ask about one note; **Make a lens** for a longer lesson on the same code. Above 4,000 lines, an agent that can open files reads them itself, and **Refine** narrows the files to your steer. Cited lines (`queue.ts:42`) are links. |
| **Your agent's guide** | The `cognitune-guide` skill lets your coding agent write a guide for code it wrote and save it with `cognitune guide import <file>`. cognitune checks every note against the code and sends a note on a wrong line back. The agent can also list its guides (`guide list`), print one to edit (`guide show <id>`), replace it (`guide import --update <id>`) and delete it (`guide delete <id>`). Install from Settings > Agent skills, the **Agent skills** row in the VS Code sidebar, or `cognitune skills install [--project]`: one install writes it to `.claude/skills` (Claude Code) and `.agents/skills` (Codex, Copilot). Installing a skill also puts `~/.cognitune/bin` on your PATH (one marked block in your shell's startup file; Settings can remove it), so agents run a plain `cognitune`, Copilot included, with no extra flags. Open a new terminal after the first install. |
| **Your agent's lens** | The `cognitune-lens` skill: when you ask your agent how some code works, or it explains something worth keeping, it saves the explanation as a lens with `cognitune lens import <file>`. Every deep dive cites its file and lines, all checked; the lens is marked "by your agent" and works like any other (quiz, refresh, shelves). Also `lens list`, `lens show <id>`, `lens import --update <id>` and `lens delete <id>`. |
| **Your agent's cards** | The `cognitune-cards` skill: a trap, an edge case or a fact you will need again becomes a review card (`cognitune cards import <file>`), with its file and line when there is one. A card you already have (same front, same file) is skipped and reported. |
| **Walkthrough** | The file in reading order (not file order), one block at a time, with a check question on each block before the next. Retry a block you missed. |
| **Tutor** | A Socratic chat over the files. It answers with a question or a hint first and gives a bit more each turn; ask it to just tell you any time. Line references jump the code pane. |
| **Map** | The import graph (TS/JS with tsconfig aliases, Python) at one scope: repos, then folders, then files. Thicker arrows carry more imports; click a folder to go in. A folder of 8 code files or fewer shows its files. |
| **Paths** | An ordered tour of the repo, 6-12 stops, each with the activity that fits. Stops tick off as you do them. |
| **Quizzes** | Free-text questions about behaviour and reasons, not names. Mark each answer *sure* or *guess*. Graded with feedback that names the line and a good answer to compare with. |
| **Teach-back** | Explain the code in your own words. Graded 1-5: what you got right, what you missed, what is wrong. |
| **Practice** | The key logic is cut out of a copy of your file (4 levels). Write it back, with hints, then "check my work". The editor has argument hints, completions and docs on hover from real language servers (Python, TypeScript/JavaScript, YAML), names from the whole repo, and the rest of the repo in its file tree. |
| **Bug hunt** | Realistic bugs are planted in a copy of the file. Click the lines you suspect and say why; see found, missed and false alarms. |
| **Changes** | Two git refs, HEAD vs your working tree, or only what is staged. Split, unified or the whole file. A guide puts its notes inside the diff; then predict, lens, quiz, teach back or ask the tutor about the change itself. It keeps your place: repo, refs, ticked files and the open file. |
| **Review cards** | Spaced repetition (FSRS). Quiz misses become cards on their own; lens concepts and code lines can become cards in one click. |
| **Weak spots** | Wrong answers are saved as the belief behind them. Quiz one weak spot or all of them; a right answer clears one; dismiss one the grader got wrong. |
| **Today** | Due cards, weak spots, files that need a refresh, the next stop on your path, and one suggested 10-minute activity. |
| **Progress** | Rolled up per repo and folder, then per file: *seen*, *understood* (a check passed on the code as it is now), *fading* (no recall for a few weeks), *stale* (the code changed since). Pick a repo, drill into folders, search; table or heatmap. |
| **Library** | Everything made, searchable, newest first, plus a glossary and your margin notes. Every tab (guides, lenses, quizzes, walkthroughs, practice, bug hunts, tutor chats) shares topic shelves: **Organize** sorts new items onto them, or view them by code area. **Code changed** shows what was made from code that changed since. Export a lens or quiz as markdown, or a whole project as JSON. |
| **Around the app** | **Activity** in the status bar shows running jobs with a timer. Back and forward arrows (<kbd>Alt</kbd>+<kbd>←</kbd> / <kbd>→</kbd>) go through the pages you visited. Zoom like VS Code (<kbd>Ctrl</kbd>+<kbd>=</kbd> / <kbd>-</kbd> / <kbd>0</kbd>), and separate sizes for the interface, code and notes in Settings. Help has one section at a time with search. |

Context is what you pick: tick files in the tree, or add extra folders (docs, notes, design files) to a
project as context. Lenses and guides work from what you give them; with Alt, your
agent also looks through the project itself. Long jobs keep running if you leave the page;
the status bar says when they are ready. <kbd>Ctrl</kbd>/<kbd>Cmd</kbd>+<kbd>K</kbd> jumps anywhere; <kbd>?</kbd> lists shortcuts.

</details>

<details>
<summary><b>Model access</b>: Claude Code, Codex, Copilot or the Anthropic API</summary>
<br>

cognitune makes one model call per lens, quiz, grade, practice, tutor turn and so on (about 15 s to 2 min).
Replies are checked against a schema (one retry with the problems listed), and lens, walkthrough and path
replies are cached: the same lens on an unchanged file is free the second time.
It drives a coding CLI you already use, with that CLI's own login, so **cognitune never asks for or
stores a key**. Pick one in Settings; *Auto* takes the first one it finds, in this order:

| Provider | How cognitune runs it | Login |
|---|---|---|
| **Claude Code** (default) | `claude -p`, read-only tools (`Read`, `Grep`, `Glob`) | your Claude Code login |
| **OpenAI Codex** | `codex exec -`, `--sandbox read-only` | `codex login` |
| **GitHub Copilot** | `copilot -p -s`, only the `read` tool (shell and write denied) | your Copilot login, or `COPILOT_GITHUB_TOKEN` / `GH_TOKEN` |
| **Anthropic API** | Messages API; the picked files go in the prompt | `ANTHROPIC_API_KEY` in the environment |

Each CLI runs with the project folder as its working directory. Model per provider is optional
(empty = the CLI's default). Settings lists the models each backend accepts (Codex's own list, the API's models,
Claude Code's aliases, Copilot suggestions with a Test button); any other name can still be typed. Each
backend has its own planning model. Claude Code and Codex enforce each reply's JSON shape; Copilot and the API
key replies are checked after they arrive. `COGNITUNE_AGENT=fake` gives canned answers, to try the UI without a model.

Step-by-step setup: [SETUP.md](SETUP.md).

</details>

<details>
<summary><b>Your files are safe</b>: local only, read-only, bounded storage</summary>
<br>

- cognitune never writes to your folders. Practice works on a copy.
- The server binds to `127.0.0.1` only. There is no login: it is a local, one-person tool.
- Everything it makes lives in `~/.cognitune` (change with `COGNITUNE_HOME`), as plain JSON files, one
  per item. Files, not SQLite: the data is small, you can read and back it up, and there is no native
  module to build.

```
~/.cognitune/
  settings.json  projects.json  jobs.json  prune.json
  projects/<id>/<guides|lenses|quizzes|practice|cards|misconceptions|teachbacks|threads|walks|hunts|paths|notes|shelves>/<id>.json
  projects/<id>/archive/...        "Archive" moves items here
  archive/projects/<id>/           a project you removed from the list
  cache/<hash>.json                saved model replies
```

**It does not keep growing.** Every part that could grow has a limit (Settings > Storage shows the
sizes and has *Clean up now*):

| What | Limit (setting) |
|---|---|
| Archived items and removed projects | deleted after 30 days (`storage.archiveDays`; reopen a removed folder in time and its history comes back) |
| Model reply cache | 50 MB, least recently used goes first (`storage.cacheMB`) |
| Graded attempts per quiz | newest 20, the best one always kept (`storage.maxAttempts`) |
| Card review history, tutor messages, job history | 50 per card, 200 per chat, 100 jobs |
| Temp files left by a crash | removed after an hour |

Cleanup runs at start-up and every 6 hours, and only ever inside the cognitune folder.

</details>

<details>
<summary><b>CLI</b>: run it, and the commands your agent uses</summary>
<br>

```
cognitune [folder] [--port 4711] [--host 127.0.0.1] [--no-open] [--demo]
cognitune guide import <file|-> [--update <id>] [--project <id|folder>]   # save a guide your agent wrote
cognitune guide list | show <id> | delete <id>
cognitune lens import <file|-> [--update <id>] [--project <id|folder>]    # save a lens your agent wrote
cognitune lens list | show <id> | delete <id>
cognitune cards import <file|-> [--project <id|folder>]                   # add your agent's review cards
cognitune status                                                          # the running servers and their projects
cognitune skills [status|install|remove] [--project] [--skill guide|lens|cards]
```

Building from source, tests and the code layout: [CONTRIBUTING.md](CONTRIBUTING.md).

</details>

## License

MIT

<p align="center"><sub>If cognitune helped you understand something, <a href="https://github.com/k-pulkit/cognitune/issues">tell me what you would change</a>.</sub></p>
