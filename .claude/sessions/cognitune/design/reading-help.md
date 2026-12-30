# Reading help

Help while reading code in Explore and Changes: names, their uses, and an agent on request. It is for exploring, so nothing it says is saved; lenses and guides are for keeping.

## Names
- `web/src/lib/codeNames.ts` works on the drawn code (a CodeView or a diff): the name at a point or selection, and every whole-word use. Uses are painted with the CSS Custom Highlight API, so the DOM does not change.
- `CodeNames` draws the strip below the code (count, previous/next, Where used, Definition) and the hover card. A plain click waits 250 ms, because the strip would slide under a double or triple click.
- Types, definitions and exact uses come from the language servers (design/language-servers.md) through `useReader`. A diff's old side, or a diff that does not end at the working tree, only gets highlights.
- `GET /projects/:pid/uses` is the whole-word text search used without a server; `POST` adds the line text to the places a server names.

## The helper
- `src/core/agent/live.ts`: one long-running conversation per agent CLI (Claude stream-json, Copilot ACP, Codex app-server, or the API). Read-only tools. Copilot gets only view, grep and glob: it otherwise loads the user's own skills.
- `src/core/helper.ts`: one helper per project. Started by the first question, one turn at a time (a newer question stops the older one), closed after `helper.idleMin` unused minutes, when the settings change and at shutdown. The open file and the file list are sent once per conversation. An agent that fails is skipped for 10 minutes and the next in the order answers.
- `POST /projects/:pid/helper` streams JSON lines: `by`, `text`, then `done`, `stopped` or `error`.

## Alt
- `web/src/lib/altTap.ts`: Alt alone (a tap or a short hold) and Alt twice. Alt with another key or the mouse is neither.
- The agent decides how far to look and how much to leave: it starts at the name or question, follows the code across files while that changes the answer, then keeps the places that matter. The prompt says so (`HELPER_SYSTEM`); the page only stops a runaway answer (20 notes).
- Alt on a name: 2-4 sentences in the card, and notes on lines of the file (`@12 text`) or of another one (`@src/b.ts:7 text`). A note is drawn after its line when it fits, else as a marker that opens on hover. A follow-up's notes join the earlier ones.
- `file.ext:12` and "line 12" in an answer are links. When the name goes out of view, or a link leads to another file, the card waits in the corner of the code with a way back; the conversation goes along from Changes to Explore. It stays open through clicks, scrolling and other files; only Escape, its Close button, or Alt on another name ends it.
- Selected code (`codePiece.ts`) takes the place of a name: Alt explains it, unless the pointer is on a name well away from it; Alt twice asks about it (`reading.tapped` holds it from the first tap, as focus clears the selection). A CSS highlight marks it while the answer is open. Removed lines work with Alt twice only.
- Alt twice: `AskBar`, a question about the project. The answer is cards (`## title`, a `path:from-to` line, text) that link to code and to each other as `[2]`. Opening a card's code moves the bar to the corner. It can be dragged by its top edge (`useDragPlace.ts`); the place is kept per mode in the browser.

## In pane or in code
`web/src/lib/codeAnswers.ts` holds the answers to draw and the switch (kept in the browser). `NotedCode` and `DiffView` draw a `CodeAnswerRow` under each line, as they do guide notes. In code, the ask bar sits in the corner with only the list of cards, and the notes of an Alt answer have arrows to the one before and after. A diff that does not end at the working tree draws none: line numbers are of the files as they are now.

## The diff
From Changes a question also sends the diff's refs. The server adds the patch of all files (60,000 characters, the open one first), and the prompt says the reader is in a diff.

## Safety
Model text never loads a picture (`Markdown.tsx`): an address could carry out what the agent read. Copilot's permission requests are answered by path, yes only inside the project. Claude runs in safe mode, without the user's own skills and hooks. Codex's sandbox is read-only but can read outside the project.

## Order of agents
`agent.order` is what Auto tries, `helper.order` the same for the helper; empty means the normal choice.
