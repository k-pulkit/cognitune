import { existsSync } from "node:fs";
import { basename } from "node:path";
import * as vscode from "vscode";
import { splitCards } from "../../src/core/answer/cards";
import { resolveCited } from "../../src/core/answer/cites";
import { type LineNote, joinNotes, splitHelp } from "../../src/core/answer/notes";
import { readHelp } from "../../src/core/answer/stream";
import { CLOSE, ESC, GO, type GoTo, goLink, helpText, noPictures, SETTINGS, settingsLink } from "./helpText";
import { moved } from "./moved";
import { unreachable } from "./failure";
import { Taps } from "./taps";
import { elsewhere, localPath, slashed } from "./where";

/**
 * Alt+A in the editor: the agent explains the name at the cursor, or the selected code, in a box under its line,
 * with notes on other lines and in other files. Pressed twice, it answers a question about the project. One answer
 * is open at a time; it stays, whatever file or tab is shown, until Escape or a new one.
 *
 * The boxes are VS Code's comment threads: the only thing an extension can draw between lines of an editor and of
 * a diff alike.
 */

/** What this needs from the rest of the extension. */
export interface HelpHost {
  base(): string;
  ensureServer(): Promise<void>;
  /** The project's folder, asked for when it is not clear; undefined when the user closed that question. */
  folderFor(uri: vscode.Uri | undefined, mustHold: boolean): Promise<string | undefined>;
  projectId(root: string): Promise<string>;
  /** Absolute paths of the project's files. */
  files(id: string): Promise<string[]>;
  openSettings(): Promise<void>;
  /** Write a failure to the log, with what is needed to find its cause. */
  failed(doing: string, e: unknown, uri?: vscode.Uri): void;
}

interface Turn {
  question?: string;
  text: string;
  by?: string;
}

/** The two texts of a diff. */
type Sides = Pick<vscode.TabInputTextDiff, "original" | "modified">;

/** What was asked about: the text on screen, and where it is. */
interface Subject {
  doc: vscode.TextDocument;
  /** The file it is, or is a version of; empty for a question asked with no file open. */
  file: string;
  /** The version before the change: the left side of a diff. */
  old: boolean;
  /** The name's place, or the selected code's. It moves with edits. */
  range: vscode.Range;
  /** The diff it is shown in. */
  tab?: Sides;
  name?: string;
  piece?: { file: string; side: "old" | "new"; from: number; to: number; text: string };
  diff?: { repo?: string; base: string; head: string };
  before?: { file: string; text: string; now: string };
}

/** A note or a card: a box on its own lines. */
interface Place {
  key: string;
  uri: vscode.Uri;
  /** From 1. The box goes under it. */
  line: number;
  /** The first line of a card's piece. */
  from?: number;
  label: string;
  body: string;
}

interface Open {
  subject: Subject;
  /** A question about the project; else the name or the selected code is explained. */
  project: boolean;
  main: vscode.CommentThread;
  /** Every other box, by key, in the order to read them. */
  boxes: Map<string, { thread: vscode.CommentThread; drawn: string }>;
  turns: Turn[];
  busy: boolean;
  error?: string;
  noAgent?: boolean;
  root: string;
  files: string[];
  stop: AbortController;
  timer?: ReturnType<typeof setTimeout>;
}

/** A name in code: letters of any language. */
const NAME = /[\p{L}_$][\p{L}\p{N}_$]*/u;
/** Redraw at most this often while text comes in. */
const DRAW_MS = 80;
/**
 * No redraw this soon after a box appears or an editor is shown again. VS Code is making the box's reply button
 * then, and adds a second one when the box changes in the middle of that.
 */
const QUIET_MS = 250;
const CONTEXT = "cognitune.help";
/** VS Code's own switch for boxes in the editors of its Agents window; it is off for some people. */
const AGENTS_BOXES = "chat.experimental.agentsWindowEditorComments";

const linesOf = (r: vscode.Range) => {
  // A selection that ends at the start of a line does not mean that line.
  const to = r.end.character === 0 && r.end.line > r.start.line ? r.end.line : r.end.line + 1;
  return { from: r.start.line + 1, to };
};
const span = (r: { from: number; to: number }) => (r.from === r.to ? `line ${r.from}` : `lines ${r.from}-${r.to}`);

