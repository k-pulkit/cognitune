import { useEffect, useMemo, useRef, useState } from "react";
import clsx from "clsx";
import { Search } from "lucide-react";
import { useLocation, useSearchParams } from "react-router-dom";

/**
 * The help page. Ctrl/Cmd+H opens it from anywhere, scrolled to the part that matches the page
 * you were on. Every section says what it is for, how to use it, and gives an example you can copy.
 */

interface Section {
  id: string;
  title: string;
  /** One line: what is this for. */
  what: string;
  /** Numbered steps. */
  steps?: string[];
  /** Things to type or try, copied as is. */
  examples?: string[];
  /** Extra facts that save a guess. */
  notes?: string[];
}

interface Group {
  title: string;
  sections: Section[];
}

const GROUPS: Group[] = [
  {
    title: "Start here",
    sections: [
      {
        id: "start",
        title: "The idea in one minute",
        what: "cognitune helps you understand code, not just read it. It asks a model to explain, then makes you answer, explain back and find bugs, and it brings things back when you are about to forget them.",
        steps: [
          "Open a folder (Projects page). cognitune only reads it. It never changes your files.",
          "Go to Explore and open a file. Tick the files you want to understand in depth.",
          "Anything unclear? Rest on a name, or select code, and press Alt: your agent explains it there. Press Alt twice to ask about the whole project.",
          "Want more than a quick answer? On the right, Guide puts short notes inside the code, and Lens explains it through one question.",
          "Out of the box only lenses and guides are on. Quizzes, review cards, Today, Map, Paths and the rest are in Settings > Features: switch on what you use.",
        ],
        examples: [
          "First visit: Projects > Open a folder > Explore > tick src/queue.ts > Lens > Explain > Make lens.",
          "Then: tick the files of a change in Changes and pick Guide; its notes sit under the lines that matter.",
        ],
        notes: [
          "Each model call takes about 20 to 90 seconds. A bar shows progress; you can keep browsing.",
          "For lenses and guides the model gets the files you tick, plus the notes and context you add. For Alt and Alt twice your agent gets the code in front of you and looks through the rest of the project itself; it can only read.",
        ],
      },
      {
        id: "reading",
        title: "Alt and Alt twice: ask your agent about any code",
        what: "The two keys to know. They work on a file in Explore and on a diff in Changes. On a Mac keyboard, Alt is Option (⌥).",
        steps: [
          "Rest on a name, or select a piece of code, and press Alt: your agent explains it in a few sentences and may leave short notes on the lines that matter, in other files too. Ask more in the card. It stays, and goes on being written, while you open other files and pages; Escape clears it all.",
          "Press Alt twice, anywhere in the project: a bar opens for any question about the code. The answer comes as cards that open their code and point at each other. In Changes the agent also gets the diff, so you can ask what a change does. Select code first to ask about that piece; it stays marked while the answer is open. Drag the box by its top edge when it is in the way.",
          "In the VS Code editor itself, with the cognitune extension: Alt+A explains the name at the cursor or the selected code, in a box under the line. Alt+A twice takes your question about it. Alt+S asks about the project. All work with unsaved edits and on both sides of a diff; Escape closes everything.",
          "In pane or In code, on any answer: keep it in its own card, or put each part under the lines it is about.",
          "Click or select a name: every use in the code shown lights up. The strip below counts them and steps through them.",
          "Where used lists every use in the project. Definition (or Ctrl/Cmd + click) goes to where the name is made.",
          "Rest on a name to see its type and docs.",
        ],
        notes: [
          "Types, definitions and exact uses need the language server for Python, TypeScript or YAML: one click installs it. Without it, Where used searches the text.",
          "In Changes these answers are for the current version of a file, so they work when To is the working tree. For removed lines, select them and press Alt twice.",
          "No agent runs before the first Alt. It then stays ready until it has been unused for a few minutes. Settings > Model sets that time, and which agent answers.",
          "Nothing here is saved. To keep an explanation, make a Lens or a Guide.",
        ],
      },
      {
        id: "projects",
        title: "Projects",
        what: "A project is one folder on your disk. Everything you make (lenses, quizzes, cards) is stored under that project.",
        steps: [
          "Open a folder with Open folder. Type a path or browse.",
          "Click a project card to enter it. The rail on the left changes to the project pages.",
          "Remove (the button on the project card) takes it off the list. Its data moves to an archive and is deleted after the keep time (Settings > Storage). Opening the same folder again restores it.",
        ],
        examples: ["Try the built-in sample: run cognitune with --demo. It opens a tiny queue project with a fake model."],
      },
      {
        id: "keys",
        title: "Keyboard shortcuts",
        what: "The short list. Press ? anywhere (outside a text box) to see it in a window.",
        examples: [
          "Alt, resting on a name or with code selected : your agent explains it",
          "Alt twice : ask your agent about the project, or about the selected code",
          "Alt + A, or Alt + A twice, in the VS Code editor : the same two, in boxes under your code",
          "Ctrl/Cmd + K : go to a page, file or project, or start an activity on the open file",
          "Ctrl/Cmd + H : this help, opened at the section for the page you are on",
          "Alt + ← / → : back and forward through pages and the files opened on them",
          "Ctrl/Cmd + = / - / 0 : zoom in, out, back to 100%",
          "? : shortcut list",
          "F12 / Shift + F12, on a name you clicked : its definition / where it is used",
          "[ and ] : fold or show the left and right panes",
          "Space : Review, show the answer",
          "1 2 3 4 : Review, rate again / hard / good / easy",
          "Ctrl + Enter : Tutor, send the message",
          "← → : Trace, step back and forward",
        ],
      },
      {
        id: "navigate",
        title: "Find your way around",
        what: "Get back to the page and file you were on, and find everything made for a file.",
        steps: [
          "Back and forward (the arrows in the status bar, or Alt+← and Alt+→) go through the pages you visited and the files you opened in Explore and Changes.",
          "Related, above an open file, lists what was made for it: guides, lenses, quizzes, walks, cards and notes. Click one to open it.",
          "The Library icon next to Related shows all of them in the Library.",
          "A link in a note or a brief opens the line it names. In Changes it switches to the whole file, so a line outside the changed parts shows too.",
        ],
        examples: ["Follow a note's link into another file, read it, then press Alt+← to come back to where you were."],
        notes: ["The back and forward list lasts while the window is open, up to 100 places."],
      },
      {
        id: "palette",
        title: "Quick jump (Ctrl K)",
        what: "One box to go anywhere or start anything without the mouse.",
        steps: [
          "Press Ctrl K (Cmd K on Mac).",
          "Type a few letters. Pages, files in this project, other projects and activities are matched.",
          "Press Enter to go. Esc closes.",
        ],
        examples: ["Type: rev  → Review", "Type: queue  → files with queue in the path", "Type: quiz  → start a quiz on the open file"],
      },
    ],
  },
  {
    title: "Learn a codebase",
    sections: [
      {
        id: "explore",
        title: "Explore: choose files and an activity",
        what: "The main workspace. File tree on the left, code in the middle, activities on the right.",
        steps: [
          "Click a file name to open it and read it.",
          "Tick the box beside a file or a folder to add it to the Context. Lenses and guides are made from what is in Context.",
          "Use the filter box above the tree to find a file by name.",
          "Pick an activity (Lens, Guide, Quiz, Teach, Tutor, Walk, Practice, Bug hunt, Notes) in the right pane.",
        ],
        examples: [
          "Understand one module: tick only src/queue.ts, Lens > Explain.",
          "Understand how two files connect: tick both, Lens > Data flow.",
          "A folder is ticked in one click; keep the selection small (1 to 5 files) for sharper answers.",
          "ticked only (above the tree, once something is ticked) cuts the tree down to the ticked files and their folders; click it again for the whole tree.",
        ],
        notes: [
          "Context · 3 means three files are selected. Add lets you pick files from the project or from a context folder (docs, notes, a session folder).",
          "[ and ] fold the side panes to give the code more room.",
        ],
      },
      {
        id: "guide",
        title: "Guide: notes inside the code",
        what: "The model reads the ticked files (in Explore) or the diff (in Changes) once and writes short notes under the lines that matter, like comments on a code review.",
        steps: [
          "Tick files, open Guide, choose a depth (Light, Standard, Thorough) and optionally steer it. Click Make guide.",
          "Many files ticked? Refine first: write what you want to learn and the model picks the files that matter for it. Untick or add files, then make the guide.",
          "Read the brief on the right, then follow the reading order: ← and → beside it step from note to note. Each note has a weight: Attention (check this), Core (the main logic), Minor (safe to skim).",
          "Links in a note lead to related notes. A cited line such as app.ts:42 is a link too: it opens that line.",
          "Select lines of code and click Ask about these lines: the answer becomes a new note under them. Ask about this, under a note, adds a question to its thread; a long thread folds to its first answer.",
          "Update makes the guide match changed code. Make again writes it anew. Both keep the questions you asked.",
          "Your coding agent can write the guide instead: install the cognitune-guide skill in Settings > Agent skills (or the Agent skills row in the VS Code sidebar). One install serves Claude Code, Codex and Copilot. Two more skills work the same way: cognitune-lens saves an explanation your agent gave you as a lens (cognitune lens import), and cognitune-cards adds review cards for traps it hit (cognitune cards import). The agent then writes notes for code it wrote and saves them with cognitune guide import; a note on a wrong line is sent back to it to fix. It can also show a guide, send it back changed with --update, or delete it.",
        ],
        examples: ["Select the three lines of a retry loop and ask \"Why does this wait twice as long each time?\""],
        notes: [
          "A note takes at most 10 questions. Ask about at most 80 lines at once.",
          "When the code changes, notes follow the text of their line. A note whose line is gone is hidden and counted in the yellow box; Update brings the guide up to date.",
          "A guide opened from the Library, Related or Activity shows even if only some of its files are ticked now. A guide on a diff whose change was committed since opens in Explore over its files.",
        ],
      },
      {
        id: "lens",
        title: "Lens: read an explanation through one question",
        what: "A lens is a written explanation of your selected files, built around one question. It is like a short blog post about the code, with a walkthrough, pitfalls and a check for each step.",
        steps: [
          "Tick files in Explore. Open the Lens tab.",
          "Pick a kind of lens (see the list below).",
          "Choose depth: Overview (about 1.5 screens, 3 to 4 steps), Standard (at least 3 screens, enough to change the code safely), Deep (5 to 6 screens, like a long blog post: every branch and failure path). Deep takes several minutes because it is planned first, then written in parts.",
          "Optional: type your own question for the lens to answer.",
          "Click Make lens. A planner model first outlines the lesson, then a writer model writes it in parts. When it is ready, you land on the lens page.",
        ],
        examples: [
          "Explain: \"The tour: purpose, main pieces, how they connect.\" Best first lens for any file.",
          "Data flow: follow one value from where it enters to where it leaves. Try on a request handler.",
          "State over time: what is stored, who changes it, in which order. Try on a class with fields.",
          "Failure modes: bad input, timeouts, partial writes, retries. Try before changing error handling.",
          "Contracts: inputs, outputs and invariants between parts. Try on an API or a module boundary.",
          "Concepts: the vocabulary first, with the line where each term shows up. Try when the code uses words you do not know.",
          "The change: pick it in Changes with a diff; gives intent, risk and what to check.",
          "Trace a run: step by step through one example input, with the state at each line. Use the arrows to step.",
          "History: what changed over time and why, from the commits.",
        ],
        notes: [
          "On the lens page: Words you need first (click a term to see where it shows up), the walkthrough (each step has a code card, a pitfall and a check question), then gotchas and next steps.",
          "Click open file on a step to jump the code pane to that range. The same file pane stays on the right.",
          "Refresh updates a lens when the code changed (a banner tells you). Only the parts that are no longer true are rewritten; follow-ups stay.",
          "Rework writes the lens again with your steer, changing only the parts the steer is about. A new depth rewrites it all.",
          "To change one part, select its text: a Revise button appears. Say what to change; only that part is rewritten, and Undo takes it back. Walkthroughs work the same way.",
          "Library shelves group what you made by topic, on every tab (lenses, quizzes, walks, practice, bug hunts, teach-backs, tutor chats); one set of shelves serves them all. New items land on Unshelved; Organize asks the agent to place only those, so shelves you have do not shift. A shelf can be quizzed, reworked (its lenses are sorted again, except ones you placed), merged or renamed. By code area groups them by folder instead, with no model.",
          "On a lens, the shelf button moves it by hand, or asks the agent with your steer, which weighs more than the content. Either way it is pinned there.",
          "Beside an open file in Explore or Changes, Related lists what you made for that file; the Library icon opens all of it, filtered to that file.",
          "Zoom the whole app with Ctrl+= and Ctrl+- (Ctrl+0 resets), or the − 100% + control in the status bar.",
        ],
      },
      {
        id: "changes",
        title: "Changes: learn from a diff",
        what: "Understand a commit, a branch or uncommitted work before you review or merge it.",
        steps: [
          "Choose a repo, then what to compare (for example a branch against main, or a single commit).",
          "Tick the changed files you care about.",
          "Use the activity panel: Lens > The change gives intent, risk and what to check.",
        ],
        examples: ["Before reviewing a colleague's branch: Changes > main..feature/x > tick the three biggest files > Lens > The change."],
      },
      {
        id: "today",
        title: "Today",
        what: "What to do now. The page picks the most useful next step so you do not have to decide.",
        steps: [
          "Read the Suggested next card at the top. Start runs it.",
          "Review cards: how many are due. Start review opens the flashcards.",
          "Weak spots: things you got wrong. Quiz my weak spots builds a quiz from them.",
          "Needs a refresh: files you passed a while ago, or that changed since. Click a file to quiz yourself on it.",
          "Learning path: the next stop of a path you made.",
        ],
        notes: ["The flame badge counts days in a row with any practice. Missing a day resets it; one review is enough to keep it."],
      },
      {
        id: "quiz",
        title: "Quiz: answer in your own words",
        what: "Questions about your selected files. You type answers; the model grades each one and says what was missing.",
        steps: [
          "Tick files. Open the Quiz tab. Choose how many questions (Default, 3, 5 or 8).",
          "Click Make quiz. Answer every question in the box beneath it. Short answers are fine; the core idea is what counts.",
          "Click Grade. Each answer gets a verdict, an explanation and the line it came from.",
          "A wrong answer is saved as a Weak spot and turns into a review card.",
        ],
        examples: [
          "Question: \"What happens when pop() is called on an empty queue?\"  Answer: \"It raises IndexError, the caller must catch it.\"",
          "Retake: open the quiz from Library > Quizzes. Your best score is kept; at most 20 attempts are stored.",
        ],
        notes: ["Empty answers are not counted as misconceptions. They are just unanswered."],
      },
      {
        id: "teach",
        title: "Teach: explain it back",
        what: "You write an explanation as if teaching a colleague. The model grades it for what is right, what is missing and what is wrong.",
        steps: [
          "Tick files. Open Teach.",
          "Write your explanation in your own words. Do not look at the code more than you need.",
          "Submit. You get strengths, gaps and corrections tied to lines.",
          "Gaps become Weak spots, so they come back later.",
        ],
        examples: ["\"A queue stores items in order. push adds at the tail; pop removes the head. When it is empty, pop raises.\" Short and specific beats long and vague."],
      },
      {
        id: "tutor",
        title: "Tutor: get hints, not answers",
        what: "A chat that helps you reach the answer yourself. Hints come in steps. Ask for the answer when you are stuck.",
        steps: [
          "Tick files. Open Tutor and type a question.",
          "The tutor replies with a question or a small hint (level 1). Ask again for more help: level 2 is a stronger hint, level 3 nearly gives it away.",
          "At level 4 it tells you directly. Use that when you are really stuck.",
          "Ctrl + Enter sends the message.",
        ],
        examples: ["You: \"Why does flush() hold the lock while it writes?\"  Tutor: \"What could happen to the buffer if another thread called push() in the middle?\""],
        notes: ["Only the last 200 messages of a chat are kept."],
      },
      {
        id: "walk",
        title: "Walk: one block at a time",
        what: "A guided tour of one file in small blocks. After each block you answer a short check before moving on.",
        steps: [
          "Open a file, tick it, open Walk, click Make walk.",
          "Read the block. Answer the check below it. Press Check.",
          "A right answer unlocks the next block. A wrong one explains and keeps you on the block.",
        ],
        examples: ["Use it for a file you must understand fully before changing it, such as a parser or a state machine."],
      },
      {
        id: "practice",
        title: "Practice: write the key lines back",
        what: "The code with some lines removed. You type them from memory and get feedback.",
        steps: [
          "Choose a level: 1 one short hole, 2 a condition and a computation, 3 core logic, 4 whole function bodies.",
          "Click Make practice. Fill the gaps in the editor.",
          "Submit. You see your version next to the real one, with differences explained.",
          "The eye button hides or shows the original. Reset restores the gaps.",
        ],
        examples: ["Start at level 1 on a function you read today. Move to level 3 a week later."],
      },
      {
        id: "hunt",
        title: "Bug hunt: find the planted bugs",
        what: "cognitune plants bugs in a copy of the code (your files are not touched). You mark the lines you think are wrong.",
        steps: [
          "Choose difficulty: Easy (one visible bug), Medium (two, one needs the logic), Hard (two or three subtle ones).",
          "Click Make hunt. Read the copy and click lines you think are buggy.",
          "Press Grade. The real bugs show up, with what was wrong and how you did.",
        ],
        notes: ["The bugs are hidden until you grade. Reloading the page does not reveal them."],
      },
      {
        id: "notes",
        title: "Notes",
        what: "Your own notes on a file or a line. They can be included in prompts so answers match what you already know.",
        steps: [
          "Open a file. Click a line number, add a note, save.",
          "A mark appears in the margin. Click it to read or edit.",
          "Turn on Settings > Notes in prompts to let the model see your notes.",
        ],
        examples: ["\"I keep mixing up head and tail here. Head is where pop reads.\""],
      },
    ],
  },
  {
    title: "Remember it",
    sections: [
      {
        id: "review",
        title: "Review: flashcards that come back on time",
        what: "Cards are spaced: easy ones return later, hard ones sooner (FSRS). Ten minutes a day beats an hour once.",
        steps: [
          "Open Review (the badge shows how many are due).",
          "Read the question. Say or type your answer in your head. Press Space to show the answer.",
          "Rate yourself: 1 Again (forgot), 2 Hard, 3 Good, 4 Easy. The buttons show when each will return.",
        ],
        examples: [
          "Forgot it completely → 1. It returns in minutes.",
          "Got it but had to think → 2 or 3.",
          "Got it instantly → 4. It goes weeks out.",
        ],
        notes: [
          "Cards come from wrong quiz answers, teach-back gaps and weak spots (Settings > Cards from misses). You can also add a card from the file view with the card button.",
          "Only the last 50 reviews of each card are kept.",
        ],
      },
      {
        id: "library",
        title: "Library: everything you made",
        what: "One place for everything made in this project. All lists every lens and guide (and the kinds of any features you switched on), newest first.",
        steps: [
          "All is one list; the tabs after it show one kind each. A kind shows only when its feature is on (Settings > Features).",
          "Search filters whatever is shown. Refresh loads what was added since the page opened, such as a lens your coding agent imported.",
          "Click an item to open it. Items you delete go to an archive and are removed after the keep time.",
          "Glossary is the list of terms the lenses defined, across all lenses.",
        ],
        examples: ["Looking for the lens you made last week on the scheduler: Library > All > search: scheduler."],
      },
      {
        id: "progress",
        title: "Progress",
        what: "What you can show you understand, rolled up from files to folders and git repos.",
        steps: [
          "At a folder of many repos, each repo is one row with a coverage bar; click a row to go into its folders, then files. The bar at the top goes back up, and its repo picker jumps to a repo.",
          "The cards, the table and the heatmap all follow that scope. Search filters the touched files in it. The scope is in the address, so you can bookmark it.",
          "Levels: new, seen, understood, fading, stale. A file turns fading after a few weeks without practice, and stale when the code changed since you studied it (Settings > fade days).",
          "Click a file to open it in Explore.",
        ],
      },
    ],
  },
  {
    title: "See the shape",
    sections: [
      {
        id: "map",
        title: "Map: how files connect",
        what: "Which parts of the code import which. At a folder of many repos each repo is one node; inside a repo, folders; then files.",
        steps: [
          "Open Map. Ringed circles are folders (the number is how many code files they hold), small dots are files. A thicker arrow carries more imports.",
          "Click a folder to go into it; the bar at the top goes back up, and its repo picker jumps straight to a repo. Click a file to read it in a pane beside the map; Ctrl/Cmd+click opens it in Explore.",
          "Drag a dot to move it out of the way. Use + and − (or scroll) to zoom; the fit button resets the view and puts dragged dots back.",
          "A folder of 8 code files or fewer shows its files directly, so you never drill in for two files.",
          "Colours show your level: grey not yet, blue seen, green understood, amber fading or stale.",
          "The map is read once and kept. Press Refresh after imports change.",
        ],
        examples: ["At the top level, a thick arrow from one repo to another shows a real dependency between them. Click the target to see which of its folders are used."],
        notes: ["Import links are found by reading import lines (TypeScript, JavaScript and Python). Aliases from tsconfig paths are followed."],
      },
      {
        id: "paths",
        title: "Paths: an ordered tour",
        what: "A learning path is an ordered list of stops: where to start, what next, and how to check each stop.",
        steps: [
          "Open Paths. Describe your goal, or leave it blank for a general tour.",
          "Click Make a path. Each stop has files, why it matters and an activity.",
          "A stop's Start button (\"Start the lens\", \"Start the quiz\"...) opens Explore with the files ticked and the activity ready.",
          "Tick a stop off when done. Today shows the next stop.",
        ],
        examples: ["Goal: \"I need to add retries to the job runner.\" The path walks queue, worker, then error handling."],
      },
    ],
  },
  {
    title: "Settings and storage",
    sections: [
      {
        id: "settings",
        title: "Settings",
        what: "Which parts of cognitune show, which model runs, how text looks, and what cognitune keeps.",
        steps: [
          "Features: Explore, lenses, guides, Changes and Library are always on. Switch on Review, Quizzes, Practice, Teach-back, Tutor, Walk-throughs, Bug hunts, Paths, Map, Today, Progress and Notes one by one, or use the presets Lens and guides and Everything. A switch only hides or shows: your data is kept, and turning it back on shows it again.",
          "Planning model (default claude-opus-5-5) plans lenses, quizzes, walks, practice, bug hunts and paths; the model above (default claude-sonnet-5-5) writes them. Plan first can be turned off for one-shot answers.",
          "Model: choose the agent (Auto, Claude Code CLI, Codex CLI, GitHub Copilot CLI, an Anthropic API key, or Demo). Auto uses the first one installed.",
          "Each model field lists what its backend accepts: Codex's own list, the API key's models, Claude Code's aliases, and for Copilot the models Copilot names when asked, grouped by provider. A fetched list is kept, across restarts, until you press refresh. You can still type any name; one outside the list gets a hint. Test (Copilot) sends one tiny request to check a name.",
          "Each backend has its own tab with its command, the model that writes and the planning model (Plan first). Structured replies: Claude Code and Codex return each reply in its required shape; Copilot and the API key are checked after the reply arrives.",
          "Interface size zooms the whole app. Code size and Notes and reading size set those texts in pixels at 100%. In VS Code, code starts at your editor's font size.",
          "Reading font: sans (default) or serif for lens pages.",
          "Cards, progress and notes: switches for turning wrong answers into cards, how fast files fade, and whether notes go to the model.",
          "Recent model calls: the last calls with how long they took and any error.",
        ],
      },
      {
        id: "storage",
        title: "Storage: keeping it small",
        what: "Everything is plain JSON files in your cognitune folder (shown in Settings). It stays bounded on its own and you can also remove things by hand.",
        steps: [
          "Automatic: archived items and forgotten projects are removed after the keep time (30 days by default). The reply cache keeps to its size (50 MB). Quiz attempts, card history, tutor chats and the job log are capped.",
          "Clean up now applies those limits at once.",
          "Choose what to remove: open the list, filter by kind, tick the items, press Remove selected, then confirm. Select all shown ticks every row in the current filter.",
        ],
        examples: [
          "Free space fast: Choose what to remove > kind: reply cache > Select all shown > Remove selected. Nothing you made is lost; answers are just asked again later.",
          "Remove one old lens: kind: lenses > tick it > Remove selected.",
        ],
        notes: ["Removing is permanent (no archive step). Your project folders are never touched."],
      },
    ],
  },
];

