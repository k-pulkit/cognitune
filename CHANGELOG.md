# Changelog

## 0.18.2 (2026-12-31)

- The shortcuts in the VS Code editor are now one for each thing: **Alt+A** explains the name or the selected code,
  **Alt+A twice** asks what you want to know about it, and **Alt+S** (new) asks about the project. Before, Alt+A twice
  asked about the project.
- Alt+S works with no file open, as in a new session of VS Code's Agents window: pick the project, type the question, and
  the answer opens on a page of its own with its cards in the code. Before, it said to open a file first.
- In a view of all changes the agent now knows that it is looking at a diff, and gets the change.
- Folders in WSL work when VS Code runs on Windows, also in the Agents window: `\\wsl.localhost\...`, `/home/...` and
  `C:\...` are translated between the window and the server. Before, the folder you picked could be "not a folder".
- An error about a folder says which folder, where cognitune looked for it and what to do. The log (**Show log**) has the
  addresses of the folder, the window and the server.

## 0.18.1 (2026-12-30)

- Alt+A in VS Code works in the git repository of the file, with no question asked, also in a window without a folder
  such as the Agents window. If you have a folder of several repositories open, or used one before, the answer starts in
  the file's repository and can lead into the others. Only for a file in no repository does a list ask for the project.
- The agent behind Alt and Alt+A starts from a short list of the files that probably matter for your question, found by
  a quick filter, and picks from there. Each follow-up question filters again and adds the files it needs.
- New command **cognitune: Open a project…**: pick any project from a list, whatever folder is open. The other
  commands show that list too when no folder is open; before, they opened the start page.
- Fixed: two X buttons on an answer in the Agents window, and sometimes two **Ask more** buttons.
- Where the Agents window does not show answers in the code, Alt+A now says so and offers to turn on VS Code's
  experimental setting for it.

## 0.18.0 (2026-12-30)

- **Alt+A in the VS Code editor.** Put the cursor on a name, or select code, and press Alt+A: your agent explains it in
  a box under the line, with notes on the other lines that matter, in other files too. Press Alt+A twice to ask about
  the project: each part of the answer sits under the code it is about. Ask more in the box. It works with unsaved
  edits and on both sides of any diff, and stays until Escape or the next Alt+A. The keys can be changed in Keyboard
  Shortcuts.
- Links to files in folders with round brackets in their name, such as `app/(shop)/page.tsx`, work.
- Clicking a name in a long file no longer freezes the page: code is coloured once, not again on every click. Answers in
  the code appear faster too, and a long comment keeps its colour around them.
- An Alt answer stays open, and goes on being written, while you look at another page. Escape, Close or a new Alt answer
  ends it.
- An answer that was cut off (the server stopped, the connection broke) says so instead of looking finished.
- With an Alt answer and the Alt twice box both open, Escape closes one at a time, the answer first.
- With the Anthropic API as the agent, an answer says when it was not sent enough code, instead of guessing at files it
  cannot open.
- When the agent says something, looks at files and then goes on, the next part starts a new paragraph. Before, the two
  ran together, and a card or note right after could be lost.
- Alt works again on the same name after an answer that failed.
- Help, `cognitune --help` and the pages on GitHub, npm and the Marketplace start with Alt and Alt twice, then guides,
  then lenses.

## 0.17.2 (2026-12-30)

- Select a piece of code and press Alt: the agent explains that piece. With Alt twice, the question is about it. The
  code stays marked while the answer is open.
- Drag the Alt twice box by the grip on its top edge; it stays where you leave it. A double click puts it back.
- An Alt answer stays open when you click in the code or open another file; Escape closes it.
- Alt twice: a click beside the bar moves it to the corner instead of closing it; Escape closes it.

## 0.17.1 (2026-12-29)

- Notes in an Alt answer land on their lines, as links, also when the agent writes them in backticks, bold or a list.

## 0.17.0 (2026-12-29)

- Line references in an answer to Alt (`file.py:53`, "line 53") are links that show the line, like those in answers to
  Alt twice.
- A follow-up question to an Alt answer adds its own notes in the code, next to the ones already there. Notes can be on
  any line of the file, and in other files. Arrows on the notes step through them.
- An Alt answer stays when you follow a link or scroll away from it: it waits in the corner of the code, with a way back.
- For Alt and Alt twice, the agent now decides how far to look and how many notes or cards to leave, instead of fixed
  limits: it follows the code across files and keeps the places that matter. In Changes it gets the whole diff.
- Changes: a jump to a line in another file lands on it, also when the colours of that file load after the jump.
- In both, a file's own name is a link even when other files share it, and the same link works again after you scroll away.

## 0.16.3 (2026-12-28)

- The card with a name's type and docs stays open when you move the pointer onto it, so you can read, scroll and select
  in it. It closes shortly after the pointer leaves.
- Answers to Alt twice that sit in the code say which agent wrote them, like the answers to Alt.

## 0.16.2 (2026-12-28)

- Today: a long file path wraps inside its card, so it no longer runs under the Start button.
- Library: "code changed" sits with a card's other badges, and the file path stops before the buttons in the corner.

## 0.16.1 (2026-12-25)

- The theme and zoom buttons in the status bar keep their width when their value changes, so nothing next to them moves.

## 0.16.0 (2026-12-24)