/** How the question box opens; % is the name or the lines. */
const WARM: [title: string, hint: string][] = [
  ["What do you want to know about %?", "Why is it here? What uses it? What if it is empty?"],
  ["Curious about %? Ask away", "What is this for, in plain words?"],
  ["What's puzzling you about %?", "Why is it done this way?"],
  ["Let's look at % together. What's the question?", "What would break if I changed this?"],
  ["Happy to dig into %. Where shall we start?", "Where does this value come from?"],
  ["Something odd about %? Tell me", "Can this ever fail? What happens then?"],
];

/** The page a question gets when no file is open: answers are boxes, and a box needs a text to sit in. */
const PAGE = "cognitune-question";

export class EditorHelp implements vscode.Disposable {
  private open: Open | null = null;
  private controller: vscode.CommentController | undefined;
  private readonly marked = vscode.window.createTextEditorDecorationType({
    backgroundColor: new vscode.ThemeColor("editor.selectionHighlightBackground"), rangeBehavior: vscode.DecorationRangeBehavior.ClosedClosed,
  });
  /** The question box; a test run answers it itself. */
  input = (o: vscode.InputBoxOptions): Thenable<string | undefined> => vscode.window.showInputBox(o);
  /** Which agent answered last, for the question box. */
  private lastBy = "your agent";
  /** Lines of the files that notes point into; null for one that cannot be opened. */
  private readonly lengths = new Map<string, number | null>();
  private readonly subs: vscode.Disposable[] = [];
  readonly taps = new Taps({
    first: () => this.begin(),
    alone: () => this.open ? !this.open.project && !this.open.turns.length && void this.ask(this.open) : this.nothingHere(),
    twice: () => void this.askHere(),
  });

  constructor(private readonly host: HelpHost) {
    const on = (name: string, f: (...a: never[]) => unknown) => this.subs.push(vscode.commands.registerCommand(name, f));
    on("cognitune.help", () => this.taps.press());
    on("cognitune.help.ask", () => this.askProject());
    this.subs.push(vscode.workspace.registerTextDocumentContentProvider(PAGE, { provideTextDocumentContent: (uri) => uri.query }));
    on(CLOSE, () => { this.taps.clear(); this.close(); });
    on(SETTINGS, () => host.openSettings());
    on(GO, (to: GoTo) => this.go(to));
    on("cognitune.help.more", (r: vscode.CommentReply) => this.more(r));
    on("cognitune.help.next", (t?: vscode.CommentThread) => this.step(1, t));
    on("cognitune.help.previous", (t?: vscode.CommentThread) => this.step(-1, t));
    this.subs.push(this.marked, vscode.window.onDidChangeVisibleTextEditors(() => { this.quiet(); this.mark(); }), vscode.workspace.onDidChangeTextDocument((e) => this.edited(e)));
  }

  dispose(): void {
    this.close();
    this.taps.clear();
    this.controller?.dispose();
    for (const s of this.subs) s.dispose();
  }

  close(): void {
    const o = this.open;
    if (!o) return;
    this.open = null;
    o.stop.abort();
    clearTimeout(o.timer);
    o.main.dispose();
    for (const b of o.boxes.values()) b.thread.dispose();
    const page = o.subject.file ? undefined : o.subject.doc.uri.toString();
    const tabs = page ? vscode.window.tabGroups.all.flatMap((g) => g.tabs).filter((t) => t.input instanceof vscode.TabInputText && t.input.uri.toString() === page) : [];
    if (tabs.length) void vscode.window.tabGroups.close(tabs);
    this.mark();
    void vscode.commands.executeCommand("setContext", CONTEXT, false);
  }

  /** The boxes open now, for the test run in a real editor. */
  boxes() {
    const o = this.open;
    const say = (t: vscode.CommentThread) => ({
      file: basename(t.uri.path), scheme: t.uri.scheme, line: t.range!.end.line + 1, label: t.label ?? "", reply: t.canReply,
      by: t.comments.map((c) => c.author.name), text: t.comments.map((c) => (c.body as vscode.MarkdownString).value),
    });
    return o ? { busy: o.busy || !!o.timer, main: say(o.main), others: [...o.boxes.values()].map((b) => say(b.thread)) } : null;
  }