/** Which help section matches the page you were on. */
function sectionFor(path: string): string | null {
  const m = path.match(/^\/p\/[^/]+\/([^/]+)/);
  const page = m?.[1];
  if (path === "/settings") return "settings";
  if (path === "/") return "projects";
  if (!page) return null;
  const map: Record<string, string> = {
    today: "today", explore: "explore", review: "review", map: "map", paths: "paths", path: "paths", library: "library",
    progress: "progress", changes: "changes", lens: "lens", quiz: "quiz", teach: "teach", tutor: "tutor", walk: "walk",
    practice: "practice", hunt: "hunt",
  };
  return map[page] ?? null;
}

export { sectionFor };

/** Every section in reading order, with its group, for the sidebar and the ← → buttons. */
const ALL = GROUPS.flatMap((g) => g.sections.map((s) => ({ ...s, group: g.title })));

/** "keys : what they do" lines become a two-column table. */
const KEY_LINE = /^(.+?)\s+:\s+(.+)$/;

export function HelpPage() {
  const [params, setParams] = useSearchParams();
  const loc = useLocation();
  const [q, setQ] = useState("");
  const target = params.get("s");
  const [active, setActive] = useState(target && ALL.some((s) => s.id === target) ? target : "start");
  const main = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (target && ALL.some((s) => s.id === target)) setActive(target);
  }, [target, loc.key]);

  const hits = useMemo(() => {
    const t = q.trim().toLowerCase();
    if (!t) return null;
    return ALL.filter((s) => [s.title, s.what, ...(s.steps ?? []), ...(s.examples ?? []), ...(s.notes ?? [])].join(" ").toLowerCase().includes(t));
  }, [q]);

  const open = (id: string) => {
    setActive(id);
    setQ("");
    setParams({ s: id }, { replace: true });
    main.current?.scrollTo({ top: 0 });
  };

  const i = ALL.findIndex((s) => s.id === active);
  const s = ALL[i] ?? ALL[0];
  const prev = ALL[i - 1];
  const next = ALL[i + 1];
  const keys = s.examples?.every((x) => KEY_LINE.test(x));

  return (
    <div className="flex h-full">
      <nav className="hidden w-60 shrink-0 flex-col border-r border-line bg-side md:flex">
        <div className="p-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-4 w-4 text-muted" />
            <input className="input h-8 pl-8" placeholder="Search help" value={q} onChange={(e) => setQ(e.target.value)} data-help-search />
          </div>
        </div>
        <div className="min-h-0 flex-1 space-y-4 overflow-auto px-2 pb-6">
          {GROUPS.map((g) => (
            <div key={g.title}>
              <div className="label px-2">{g.title}</div>
              <ul>
                {g.sections.map((x) => (
                  <li key={x.id}>
                    <button
                      onClick={() => open(x.id)}
                      className={clsx("w-full rounded px-2 py-1 text-left text-[13px] hover:bg-raised", active === x.id && !hits ? "bg-accent/10 font-medium text-accent" : "text-ink")}
                      data-help-nav={x.id}
                    >
                      {x.title.split(":")[0]}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </nav>

      <div ref={main} className="min-w-0 flex-1 overflow-auto">
        <div className="mx-auto max-w-3xl px-8 py-8">
          <div className="mb-6 md:hidden">
            <input className="input" placeholder="Search help" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>

          {hits ? (
            <>
              <div className="label">{hits.length} {hits.length === 1 ? "section matches" : "sections match"} "{q.trim()}"</div>
              <ul className="mt-2 divide-y divide-line rounded-md border border-line bg-panel">
                {hits.map((x) => (
                  <li key={x.id}>
                    <button className="block w-full px-4 py-3 text-left hover:bg-raised" onClick={() => open(x.id)}>
                      <div className="text-[12px] text-muted">{x.group}</div>
                      <div className="font-medium">{x.title}</div>
                      <div className="mt-0.5 line-clamp-2 text-[13px] text-muted">{x.what}</div>
                    </button>
                  </li>
                ))}
              </ul>
              {!hits.length && <p className="mt-4 text-muted">Nothing matches. Try a shorter word.</p>}
            </>
          ) : (
            <article data-help-section={s.id}>
              <div className="text-[12px] font-medium uppercase tracking-wide text-accent">{s.group}</div>
              <h1 className="mt-1 text-[26px] font-semibold leading-tight tracking-tight">{s.title}</h1>
              <p className="read mt-3 text-ink">{s.what}</p>

              {s.steps && (
                <section className="mt-7">
                  <h2 className="label">How to use it</h2>
                  <ol className="mt-2 space-y-2.5">
                    {s.steps.map((x, n) => (
                      <li key={x} className="flex gap-3 text-[14.5px] leading-relaxed">
                        <span className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full bg-accent/12 text-[11.5px] font-semibold text-accent">{n + 1}</span>
                        <span>{x}</span>
                      </li>
                    ))}
                  </ol>
                </section>
              )}

              {s.examples && (
                <section className="mt-7">
                  <h2 className="label">{keys ? "Keys" : "Try this"}</h2>
                  {keys ? (
                    <table className="mt-2 w-full text-[14px]">
                      <tbody>
                        {s.examples.map((x) => {
                          const [, k, what] = x.match(KEY_LINE)!;
                          return (
                            <tr key={x} className="border-b border-line/60 last:border-0">
                              <td className="w-56 py-1.5 pr-4 align-top"><span className="kbd whitespace-nowrap">{k.trim()}</span></td>
                              <td className="py-1.5">{what}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  ) : (
                    <ul className="mt-2 space-y-2">
                      {s.examples.map((x) => (
                        <li key={x} className="border-l-2 border-accent/50 bg-raised/60 px-3 py-2 text-[14px] leading-relaxed">{x}</li>
                      ))}
                    </ul>
                  )}
                </section>
              )}

              {s.notes && (
                <section className="mt-7 rounded-md border border-line px-4 py-3">
                  <h2 className="label">Good to know</h2>
                  <ul className="mt-1 list-disc space-y-1 pl-5 text-[13.5px] leading-relaxed text-muted marker:text-line">
                    {s.notes.map((x) => <li key={x}>{x}</li>)}
                  </ul>
                </section>
              )}

              <div className="mt-10 flex gap-3 border-t border-line pt-4">
                {prev && (
                  <button className="flex-1 rounded-md border border-line px-3 py-2 text-left hover:bg-raised" onClick={() => open(prev.id)} data-help-prev>
                    <div className="text-[12px] text-muted">← Previous</div>
                    <div className="text-[13.5px] font-medium">{prev.title.split(":")[0]}</div>
                  </button>
                )}
                {next && (
                  <button className="flex-1 rounded-md border border-line px-3 py-2 text-right hover:bg-raised" onClick={() => open(next.id)} data-help-next>
                    <div className="text-[12px] text-muted">Next →</div>
                    <div className="text-[13.5px] font-medium">{next.title.split(":")[0]}</div>
                  </button>
                )}
              </div>
            </article>
          )}
        </div>
      </div>
    </div>
  );
}