- Reading help in Explore and Changes. Click a name to light up every use in the code shown, list its uses in the whole
  project, and go to its definition. Rest on a name for its type and docs from the language server.
- Press Alt on a name and your agent explains it, with a few short notes on nearby lines. Press Alt twice to ask about
  the whole project: the answer is a set of cards that open their code and point at each other. Works with Claude Code,
  Codex, Copilot or an API key. The agent starts at the first question and stops after 5 unused minutes; nothing is saved.
- In Changes, those questions come with the diff, so "what does this change do?" is answered from it.
- Answers go in their own card (In pane) or under the lines they are about (In code), in Explore and in the diff.
- Pictures in lessons, notes and answers are shown as links and never loaded by themselves, so text a model wrote
  cannot send anything out through an image address.
- Settings > Model: the order Auto tries the agents in, and a separate order for the reading helper. If the helper's
  first agent fails, the next one answers.

## 0.15.0 (2026-12-24)

- In VS Code, the panel now matches your colour theme: background, text, borders, diagrams and the theme's own syntax
  colours, and it follows when you switch themes. Settings > Appearance > Theme has "VS Code" (the default there),
  System, Light and Dark. A theme whose file cannot be read (some remote setups, old .tmTheme themes) keeps the
  built-in code colours. In the browser nothing changes.

## 0.14.3 (2026-12-15)

- README and Marketplace page reorganized in the same order: what a new install shows, then your coding agent
  writing into cognitune, then the features you switch on later. A real Claude Code run now shows an agent changing
  code and saving a guide on its own diff, with that guide in Changes and in Explore.
- Every screenshot is in light mode, including a retaken VS Code lens panel and progress notification.
- Build, test and code-layout notes moved to CONTRIBUTING.md.

## 0.14.2 (2026-12-15)

- npm and VS Code Marketplace pages: the descriptions, keywords and the extension's README now lead with lenses,
  guides and your coding agent writing them. Quizzes, the tutor, practice and review are described as features you
  switch on, and the right-click menu, sidebar and commands tables match what a new install shows.

## 0.14.1 (2026-12-15)

- README: every picture retaken from the demo repo with real model output. The feature section opens with what a
  new install shows (guides, lenses, Changes, Library), then a real coding-agent run saving a lens through the
  skill, then Settings > Features for the rest.

## 0.14.0 (2026-12-15)

- **Lens and guides first**: a new install shows Explore, lenses, guides, Changes and Library, and nothing else.
  Review cards, quizzes, practice, teach-back, tutor, walk-throughs, bug hunts, paths, Map, Today, Progress and
  notes are switched on one by one in the new Settings > Features, or all at once with the "Everything" preset.
  A switch only changes what shows: your data is kept, the API and agent commands keep working, and an old link
  to a switched-off page says so and links to the switch. If you already have quizzes, cards or other data, the
  features that hold it stay on after the update. A project opens on Explore when Today is off.
- **Library is one list**: All lists every lens and guide (plus the kinds of the features you switched on),
  newest first, with search; each kind keeps its own tab. A Refresh button loads what was added since the page
  opened, such as a lens your coding agent imported.
- **Explore's tree has "ticked only"**, as Changes has: the tree cut down to the ticked files.
- **VS Code follows the switches**: the sidebar and the right-click menu offer only the activities that are on,
  and the cards skill shows in Settings > Agent skills only with Review on (or while it is installed).

## 0.13.2 (2026-12-14)

- **Refresh shows what it did**: the model list's refresh says "refreshing…" ("asking Copilot…" on the Copilot
  tab) while it runs, then "updated" with how many models are new or gone, or why it failed. The fetched line
  now gives the time, so a refresh that worked changes it.
- **Settings shows the running version** at the bottom, so an older cognitune left running by another VS Code
  window is easy to spot.

## 0.13.1 (2026-12-14)

- **Copilot's model list comes from Copilot**: cognitune asks Copilot for the ids its `--model` takes, as JSON
  grouped by provider, trying up to 3 times; the picker shows them under provider headings. It found 14 working
  models the built-in list lacked. If Copilot does not answer with a list, the built-in list shows, with why.
- **Model lists are kept until you press refresh**: Codex's, the API's and Copilot's lists are saved in the
  cognitune home folder, so a restart does not fetch them again. The picker says when a list was fetched.
- **Your agent runs a plain `cognitune`**: installing a skill adds cognitune's launcher folder to your PATH, with
  one marked block in your shell's startup file (`~/.zshrc` for zsh). Settings > Agent skills shows whether it
  is found and can remove it. An agent that may only run commands inside its own folders, such as Copilot
  with nobody to approve, now runs it without extra flags.
- **The skills send their JSON on stdin**, so an agent writes no file outside the project, and they check
  `command -v cognitune` first, with the launcher's full path as the fallback.

## 0.13.0 (2026-12-13)

- **Your agent writes lenses and cards too**: two new skills next to `cognitune-guide`, each installed on its
  own. `cognitune-lens` saves an explanation your coding agent gave you as a lens (`cognitune lens import`,
  plus `lens list`, `show`, `--update` and `delete`); every deep dive cites its lines, all checked, and the
  lens is marked "by your agent". `cognitune-cards` adds review cards for traps and facts worth keeping
  (`cognitune cards import`); a card you already have is skipped and reported.