  // ---- asking

  /** In an Agents window that draws no boxes an answer would not be seen: say what to switch on instead. */
  private noBoxes(): boolean {
    // Not in the types of the VS Code versions this supports.
    const agents = (vscode.workspace as { isAgentManaged?: boolean }).isAgentManaged;
    const settings = vscode.workspace.getConfiguration();
    if (!agents || settings.get(AGENTS_BOXES) !== false) return false;
    void vscode.window.showInformationMessage("cognitune: VS Code does not show answers inside the code of the Agents window yet. It has an experimental setting for that.", "Turn it on").then(async (yes) => {
      if (!yes) return;
      await settings.update(AGENTS_BOXES, true, vscode.ConfigurationTarget.Global);
      void vscode.window.setStatusBarMessage("cognitune: ready. Press Alt+A again.", 5000);
    });
    return true;
  }

  private nothingHere() {
    void vscode.window.setStatusBarMessage("cognitune: put the cursor on a name, or select code, and press Alt+A. Alt+S asks about the project.", 5000);
  }

  /** The first press: the box is there at once; the agent is asked when no second press follows. */
  private begin(): void {
    this.close();
    if (this.noBoxes()) return this.taps.clear();
    const s = this.subject();
    if (s && (s.name || s.piece)) this.show(s, false, s.piece ? `Selected code, ${span(s.piece)}` : s.name!);
  }

  /** Twice: a question about the name or the selected code, asked before the agent starts. */
  async askHere(): Promise<void> {
    const s = this.subject();
    if (!s || !(s.name || s.piece)) return this.askProject();
    this.close();
    if (this.noBoxes()) return;
    const what = s.piece ? `${span(s.piece)} of ${basename(s.file)}` : s.name!;
    const { title, hint } = this.warm(what);
    const question = (await this.input({
      title, placeHolder: hint, prompt: `Ask ${this.lastBy} about ${what}. Enter asks, Esc cancels.`, ignoreFocusOut: true,
    }))?.trim();
    if (!question) return;
    this.close();
    await this.ask(this.show(s, false, s.piece ? `Selected code, ${span(s.piece)}` : s.name!), question);
  }

  private greeted = Math.floor(Math.random() * WARM.length);
  /** The next greeting, so that no two in a row are the same. */
  private warm(what: string): { title: string; hint: string } {
    const [title, hint] = WARM[this.greeted++ % WARM.length];
    return { title: title.replace("%", what), hint };
  }

  /** A question about the project, or the change on screen. */
  async askProject(): Promise<void> {
    this.close();
    if (this.noBoxes()) return;
    // With the chat in focus there is no active editor, but the file beside it is still the one on screen.
    const s = this.subject() ?? vscode.window.visibleTextEditors.map((e) => this.subject(e)).find(Boolean);
    if (!s) return this.askWithoutFile();
    const about = s.piece ? `about ${span(s.piece)} of ${basename(s.file)}` : s.diff || s.before ? "about this change or the project" : "about this project";
    const question = (await this.input({
      title: `Ask ${this.lastBy} ${about}`, placeHolder: s.diff || s.before ? "What does this change do, and what should I check?" : "What happens when…? Where is…? Why…?",
      prompt: "The answer opens as boxes in the code. Esc cancels.", ignoreFocusOut: true,
    }))?.trim();
    if (!question) return;
    this.close();
    await this.ask(this.show(s, true, question), question);
  }

