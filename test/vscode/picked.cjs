// Selected lines, pressed once and twice, in a file and in diffs. Run in a normal window and in the Agents window.
const vscode = require("vscode"), { join } = require("node:path");
const { boxesOnScreen } = require("./dom.cjs");
const sleep = (n) => new Promise((r) => setTimeout(r, n));
const run = (c, ...a) => vscode.commands.executeCommand(c, ...a);
const until = async (f, ms = 8000) => { for (let i = 0; i < ms / 50; i++) { const v = await f(); if (v) return v; await sleep(50); } return undefined; };

const plain = (p) => { try { const v = JSON.parse(p); return typeof v === "string" ? v : p; } catch { return p; } };

exports.picked = async ({ help, proj, prompts: raw, ok, hold }) => {
  const prompts = () => raw().map(plain);
  const file = vscode.Uri.file(join(proj, "src/queue.ts"));
  await vscode.extensions.getExtension("vscode.git").activate();
  const git = vscode.extensions.getExtension("vscode.git").exports.getAPI(1);
  if (!git.repositories.length) await git.openRepository?.(vscode.Uri.file(proj));
  const old = git.toGitUri(file, "HEAD"), input = help.input;
  const editor = (u) => vscode.window.visibleTextEditors.find((e) => e.document.uri.toString() === u.toString());
  const settle = () => until(async () => { const b = help.boxes(); if (!b || b.busy) return false; await sleep(250); return help.boxes(); });

  /** Select lines `first`-19 on the side `u`, press each shortcut, and say what the agent was sent. */
  const both = async (where, u, side, first = 17) => {
    const e = await until(() => editor(u), 4000);
    if (!e) return ok(false, `${where}: the editor is there`, vscode.window.visibleTextEditors.map((x) => x.document.uri.toString()));
    const pick = async () => {
      if (side) {
        const to = `workbench.action.compareEditor.focus${side}Side`;
        // Only a window in front tells an extension that the cursor is on the old side.
        await until(() => vscode.window.state.focused, 90000);
        await run(to); await sleep(300);
        for (let i = 0; i < 20 && vscode.window.activeTextEditor?.document.uri.toString() !== u.toString(); i++) { await run(to); await sleep(300); }
      }
      e.selection = new vscode.Selection(first - 1, 0, 18, e.document.lineAt(18).text.length);
      await sleep(150);
    };
    for (const how of ["Alt+A", "Alt+A twice", "Alt+S"]) {
      await pick();
      const n = prompts().length;
      let box;
      help.input = async (o) => { box = o; return "Why three fields?"; };
      run(how === "Alt+S" ? "cognitune.help.ask" : "cognitune.help");
      if (how === "Alt+A twice") { await sleep(150); run("cognitune.help"); }
      await until(() => prompts().length > n);
      const b = await settle(), sent = prompts().slice(n).at(-1) ?? "";
      const seen = (await boxesOnScreen()).length;
      const good = {
        "one prompt": prompts().length === n + 1, "the lines": sent.includes(`SELECTED CODE: src/queue.ts:${first}-19`), kind: /^PROJECT QUESTION$/m.test(sent) === (how === "Alt+S"),
        question: /^QUESTION: Why three fields\?$/m.test(sent) === (how !== "Alt+A"), "the box": how !== "Alt+A twice" || box?.title.includes(`lines ${first}-19 of queue.ts`),
        "the change": !side && !/changes/.test(where) || /^IN A DIFF$/m.test(sent) && prompts().some((p) => /=== CHANGE src\/queue\.ts/.test(p)), side: /removed code, old line/.test(sent) === (u === old),
        "a box on that text": b?.main.scheme === u.scheme, "on screen": seen > 0,
      };
      ok(Object.values(good).every(Boolean), `${where}, ${how} on selected lines`, [good, box?.title, b?.main, sent.slice(-400)]);
      if (how === "Alt+A twice") await hold?.(`p-${where.replace(/\W+/g, "-")}`);
      await run("cognitune.help.close");
    }
  };

  await vscode.window.showTextDocument(file, { preview: false });
  await both("a file", file);
  await run("vscode.diff", old, file, "queue.ts (change)");
  await sleep(1200);
  await both("a diff, new side", file, "Primary");
  await both("a diff, old side", old, "Secondary");
  await run("workbench.action.closeAllEditors");
  await run("vscode.changes", "All changes", [[file, old, file]]);
  await sleep(1500);
  await both("all changes, new side", file, undefined, 16);
  // No command puts the cursor in the old side of this view: what it would ask is checked instead.
  const e = editor(old);
  if (e) e.selection = new vscode.Selection(16, 0, 18, 5);
  await sleep(200);
  const s = e && help.subject(e);
  ok(s?.old && s.piece?.side === "old" && s.piece.from === 17 && s.diff?.base === "HEAD" && s.before?.text !== s.before?.now, "all changes, old side: the lines and the change", s && { old: s.old, piece: s.piece, diff: s.diff });
  help.input = input;
  await run("workbench.action.closeAllEditors");
};