- **Settings > Agent skills** lists each skill on its own row, for you and for this project, with
  **Install all**. `cognitune skills` takes `--skill guide|lens|cards` (none means all); the VS Code
  sidebar's Agent skills row names each skill.
- **Your agent finds the running cognitune**: each server lists itself while it runs, and `cognitune guide|lens|
  cards` use the server the launcher names, else another running one that has the folder open. `cognitune status`
  lists the running servers with their ports and projects; the skills tell the agent to use it instead of
  looking for ports.
- **Imports check cited lines against the whole file**: a line past 400 KB is no longer refused, and a binary
  file is refused by name.
- **Changes: ticked only**: a toggle above the file list hides the files you have not ticked (the count and
  +/- totals follow), and shows them again. It appears once a file is unticked and is remembered per project.
- **The guide skill** tells the agent to order a guide across files along the flow: entry point first, then
  each file in the order a call reaches it.
- **A project opened through a symlinked folder**: `cognitune guide import` no longer calls its git repo
  "outside the project".

## 0.12.6 (2026-12-13)

Everything listed under 0.12.5, which was never published (its release run failed), plus:

- **A CLI that exits without reading its input** no longer leaves an unhandled `EPIPE` error; its exit code and
  error text are reported as before.

## 0.12.5 (2026-12-13, not published)

- **Model pickers**: each model field in Settings > Model lists what its backend accepts: Codex's own list
  (`codex debug models`), the API key's models, Claude Code's aliases, and suggestions for Copilot, which has no
  list command. Any other name can still be typed, with a hint when it is not in the list. Refresh fetches a list
  again; Test sends one tiny Copilot request to check a name and shows Copilot's own error.
- **Copilot's model list**: every id checked against Copilot itself; adds Copilot Fusion (`fusion`) and the
  retiring models, labelled as such.
- **Agent skills table**: the install status shows on every agent's row, and Install / Remove sit in an
  "All three agents" row, since one install serves Claude Code, Codex and Copilot.
- **A tab per backend**: Settings > Model shows each backend's command, writer model and planning model in its
  own tab, opening on the one in use. Plan first, Structured replies and Timeout sit under All backends.
- **Planning models for Codex and Copilot**: plan calls go to `agent.codexPlanModel` / `agent.copilotPlanModel`
  when set (empty = the writer plans too).
- **Codex structured replies**: with Structured replies on, Codex returns each reply in its required shape
  (`codex exec --output-schema`, the schema made strict). A schema Codex refuses falls back to a checked reply.

## 0.12.4 (2026-12-13)

- **Every repo shows in a folder of repos**: opening a folder that is not a git repo but holds several now lists
  each repo through its own git, so its .gitignore holds. Before, one repo's `.claude/worktrees` copies could fill
  the 20,000-file limit and hide every repo after it. A tree that still reaches the limit now says so.
- **Copilot model suggestions**: Settings > Model offers common Copilot model ids for the Copilot model field;
  you can still type any other.

## 0.12.3 (2026-12-13)

- **README**: the Guide, your agent's guide, Library and Around the app rows, the `guide` and `skills` commands,
  and new screenshots of a guide in Explore, a guide inside the diff in Changes, the Library's shelves and
  Settings > Agent skills.

## 0.12.2 (2026-12-13)

- **Codex and Copilot can write guides too**: installing the cognitune-guide skill now also writes it to
  `.agents/skills` (for you or for the project), where Codex and Copilot look for skills. A skill installed
  before shows as out of date: Update adds the new copy. Remove moves both copies to the archive.
  Copilot asks once before it runs the cognitune command, which lives outside the project: approve it, or
  start Copilot with `--add-dir ~/.cognitune/bin`.

## 0.12.1 (2026-12-11)

- **Agents can change and remove their guides**: `cognitune guide list` shows the project's guides,
  `guide show <id>` prints one in the shape `guide import` takes, `guide import --update <id>` replaces that guide
  even after its code changed (its lens, shelf and your questions move to the new one), and `guide delete <id>`
  moves it to the archive. The cognitune-guide skill says when to use each.
- The cli and its commands read options with Node's own parser; an unknown option is named and exits 2.

## 0.12.0 (2026-12-11)