  /** No file is open, as in a new Agents window: which project, then the question; the answer gets a page of its own. */
  private async askWithoutFile(): Promise<void> {
    try {
      await this.host.ensureServer();
      const root = await this.host.folderFor(undefined, false);
      if (!root) return;
      const question = (await this.input({
        title: `Ask ${this.lastBy} about ${basename(root)}`, placeHolder: "What happens when…? Where is…? Why…?",
        prompt: "The answer opens on a page of its own, with links into the code. Esc cancels.", ignoreFocusOut: true,
      }))?.trim();
      if (!question) return;
      this.close();
      const doc = await vscode.workspace.openTextDocument(vscode.Uri.from({ scheme: PAGE, path: "/cognitune question", query: `About ${basename(root)}` }));
      await vscode.window.showTextDocument(doc, { preview: true });
      const o = this.show({ doc, file: "", old: false, range: new vscode.Range(0, 0, 0, 0) }, true, question);
      o.root = slashed(root);
      await this.ask(o, question);
    } catch (e) {
      const said = e instanceof Error ? e.message : String(e);
      this.host.failed("Alt+S", e);
      void vscode.window.showErrorMessage(`cognitune: ${said}`, "Show log").then((a) => a && vscode.commands.executeCommand("cognitune.showLog"));
    }
  }

  private more({ thread, text }: vscode.CommentReply): void {
    const o = this.open;
    if (!o || o.busy || thread !== o.main || !text.trim()) return;
    void this.ask(o, text.trim());
  }

  /** What the cursor or the selection of the (active) editor means; undefined when it shows no file. */
  private subject(e = vscode.window.activeTextEditor): Subject | undefined {
    if (!e) return undefined;
    const doc = e.document, uri = doc.uri, here = uri.toString();
    const tab = vscode.window.tabGroups.all.flatMap((g) => sidesOf(g.activeTab?.input)).find((i) => [i.original, i.modified].some((u) => u.toString() === here));
    const old = !!tab && tab.original.toString() === here && tab.modified.toString() !== here;
    const file = fileOf(uri) ?? (tab && (fileOf(tab.modified) ?? fileOf(tab.original)));
    if (!file) return undefined;
    const selected = !e.selection.isEmpty && !!doc.getText(e.selection).trim();
    const word = selected ? undefined : doc.getWordRangeAtPosition(e.selection.active, NAME);
    const range = selected ? new vscode.Range(e.selection.start, e.selection.end) : word ?? new vscode.Range(e.selection.active, e.selection.active);
    return {
      doc, file, old, range,
      ...(word ? { name: doc.getText(word) } : {}),
      ...(selected ? { piece: { file, side: old ? "old" as const : "new" as const, ...linesOf(range), text: doc.getText(range) } } : {}),
      ...(tab ? { tab, ...changeOf(tab, file) } : {}),
    };
  }

  /** A follow-up is about the same code, on the line where it is by then. */
  private edited({ document, contentChanges }: vscode.TextDocumentChangeEvent): void {
    const s = this.open?.subject;
    if (!s || document !== s.doc || !contentChanges.length) return;
    // One edit may hold several changes; its offsets count in the text before it, as `asked` does.
    s.range = new vscode.Range(...(moved(this.asked, contentChanges).map((n) => document.positionAt(n)) as [vscode.Position, vscode.Position]));
    this.asked = [document.offsetAt(s.range.start), document.offsetAt(s.range.end)];
    if (s.piece) Object.assign(s.piece, linesOf(s.range), { text: document.getText(s.range) });
  }
  /** Where `range` is, as offsets in the text. */
  private asked: [number, number] = [0, 0];

  private show(s: Subject, project: boolean, label: string): Open {
    const o: Open = {
      subject: s, project, main: this.box(s.doc.uri, linesOf(s.range).to, label), boxes: new Map(), turns: [], busy: true, root: "", files: [], stop: new AbortController(),
    };
    this.open = o;
    this.asked = [s.doc.offsetAt(s.range.start), s.doc.offsetAt(s.range.end)];
    this.lengths.clear();
    this.draw(o);
    this.mark();
    void vscode.commands.executeCommand("setContext", CONTEXT, true);
    return o;
  }

  private async ask(o: Open, question?: string): Promise<void> {
    const said = o.turns.map((t) => t.text).filter(Boolean).pop();
    const turn: Turn = { ...(question ? { question } : {}), text: "" };
    o.turns.push(turn);
    Object.assign(o, { busy: true, error: undefined, noAgent: false });
    this.draw(o);
    try {
      const s = o.subject;
      await this.host.ensureServer();
      // To explain code its file must be in the project; a question can be about any project.
      const root = o.root || (await this.host.folderFor(vscode.Uri.file(s.file), !o.project));
      if (this.open !== o) return;
      if (!root) return this.close();
      const id = await this.host.projectId(root);
      if (this.open !== o) return;
      o.root = slashed(root);
      // Only to turn cited paths into links: the answer does not wait for it.
      if (!o.files.length) void this.host.files(id).then((f) => { o.files = f.map((p) => slashed(p)); this.soon(o); }, () => {});
      const { from } = linesOf(s.range);
      const r = await fetch(`${this.host.base()}/api/projects/${id}/helper`, {
        method: "POST", headers: { "content-type": "application/json" }, signal: o.stop.signal,
        body: JSON.stringify({
          ...(o.project ? { project: true } : { name: s.name ?? "", line: from }),
          file: s.file || undefined, piece: s.piece, question, said, diff: s.diff, before: (s.tab && changeOf(s.tab, s.file).before) ?? s.before, old: s.old,
          ...(s.file && (s.doc.isDirty || s.doc.uri.scheme !== "file") ? { content: s.doc.getText() } : {}),
        }),
      }).catch((e) => { throw unreachable(e, this.host.base(), "/helper", 0); });
      if (!r.ok || !r.body) {
        o.noAgent = r.status === 503;
        const said = ((await r.json().catch(() => ({}))) as { error?: string }).error;
        throw new Error(r.status === 404 && !said ? "the cognitune server that is running is too old for this. Run \"cognitune: Restart server\"." : said ?? `${r.status} ${r.statusText}`);
      }
      await readHelp(r.body as ReadableStream<Uint8Array>, (m) => {
        if (m.by) this.lastBy = turn.by = m.by;
        turn.text += m.text ?? "";
        this.soon(o);
      });
    } catch (e) {
      if (this.open !== o) return;
      o.error = e instanceof Error ? e.message : String(e);
      this.host.failed(o.project ? "a question" : "Alt+A", e, o.subject.doc.uri);
    }
    if (this.open !== o) return;
    o.busy = false;
    this.soon(o);
  }

  // ---- drawing

  private box(uri: vscode.Uri, line: number, label: string): vscode.CommentThread {
    if (!this.controller) {
      this.controller = vscode.comments.createCommentController("cognitune", "cognitune");
      this.controller.options = { prompt: "Ask more", placeHolder: "Type a follow-up question" };
    }
    const at = new vscode.Range(line - 1, 0, line - 1, 0);
    const t = this.controller.createCommentThread(uri, at, []);
    t.label = label;
    t.canReply = false;
    t.contextValue = "cognitune";
    t.collapsibleState = vscode.CommentThreadCollapsibleState.Expanded;
    this.quiet();
    return t;
  }

  private comment(name: string, md: string): vscode.Comment {
    const body = new vscode.MarkdownString(noPictures(md), true);
    body.isTrusted = { enabledCommands: [GO, CLOSE, SETTINGS] };
    return { author: { name }, body, mode: vscode.CommentMode.Preview };
  }

  private soon(o: Open): void {
    if (this.open !== o) return;
    o.timer ??= setTimeout(() => {
      o.timer = undefined;
      this.draw(o);
    }, Math.max(DRAW_MS, this.quietUntil - Date.now()));
  }

  private quietUntil = 0;
  private quiet(): void {
    this.quietUntil = Date.now() + QUIET_MS;
  }