- **Your coding agent can write guides**: Claude Code writes the notes itself for code it just wrote, with its own
  reasons, and saves them with `cognitune guide import` (stdin JSON, the same shape the model's guides use). Every
  note is checked against the code; a note on a line that is not there comes back with the reason, and nothing is
  saved until all fit. No model call on cognitune's side.
- **Agent skills**: install the `cognitune-guide` skill for you or for one project from Settings, from the new
  Agent skills row (and the ··· menu) in the VS Code sidebar, or with `cognitune skills install [--project]`. It
  needs no Node install and shows an update dot when cognitune is newer. A one-time hint under your first guide
  points to it.
- **Agent imports hold up**: the skill saves the guide to a file before importing, so a failed import can be
  run again; it calls `~/.cognitune/bin/cognitune`, a launcher each server start rewrites with its own binary and
  port, so VS Code and cognitune updates or another port do not break it; a dropped WSL connection is retried; a
  folder inside two open projects asks which one by the names you see (`--project`), and the output names the
  project it saved in. A diff guide works in a project rooted above its repo (a workspace): the diff is taken in
  the git repo that holds the agent's folder, and rejected notes name files the way the agent wrote them.
- **Settings in sections** with bookmarks on the left (Model, Agent skills, Appearance, Quizzes and review, Code
  help, Storage, Recent model calls); the one you are reading is marked, and Save stays in view while there are
  unsaved changes. The Agent skills card is one line with one button once set up; Details shows each agent and
  scope.
- **Code changed filter in the Library**: every tab with items made from code that changed since (lenses, guides,
  quizzes, teach-backs, walkthroughs, bug hunts) gets a "Code changed" button. It shows only those, marked, with
  a remove button on each; open one to refresh or update it.
- **Library lists newest first** in every shelf and in each code area.
- **Faster Library with many items**: the "Code changed" marks read and hash each file once per page load, and
  take each diff once. Removed agent skills get their own row in Settings > Storage and are cleaned up after the
  archive keep time like other archived items.

## 0.11.1 (2026-12-11)

- **Guide notes look calmer**: each note is a flat tinted card with a weight dot, without the colored left bar. The
  note you are on lifts with a thin blue border and a soft shadow, and keeps its own color. Clicking a note makes
  it the current one, so ← and → in the reading order go on from there.
- **Fewer tools above the code**: the toolbar over a file shows the file name, Related and «. « opens the rest
  (notes on or off, fold all, changes or whole file, split or unified, open in the editor, card); » folds them
  away again, and the choice is remembered.

## 0.11.0 (2026-12-11)

New:

- **Text sizes**: 100% now looks like VS Code (the app draws 1.1x larger than before). Settings has Interface
  size, Code size and Notes and reading size; code and notes are set in pixels at 100% and still follow zoom. In VS
  Code, code starts at your editor's font size. Zoom moves in 1% steps from 90% to 110% and 5% steps outside, from
  50% to 200%.
- **Back and forward**: arrows in the status bar (and Alt+← / Alt+→) go through the pages you visited and the
  files you opened in Explore and Changes. The list survives a reload of the panel.
- **Guides in Related**: Related above a file lists the guides that cover it, with how many notes are there.
- **Step through notes**: ← and → beside the reading order go from note to note, with "3 of 12".
- **Help, rewritten**: one section at a time with previous and next, search that lists matching sections, a
  shortcut table, and text that covers guides, refine, text sizes and finding your way back.

Fixes:

- **A guide opened from the Library shows that guide**: links carry the guide's id, so it shows even when only some
  of its files can be ticked. A diff guide whose change was committed since (a "HEAD vs Staged" guide, say) opens
  in Explore over all its files, with notes found by their text. Files deep in a big project that the file tree
  leaves out are ticked anyway.
- **Code links open the line they name**: a link in a note or brief goes to that line (or to a note within two
  lines of it), and on Changes switches to the whole file so lines outside the changed parts show.
- Dragging a pane edge or the Map now moves with the mouse at any zoom; popovers, editor completion boxes and
  dialogs keep their place and size when zoomed.
- Reading-order rows put the file under the title, so a long file name no longer squeezes the title.
- The Activity list in the status bar uses compact menu-sized text.

## 0.10.0 (2026-12-11)

New:

- **Guides on big selections**: above 4,000 lines, an agent that can open files itself (Claude Code, Codex,
  Copilot) gets a list of the ticked files and reads what it needs, up to 50 files and 40,000 lines. The same
  happens when the code fits in lines but not in the prompt's size limit. Questions on such a guide work the same
  way. The Guide tab says how many files got no notes.
- **Refine the selection for a steer**: with a steer typed and several files ticked, "Refine the N files for this
  steer" asks the model which files matter, with a reason for each. Untick any, then "Use these files" ticks only
  those and keeps your steer.

Fixes:

- **No lost changes during a model call**: moving an item to another shelf (or another save) while a revise,
  follow-up, grade, review, tutor reply, walkthrough check or bug-hunt grade was running was undone when the call
  finished. Changes now land on the item as it is saved then.
- **A corrupt data file is kept**: a file that is not valid JSON is moved aside as `<name>.corrupt-<time>` and a
  warning is logged, instead of being overwritten by the next save.
- **The local server only accepts JSON POSTs**, so a page on another site cannot start jobs or change data.
- **Right status codes**: a missing model CLI is no longer reported as "not found", and mistakes in a request are a
  400, not a 500. Missing items read "<thing> not found" everywhere.
- Selecting lines that end on a blank line keeps that line; closing the Ask or Revise box clears its draft.
- Codex and Copilot calls no longer leave a temp folder behind.
- The Library's empty tabs say "Nothing made for this file yet" when a file filter is on.

Inside: the server's service and route files are split by area, the web app shares one selection popover, one
dismiss hook, one job timer and one progress block, and lens sizes per depth live in one table.

## 0.9.0 (2026-12-10)

New:

- **Guide in Explore**: guide notes now also sit between the lines of an open file, not only in a diff.
- **Ask about the code**: select lines while reading a guide and click "Ask about these lines". The answer
  becomes a note under those lines, marked "you asked", and can link to code in other files. "Ask about
  this" under any note adds a question to that note's thread; a thread with two or more answers folds to
  its first one. Update and Make again keep your questions.
- **Shape the guide**: choose Light, Standard or Thorough, steer it in your own words, and read a 3-5
  sentence brief first. The Guide tab also lists the files in review order and the notes in reading order,
  filters by weight, and says when the code changed since the guide was made.
- **Guides follow the code**: notes move with lines that moved, and Update asks the model only about the
  files that changed.
- **Make a lens from a guide**: a longer lesson on the same code, linked both ways.
- **Guides in the Library**: a Guides tab with shelves. A guide's lens is shelved and deleted with it.
- **Cited lines are links**: a file and line in a guide's brief, notes or answers (`app.ts:42`) opens that
  place: the nearest note, the file, or the editor for a file the guide does not cover.
- **Activity opens guides**: a guide or a question in the Activity list now opens the guide.
- Help has a section on Guide.

Fixes:

- The Guide pane fits narrow windows, and its brief uses the pane's text size.
- The "Asking your question" progress box matches the theme and no longer covers the status bar.

## 0.8.0 (2026-12-09)

New:

- **Guide: notes from the agent inside the diff.** In Changes, the new Guide tile (after Lens) reads the
  ticked files once and puts short notes under the lines that matter, like comments on a code review. Notes
  that depend on each other link to each other; a link opens the other note, in another file if needed.
- **Notes show how much they matter**: each note has a weight with its own colour (Attention: check this;
  Core: the main logic; Minor: safe to skim), a one-line title and up to two flags such as `api` or `error`.
  Minor notes start folded. A click folds or unfolds a note, "Fold all" and "Unfold all" sit in the diff
  header, and the folds are remembered for each guide.
- **One guide per selection, kept**: a guide is saved for exactly the code it was made for, so it comes back
  when you open the same commits or the same uncommitted changes again. "Make again" replaces it. The file
  tree shows how many notes each file has, coloured by its most important note.
- **Notes has its own button**: your own notes on a file moved from the tile grid to a wide button below it.

Fixes:

- A blank line in a diff no longer shifts the line numbers after it when git is set to strip the space in
  front of blank lines (`diff.suppressBlankEmpty`).

## 0.7.3 (2026-12-09)

Fixes:

- **The VS Code panel no longer reloads while its server is still there**: the extension reloaded the panel
  whenever two health checks failed, also when the server was only busy or a connection was dropped (common
  on WSL). It now tries a failed check again, leaves the panel alone while its own server process runs, and
  reloads only when a different server answers afterwards.
- **The full file name on hover**: in Changes and Explore, a file name that is cut short in the header shows
  in full when you hover over it.

## 0.7.2 (2026-12-09)

Fixes:

- **A broken page says so**: a page that fails while drawing shows the error and a Reload button inside the
  usual layout. Uncaught errors in the page go to the server log (in VS Code: Output > cognitune), so a blank
  or broken panel leaves a trace. The VS Code extension also logs each time it reloads the panel, and why.
- **A renamed file shows its real changes**: in Changes, a file that was renamed and edited showed up as a
  whole new file, every line added. It now shows only the lines that changed.
- **Dropped connections are retried**: when a request never reaches the server, the web app sends it again
  (up to three more times, over about two seconds) instead of failing. This covers WSL setups where the
  Windows side drops connections to the port in short bursts.

## 0.7.1 (2026-12-09)

New:

- **Structured replies** (Settings > Model, on by default): with the Claude CLI, every model reply uses its
  `--json-schema` structured output, so it cannot come back in the wrong shape. Other model tools get the same
  shape in the prompt, checked as before. About a second slower per call.
- **Whole file in Changes**: a Changes / Whole file switch next to Split / Unified shows every line of the open
  file side by side, with the changes marked. The choice is kept like the rest of the page.

Fixes:

- Fewer slow second calls: a reply with a small slip (a number as text, "Right" for "right", a field in two
  parts where one text was asked, one bad optional field) is now fixed or trimmed and used, instead of asking the model
  again. One such retry cost about 30 s on a lens.
- Code colours in Explore, Changes and lesson code blocks now match the practice editor (One Light and One Dark
  instead of Solarized Light and Dark+), which reads much clearer in light mode.
- Lens links: a bare line number in a lens step (`:111`) opened the last file named before it, not the step's
  own file. Lenses now ask the model to name the file in every citation, and a bare line in a step means the
  step's file.
- Changes colours each side of a diff from the whole file, so a change inside a docstring or a long string no
  longer turns the rest of the diff into a string. Long lines wrap at spaces, not in the middle of a word.

- VS Code: the panel no longer jumps back to an older page (often Review) every so often. Building the repo's
  name list for completions kept the server busy for a few seconds; the extension's quick health check took
  that for a crash, restarted the server and reloaded the panel at the page the last command opened. Now a
  missed check is asked again with a longer wait, a reload comes back to the page you are on, and the name list
  is rebuilt at most once a minute.

## 0.7.0 (2026-12-07)

New:

- **Name completions from the whole repo** in the practice editor, the teach-back box and the bug-hunt reasons.
  Type `state.` for the attributes seen after `state` anywhere in the repo, or start a name for the functions,
  classes and variables it uses. Names in the file you are editing come first. In a practice, the original
  versions of the files with holes are left out, so completion never hands you a hole's answer. In the
  teach-back and bug-hunt boxes ordinary words do not open the list; Ctrl+Space shows every name.
- **Python help in the practice editor** from a real language server (Pyright): argument hints with types,
  defaults and the docstring as you type inside `f(`, docs on hover, typed completions, and F12 to go to a
  definition (in the repo, or in a library inside the project's `.venv`). Each repo in a folder of repos uses
  its own `.venv`. The chip in the editor header installs Pyright into `~/.cognitune/lsp` with one click
  (about 34 MB), or uses `pyright-langserver` from PATH or a command in Settings. Until it is ready, completions
  use names from the repo. A keyboard button lists the editor shortcuts.
- **TypeScript and JavaScript help** the same way (`typescript-language-server`, about 26 MB): argument hints
  and docs from JSDoc and types, using the project's own `typescript` when it has one.
- **YAML help** (`yaml-language-server`, about 21 MB): key completions and docs on hover from JSON schemas.
  Well-known files (GitHub workflows, docker-compose, Kubernetes...) match SchemaStore on their own; the
  Schemas button in the editor header maps the project's own schemas to its files by glob.
- **The rest of the repo in the practice tree**: under the practice's own files, a Repo section lets you open any
  file read-only to read around the code. A practice file opens your copy.
- **Changes keeps your place**: the repo, From and To (for each repo), the ticked files, the open file and the
  Split or Unified view stay as you left them when you go to another page and come back, while the tab or panel
  is open.

## 0.6.1 (2026-12-06)

Fixes:

- VS Code: the panel no longer stays blank after the server under it goes away. With several windows open, the
  server belongs to the window that started it; when that window reloads (a VS Code update reloads every window)
  or swaps in a newer server, the other windows' panels showed a dead page until you closed them. The extension
  now notices: it starts a server again and reloads the panel, and a panel whose app never came up is reloaded
  the next time you open it.

## 0.6.0 (2026-12-06)

New:

- **Shelves on every Library tab**: quizzes, teach-backs, walkthroughs, practice, bug hunts and tutor chats get the
  same Organize, Shelves and By code area views as lenses. One set of topic shelves serves every tab, so a topic
  like "Retry and backoff" holds its lenses, quizzes and walkthroughs. A quiz made from a lens starts on the
  lens's shelf. Every tile has a move button: put it on a shelf yourself, or ask the agent with a steer. Rework,
  merge and remove act on everything on the shelf, and a shelf quiz uses the files of everything on it.
- **Zoom the whole app**, like Ctrl+/- in VS Code: Ctrl+= in, Ctrl+- out, Ctrl+0 back to 100%, or the "− 100% +"
  control in the status bar. It scales text, spacing and code together and is remembered. Inside VS Code the
  keys zoom the cognitune panel, not the whole window.

Fixes:

- VS Code: an older cognitune already running on the port (another window still on the old extension, or an old
  `npx cognitune`) no longer quietly serves the old app. The extension asks once: restart it with the new
  version, or keep using it. `/api/health` now reports the server's version.
- Activity: a finished re-shelve opens the item it moved (a quiz, a walkthrough...), not the lens page; Organize
  has no link, since it moves many items.
- Lens: Refresh and Rework say when they will clear Undo for parts you revised.
- A lens's "The idea in one sentence" is the same size as the rest of the text.
- **Shorter, tighter lenses.** Lenses ran two to three times longer than meant: an overview took 8-9 minutes to
  read, a standard lens about 16. Each depth now has a word budget for the whole page (overview about 500 words,
  standard about 1,200, deep about 2,500), with fewer steps (3, 4-6, 6-8). Deep now means more of the code
  covered, not longer paragraphs.
- Each point is said once: the summary only adds to the one-sentence idea (and is left out when the answer table
  says it), the intuition is one small example or one diagram instead of both, and terms are defined once, in
  the term cards (at least 3), not again in the steps. Every paragraph about specific code still cites its lines. Pitfalls and check questions appear only where they are real, on at most half the steps, and
  not in an overview. A list of filler phrases is ruled out.
- The server holds the shape when a model overshoots: extra steps, terms, gotchas and side notes are cut to the
  depth's limits, and summary sentences that repeat the one-sentence idea are dropped.
- The same rules for the rest: walkthroughs have 4-8 blocks of about 80 words with a short example only where it
  helps; quiz questions stay under about 35 words; grading feedback and model answers are 1-2 sentences;
  teach-back lists hold at most 4 points; tutor replies are 2-4 sentences; follow-up answers are about 120 words.

## 0.5.0 (2026-11-27)

New:

- **Revise one part of a lens**: select any text and a Revise button appears. Say what to change; only that part
  (the idea, the summary, the answer, the intuition, the terms, one step, the gotchas) is rewritten, with the rest
  of the lens as context. Undo takes it back. Walkthrough blocks work the same way; their check question stays.
- **Refresh and rework change only what needs it**: a planner reads the current lens, the code and your steer,
  and rewrites only the parts that are no longer true or that the steer is about. Follow-ups are kept, and the
  lens says what was rewritten. A new depth still writes the whole lens again.
- **Library shelves**: new lenses land on Unshelved; **Organize** asks the agent to put only those on topic
  shelves, so shelves you have do not shift. Quiz, rework, merge, rename or remove a shelf. **By code area**
  groups lenses by folder instead, with no model. On a lens, move it to a shelf by hand, or ask the agent with a
  steer that weighs more than the content.
- **Related** beside an open file in Explore and Changes: what you made for that file (lenses, quizzes, walks,
  cards...), and a Library button that shows all of it, filtered to that file.
- Changes: a **Staged only** option shows just what `git commit` would take.
- File trees: expand all and collapse all (only the folders with ticked files, when something is ticked), and a
  refresh button that picks up new files without leaving the page.

## 0.4.2 (2026-11-20)

Fixes:

- Code reads like it does in VS Code: the bundled JetBrains Mono is used first (it used to fall back to whatever
  monospace font was installed, often Cascadia Code), at 13.5px with 18px lines in the file pane, the diff, lens
  snippets and the practice editor. The diff had 24px lines.
- In VS Code, the Changes page has an "open in editor" button that opens the file at its first changed line.

## 0.4.1 (2026-11-20)

New:

- **Activity** in the status bar: the running job's name and timer ("Rework · <lens title> · 12s"); click it for
  this project's running and recent jobs, how long each took, and a link to the result. The VS Code status bar
  shows the job's name too.
- Pages pick up their job again: leave a lens, quiz, tutor, walkthrough, bug hunt or practice while it works and
  come back, and the progress shows with the real elapsed time; a rework opens the new lens when it is done.

Fixes:

- Code links in short text (Also noticed, gotchas, check questions) sat in centred boxes on their own lines; they
  are inline now, and a long path shows as its file name with the full path on hover.

## 0.4.0 (2026-11-20)

Lenses that are easier to follow, and that you can steer.

New:

- **Clickable code citations in every lens**, old ones included: `file.sql:58`, a bare `:148-169` after a file is
  named, "lines 65-79" inside a step, and file names open the file in the side pane with the range highlighted.
  In VS Code, Ctrl/Cmd+click opens it in the editor.
- **Answer first.** For "can we / should we / which" questions a lens opens with **The answer**: a short table of
  options and when each holds.
- **Parts.** Steps are grouped under 2-4 headings that follow your question, with an outline at the top of the
  walkthrough.
- **Also noticed.** True but off-topic findings (a stale comment, a risk elsewhere) fold away at the end instead of
  becoming steps.
- **Steer.** An optional instruction when you make a lens ("focus on X, skip Y, use a table"), kept when the lens is
  refreshed.
- **Rework** on any lens: write it again with a new steer and/or depth. The new lens replaces the old one.

Changed:

- Lenses and walkthroughs follow plain-explanation rules: full sentences, one idea at a time, a concrete example
  before the rule, terms defined at first use, no invented labels, side cases left out.
- Fewer, roomier steps: Deep has 7-9 (was 11-15), Standard 5-7 (was 6-9).
- The markdown export includes the answer, the part headings and the "Also noticed" list.

## 0.3.8 (2026-11-19)

Release check, no feature changes:

- The Marketplace publish runs in its own release job, in the `production` environment that its trusted
  publishing policy requires.

## 0.3.7 (2026-11-19)

Release check, no feature changes:

- The VS Code extension now publishes to the Marketplace from the release workflow (trusted publishing),
  on the same tag as npm.

## 0.3.6 (2026-11-19)

New: **cognitune for VS Code** (`k-pulkit.cognitune`, also attached to each GitHub Release as a `.vsix`).

- Right-click files, a folder or the editor: **cognitune > Explain, Data flow, Failure modes, More lenses,
  Quiz me, Ask the tutor, Teach it back, Walk me through, Bug hunt, Practice**. It starts right away on
  those files, shows progress in a notification and opens the result in a panel beside your code.
- A cognitune sidebar (activity bar icon) with Today, Explain / Quiz me on this file, Quiz me on
  uncommitted changes and Review cards; "Quiz me on uncommitted changes" also sits in the Source Control
  title bar.
- A status bar item: server off / starting / ready, running jobs with a timer, and cards due.
- Commands: Open, Stop server, Restart server. The extension reuses a cognitune server already running on
  its port (`cognitune.port`, default 4711), else starts the one bundled inside it with VS Code's own Node.
- In the panel, "open in editor" on a file opens it in VS Code at that line.

The web app gets `?open=`, `?pick=` and `?repo=` on Explore and Changes for the extension; `npx cognitune`
works as before.

## 0.3.5 (2026-11-18)

Fixes:

- Lens diagrams: "click to enlarge" opened an empty box. The enlarged diagram is now sized from the
  diagram itself, up to 1.6x its size on the page, and fits the window.

## 0.3.4 (2026-11-18)

Fixes:

- Model calls no longer fill your own session lists. Claude Code, Codex and Copilot used to start
  in the project folder, so every lens, quiz and tutor turn showed up in that folder's
  `claude --resume` list. They now run from `~/.cognitune/agent` with the project as a readable
  folder, and Claude Code runs with session saving off.

## 0.3.3 (2026-11-18)

Fixes:

- Split diff: the column divider ran through hunk headers ("@@ -40,10 +42,11 @@ export class
  Queue<T> {"); headers now span both columns above the divider.

## 0.3.2 (2026-11-18)

Map:

- All nodes are circles: a folder has a ring and its file count, a file is a small dot.
- A calmer layout: spacing leaves room for each label, and arrowheads keep a fixed size however
  thick the arrow.
- Text keeps its real size: the map draws 1:1 in pixels, so a small graph is no longer blown up, and
  labels stay readable when a big one is shrunk to fit.
- Drag a dot to move it; + / - / fit buttons (fit also puts dragged dots back).
- Click a file to read its code in a pane beside the map; Ctrl/Cmd+click opens it in Explore.

## 0.3.1 (2026-11-18)

New:

- **Progress rolls up by repo and folder.** At a folder of many repos, each repo is one row with a
  coverage bar; click to go into its folders, then files. A scope bar (breadcrumb with a repo picker)
  narrows the cards, table and heatmap, and search filters the touched files in it. The scope lives
  in the address, so it can be bookmarked. Untouched rows fold into one "show N untouched" line.
- **Map shows repos and folders, not ~2,000 files.** Nodes are repos, then folders, then files at
  the current scope; a folder of 8 code files or fewer shows its files. Imports between two folders
  are one arrow, thicker for more imports, so a Python package's `__init__.py` no longer looks like a
  hub. Click a folder to go in. The layout runs off the main thread behind a placeholder map, and the
  server keeps the graph until you press Refresh (it used to rebuild every minute).
- README: a banner, the Read / Prove / Keep loop, and screenshots cropped to be readable.

Fixes:

- Tutor links dropped the word between two ranges: "lines 41-48 and 58-60" showed as "41-4858-60".
- The Today page's path card said "Do this stop"; it now names the activity ("Start the lens"),
  like the Paths page.
- The Library's tab strip stretches to fill its row instead of ending in an empty block.

## 0.3.0 (2026-11-18)

New:

- **Lens follow-ups.** "Ask more about this" at the end of a lens adds the answer to the same
  lens instead of making a new one. Ticked files can come along as extra context; new terms and
  gotchas join the lens's lists, and the markdown export includes the follow-ups.
- **Weak spots page.** A Weak spots tab in the Library: quiz yourself on one weak spot, or
  dismiss one the grader got wrong. Today links to it.
- **Walk "Try again".** A block you didn't get right can be answered again; a right answer
  clears its weak spot.
- **Jobs in the status bar.** Running jobs show at the bottom of the window, and a job that
  finishes after you left its page shows a "ready · open" link.
- **Tutor chat** is restyled as chat bubbles with timestamps, and "line 42" / "lines 64-71" in a
  hint jump the code pane to those lines.
- Teach-back and the tutor, started from the Changes page, now see the diff (only lens and quiz
  did before). The tutor sees it on every turn.
- A review card links back to the lens or quiz it came from.
- `.claude` folders show in the Explore file tree, so session notes can be ticked as context.

Fixes:

- The tutor's replies rendered at 17px next to 14px user messages: the serif reading-font rule
  out-ranked the chat styles. Both now match.
- The lens page flickered while a job ran: every mermaid diagram and code block was remounted
  twice a second. Markdown rendering now keeps them mounted.
- Syntax highlighting now works in the Changes diff view, in fenced code blocks inside lens and
  quiz prose, and in bug hunt's code copy (each was plain text before, for different reasons).
- File-chip lists on the quiz, teach-back and tutor pages collapse to 6 + "N more", like the
  lens page.
- The Library's tabs fit on one row instead of scrolling sideways (a narrow window wraps them),
  and a path stop's button says what it starts ("Start the lens") instead of "Do this stop".

## 0.2.2 (2026-11-10)

Release workflow fix, no feature changes:

- `npm publish` is now followed by a check against the registry: if it reports failure but the
  version is actually live (seen once, as a retry conflict with a leftover staged version), the
  release still completes instead of falsely failing before the GitHub Release step.

## 0.2.1 (2026-11-10)

Repo housekeeping, no feature changes:

- Renamed the project (groklab -> learnforge -> cognitune): package name, CLI, env vars, storage dir.
- Public GitHub repo, CI and a tag-triggered npm release workflow (trusted publishing, no stored token).
- README screenshots.

## 0.2.0 (2026-11-10)

Learning features on top of 0.1:

- Review cards with spaced repetition (FSRS); quiz misses become cards on their own.
- Weak spots: wrong answers saved as the belief behind them; "Quiz my weak spots" aims new questions at them.
- My take first / Predict first on lenses, with a "where you differ" section.
- New lens kinds: Trace a run (step-through with variables) and History (from git log).
- Teach-back, Socratic tutor with a hint ladder, walkthrough with per-block checks, bug hunt.
- Map (import graph for TS/JS with tsconfig aliases, and Python), learning paths, glossary, margin notes.
- Today page, fading level and whole-repo heatmap in Progress, command palette (Ctrl/Cmd+K), `?` shortcuts.
- Lens freshness banner with refresh; markdown export of lenses and quizzes; JSON export of a project.
- Model replies checked against schemas with one retry; lens, walkthrough and path replies cached.
- Storage stays bounded: archive expiry, cache size cap, quiz attempt cap, capped histories, crash-file cleanup,
  removed projects archived then expired; Settings > Storage with usage and "Clean up now".
- Jobs persist across restarts (capped), with a history in Settings.
- `--demo` flag: a sample repo with canned answers and temp data.

## 0.1.0

Lenses, quizzes, practice, changes and progress over any folder. Claude Code, Codex and Copilot CLIs, or an API key.