  private draw(o: Open): void {
    if (this.open !== o) return;
    const s = o.subject;
    const text = (md: string, file: string | undefined, turn = 0, cards = 0) =>
      helpText(md, { files: o.files, root: o.root, file, cards, cardKey: (n) => (places.some((p) => p.key === `${turn}.${n}`) ? `${turn}.${n}` : undefined) });
    const places: Place[] = [];
    const lost: string[] = [];
    /** Where a cited file is; undefined while that is being looked up. */
    const place = (path: string, line: number, near?: string) => {
      const file = resolveCited(path, o.files, o.root, near);
      const uri = file === undefined ? undefined : file === s.file && (o.project || !s.old) ? s.doc.uri : vscode.Uri.file(file);
      const lines = uri ? this.lengthOf(uri, o) : o.files.length || !o.busy ? null : undefined;
      return lines === undefined ? undefined : lines === null || !uri ? null : { uri, file: file!, line: Math.min(line, lines) };
    };
    const said: string[] = [];
    if (o.project) {
      // The texts link to cards further down, so every card gets its place first.
      const write: (() => void)[] = [];
      o.turns.forEach((t, i) => {
        const { intro, cards } = splitCards(t.text);
        const loose: (() => string)[] = [];
        cards.forEach((c, k) => {
          // The last card is still being written: its place may be half a path.
          if (o.busy && i === o.turns.length - 1 && k === cards.length - 1 && !c.text) return;
          const at = c.path ? place(c.path, c.to ?? c.from!) : null;
          if (at === undefined) return;
          if (!at) loose.push(() => `**${c.title}**${c.path ? ` (${c.path}:${c.from})` : ""}\n\n${text(c.text, s.file, i, cards.length)}`);
          else places.push({ key: `${i}.${k + 1}`, uri: at.uri, line: at.line, from: Math.min(c.from!, at.line), label: `${k + 1}. ${c.title}`, body: "" });
          if (at) write.push(() => (places.find((p) => p.key === `${i}.${k + 1}`)!.body = text(c.text, at.file, i, cards.length)));
        });
        write.push(() => (said[i] = [text(intro, s.file, i, cards.length), ...loose.map((f) => f())].filter(Boolean).join("\n\n")));
      });
      write.forEach((f) => f());
    } else {
      const { from, to } = linesOf(s.range);
      const turns = o.turns.map((t, i) => splitHelp(t.text, s.piece ? 0 : from, s.doc.lineCount, !o.busy || i < o.turns.length - 1));
      said.push(...turns.map((t) => text(t.text, s.file)));
      const notes = joinNotes(turns.map((t) => t.notes));
      const own = (n: LineNote) => !n.file || (!s.old && resolveCited(n.file, o.files, o.root, s.file) === s.file);
      for (const n of notes) {
        const at = own(n) ? { uri: s.doc.uri, file: s.file, line: Math.min(n.line, s.doc.lineCount) } : place(n.file!, n.line, s.file);
        if (own(n) && !s.piece && n.line === to) continue;
        if (at === undefined) continue;
        if (at) {
          // The agent may name one line in two ways ("@34", "@src/queue.ts:34"): that is one box.
          const key = `${at.uri.toString()}:${at.line}`, body = text(n.text, at.file), there = places.find((p) => p.key === key);
          if (!there) places.push({ key, uri: at.uri, line: at.line, label: "", body });
          else if (there.body !== body) there.body += `\n\n${body}`;
        } else lost.push(`- ${n.file}:${n.line}: ${text(n.text, s.file)}`);
      }
      places.forEach((p, i) => (p.label = `Note ${i + 1} of ${places.length}`));
    }

    // The boxes: one per place. A place that is already drawn keeps its box, so it does not jump or flicker.
    const keep = new Set(places.map((p) => p.key));
    for (const [key, b] of o.boxes) if (!keep.has(key)) {
      b.thread.dispose();
      o.boxes.delete(key);
    }
    const name = (p: Place) => `${basename(p.uri.path)}:${p.from && p.from < p.line ? `${p.from}-` : ""}${p.line}`;
    places.forEach((p, i) => {
      const next = places[i + 1];
      const body = [
        p.body, "---",
        [goLink(i ? `$(arrow-up) ${name(places[i - 1])}` : "$(arrow-up) Answer", { box: i ? places[i - 1].key : "main" }), ...(next ? [goLink(`$(arrow-down) ${name(next)}`, { box: next.key })] : []), ESC].join(" &nbsp;·&nbsp; "),
      ].join("\n\n");
      const by = o.turns.map((t) => t.by).filter(Boolean).pop() ?? "Agent";
      const drawn = `${p.label}\n${body}\n${by}`;
      let b = o.boxes.get(p.key);
      if (b?.drawn === drawn) return;
      if (!b) o.boxes.set(p.key, (b = { thread: this.box(p.uri, p.line, p.label), drawn }));
      b.drawn = drawn;
      b.thread.label = p.label;
      b.thread.comments = [this.comment(by, body)];
    });
    // Reading order follows the places, whatever order the files were found in.
    o.boxes = new Map(places.map((p) => [p.key, o.boxes.get(p.key)!]));

    const foot = [
      ...(places.length ? [`${o.project ? "Cards" : "Notes"}: ${places.map((p) => goLink(name(p), { box: p.key })).join(", ")}`] : []),
      ESC,
    ].join(" &nbsp;·&nbsp; ");
    const comments: vscode.Comment[] = [];
    const turns: Turn[] = o.turns.length ? o.turns : [{ text: "" }];
    turns.forEach((t, i) => {
      const last = i === turns.length - 1;
      if (t.question && (i || !o.project)) comments.push(this.comment("You", helpText(t.question, { files: [], root: "" })));
      comments.push(this.comment(t.by ?? "cognitune", [
        said[i] ?? "",
        ...(last && lost.length ? [lost.join("\n")] : []),
        ...(last && o.busy ? [`$(loading~spin) ${t.text ? "Writing…" : "Asking your agent…"}`] : []),
        ...(last && o.error ? [`$(error) ${o.error.replace(/\n/g, "  \n")}${o.noAgent ? ` ${settingsLink}` : ""}`] : []),
        ...(last ? ["---", foot] : []),
      ].filter(Boolean).join("\n\n")));
    });
    o.main.comments = comments;
    // Typing a question while text still comes in would lose it on each redraw.
    if (o.main.canReply !== !o.busy) o.main.canReply = !o.busy;
  }

  /** How many lines a file has; null when it cannot be opened, undefined while that is not known yet. */
  private lengthOf(uri: vscode.Uri, o: Open): number | null | undefined {
    const key = uri.toString();
    if (this.lengths.has(key)) return this.lengths.get(key);
    vscode.workspace.openTextDocument(uri).then((d) => d.lineCount, () => null).then((n) => {
      this.lengths.set(key, n);
      this.soon(o);
    });
    return undefined;
  }

  /** What was asked about stays marked, in every editor that shows it. */
  private mark(): void {
    const s = this.open?.subject;
    for (const e of vscode.window.visibleTextEditors) {
      e.setDecorations(this.marked, s && !s.range.isEmpty && e.document.uri.toString() === s.doc.uri.toString() ? [s.range] : []);
    }
  }

  // ---- moving between boxes

  private threads(): vscode.CommentThread[] {
    return this.open ? [this.open.main, ...[...this.open.boxes.values()].map((b) => b.thread)] : [];
  }

  private at = 0;
  private async step(by: 1 | -1, from?: vscode.CommentThread): Promise<void> {
    const all = this.threads();
    const known = from ? all.indexOf(from) : -1;
    const next = Math.min(all.length - 1, Math.max(0, (known >= 0 ? known : this.at) + by));
    if (all[next]) await this.reach(all[next]);
  }

  private async go(to: GoTo): Promise<void> {
    if (to && "box" in to) {
      const t = to.box === "main" ? this.open?.main : this.open?.boxes.get(to.box)?.thread;
      if (t) await this.reach(t);
    } else if (to && typeof to.file === "string" && Number.isInteger(to.line) && to.line > 0) {
      await this.reveal(vscode.Uri.file(to.file), to.line - 1);
    }
  }

  private async reach(t: vscode.CommentThread): Promise<void> {
    this.at = Math.max(0, this.threads().indexOf(t));
    await this.reveal(t.uri, t.range!.end.line);
    // One the reader folded opens again; VS Code only sees a change of the value.
    t.collapsibleState = vscode.CommentThreadCollapsibleState.Collapsed;
    t.collapsibleState = vscode.CommentThreadCollapsibleState.Expanded;
  }

  private async reveal(uri: vscode.Uri, line: number): Promise<void> {
    try {
      // In sight already, maybe as a side of a diff: opening the file would put another tab over it.
      const key = uri.toString();
      const e = vscode.window.visibleTextEditors.find((x) => x.document.uri.toString() === key)
        ?? await vscode.window.showTextDocument(uri, { viewColumn: this.column(), preview: false });
      const at = new vscode.Position(Math.min(line, e.document.lineCount - 1), 0);
      e.selection = new vscode.Selection(at, at);
      e.revealRange(new vscode.Range(at, at), vscode.TextEditorRevealType.InCenter);
    } catch (e) {
      void vscode.window.showErrorMessage(`cognitune: could not open ${basename(uri.path)}: ${(e as Error).message}`);
    }
  }

  /** Files open where the code is, not over the cognitune panel. */
  private column(): vscode.ViewColumn | undefined {
    return vscode.window.activeTextEditor?.viewColumn ?? vscode.window.visibleTextEditors[0]?.viewColumn;
  }
}

/** The path in a `git:` address, which carries it as JSON. */
function gitPart(uri: vscode.Uri): { path?: string; ref?: string } | undefined {
  if (uri.scheme !== "git") return undefined;
  try {
    return JSON.parse(uri.query) as { path?: string; ref?: string };
  } catch {
    return {};
  }
}

/** The diffs a tab shows: one, or in a view of all changes one for each changed file. That view is not in the types. */
function sidesOf(input: unknown): Sides[] {
  if (input instanceof vscode.TabInputTextDiff) return [input];
  const all = (input as { textDiffs?: Partial<Sides>[] } | undefined)?.textDiffs;
  // An added or deleted file has one side only: there is nothing to compare.
  return Array.isArray(all) ? all.filter((d): d is Sides => !!d.original && !!d.modified) : [];
}

/** The file on disk that `uri` is, or is a version of; undefined for output, settings and other text that is no file. */
function fileOf(uri: vscode.Uri): string | undefined {
  const here = localPath(uri);
  if (here) return slashed(here);
  const path = gitPart(uri)?.path;
  if (path) return slashed(vscode.Uri.file(path).fsPath);
  // Other tools' diffs mostly keep the path under a scheme of their own.
  const as = vscode.Uri.file(uri.path);
  return uri.path.startsWith("/") && (vscode.workspace.getWorkspaceFolder(as) || existsSync(as.fsPath)) ? slashed(as.fsPath) : undefined;
}

/**
 * The change a diff tab shows. From git: its two versions, so the agent gets every changed file. Always the
 * two texts too, for a diff that git cannot tell.
 */
function changeOf(tab: Sides, file: string): Pick<Subject, "diff" | "before"> {
  const text = (u: vscode.Uri) => vscode.workspace.textDocuments.find((d) => d.uri.toString() === u.toString())?.getText();
  const from = gitPart(tab.original)?.ref, to = tab.modified.scheme === "file" ? "" : gitPart(tab.modified)?.ref;
  // "" and "~" are git's index.
  const index = (ref: string) => ref === "" || /^~\d?$/.test(ref);
  const diff = from === undefined || to === undefined ? undefined
    : { repo: repoOf(tab.modified.scheme === "file" ? tab.modified : vscode.Uri.file(file)), base: index(from) ? "HEAD" : from, head: tab.modified.scheme === "file" ? "" : index(to) ? "STAGED" : to };
  const before = text(tab.original), now = text(tab.modified);
  return { ...(diff ? { diff } : {}), ...(before !== undefined && now !== undefined ? { before: { file, text: before, now } } : {}) };
}

/** The repository's folder when it is inside the project; the project's own needs no name. */
function repoOf(uri: vscode.Uri): string | undefined {
  interface GitApi { getRepository(uri: vscode.Uri): { rootUri: vscode.Uri } | null }
  const git = vscode.extensions.getExtension<{ getAPI(v: 1): GitApi }>("vscode.git");
  try {
    const repo = git?.isActive ? git.exports.getAPI(1).getRepository(uri)?.rootUri.fsPath : undefined;
    const root = vscode.workspace.getWorkspaceFolder(uri)?.uri.fsPath;
    return repo && root && repo !== root && repo.startsWith(root) ? repo : undefined;
  } catch {
    return undefined; // the git extension is switched off
  }
}
