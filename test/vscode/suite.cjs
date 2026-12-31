const vscode = require("vscode"), { appendFileSync, existsSync, readFileSync, writeFileSync } = require("node:fs"), { join } = require("node:path");
const sleep = (n) => new Promise((r) => setTimeout(r, n));
const { TEST_RESULT, TEST_HOLD, TEST_AGENT, TEST_PORT, AGENT_LOG } = process.env;
const checks = [];
const ok = (v, what, got) => checks.push([!!v, what, v ? undefined : got ?? null]);
const until = async (f, ms = 15000) => { for (let i = 0; i < ms / 50; i++) { const v = await f(); if (v) return v; await sleep(50); } return undefined; };
const hold = async (n) => { if (!TEST_HOLD) return; writeFileSync(join(TEST_HOLD, "at"), n); await until(() => existsSync(join(TEST_HOLD, `go-${n}`)), 240000); };
const run = (c, ...a) => vscode.commands.executeCommand(c, ...a);
const prompts = () => readFileSync(AGENT_LOG, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l));

exports.run = async () => {
  // `code --agents <folder>` may open a normal window next to the Agents window: only one of them runs the checks.
  if (process.env.TEST_AGENTS && !vscode.workspace.isAgentManaged) return new Promise(() => {});
  try {
    const { help } = await vscode.extensions.getExtension("k-pulkit.cognitune").activate();
    ok(await until(() => vscode.workspace.workspaceFolders?.length, 20000), "the window has a folder"); // the Agents window gets it late
    ok(!!vscode.workspace.isAgentManaged === !!process.env.TEST_AGENTS, `in ${process.env.TEST_AGENTS ? "the Agents window" : "a normal window"}`);
    const root = vscode.workspace.workspaceFolders[0].uri, at = (f) => vscode.Uri.joinPath(root, "src", f);
    const settle = (n = 0) => until(async () => { const b = help.boxes(); if (!b || b.busy || b.main.text.join("").includes("spin") || b.others.length < n) return false; await sleep(250); return help.boxes(); });
    const put = (e, l, c, l2 = l, c2 = c) => { e.selection = new vscode.Selection(l - 1, c, l2 - 1, c2); };

    // The first press starts the server; then the stand-in becomes the agent.
    let e = await vscode.window.showTextDocument(at("queue.ts"));
    const api = `http://127.0.0.1:${TEST_PORT}/api`;
    const agent = (s) => fetch(`${api}/settings`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(s) }).then((r) => r.status);
    await run("cognitune.open");
    await until(() => fetch(`${api}/health`).then((r) => r.ok, () => false), 25000);
    await agent({ "agent.mode": "claude", "agent.claudeCommand": "/no/such/claude" });
    await run("workbench.action.closeAllEditors");
    e = await vscode.window.showTextDocument(at("queue.ts"));
    put(e, 17, 14);
    await run("cognitune.help");
    let b = await settle();
    ok(/\$\(error\)/.test(b?.main.text[0]) && b.main.reply, "an agent that cannot start: the reason is in the box", b);
    await agent({ "agent.claudeCommand": TEST_AGENT });

    e = await vscode.window.showTextDocument(at("queue.ts"));
    put(e, 17, 14);
    run("cognitune.help");
    b = await until(() => help.boxes());
    ok(b?.main.line === 17 && b.main.label === "inFlight" && /Asking/.test(b.main.text[0]), "Alt+A: a box under the name at once", b);
    b = await settle(2);
    ok(b?.main.by[0] === "Claude Code CLI" || /Claude/.test(b?.main.by[0]), "it names the agent", b);
    ok(/holds jobs/.test(b?.main.text[0]) && !/@34/.test(b.main.text[0]) && /\*\*Esc\*\*/.test(b.main.text[0]), "the answer without its notes, and how to close it", b);
    ok(b?.others.map((o) => `${o.file}:${o.line} ${o.label}`).join() === "queue.ts:34 Note 1 of 2,worker.ts:15 Note 2 of 2", "notes on their lines, in another file too", b);
    ok(/gone\.ts:3/.test(b?.main.text[0]), "a note in a file that is gone is said in the box", b);
    await hold("1-answer");
    await vscode.window.showTextDocument(at("backoff.ts"), { preview: false });
    await sleep(300);
    await vscode.window.showTextDocument(at("queue.ts"), { preview: false });
    ok(help.boxes()?.others.length === 2, "it stays through a tab switch", help.boxes());
    await run("cognitune.help.go", { box: b.others.length && `${at("worker.ts").toString()}:15` });
    ok(vscode.window.activeTextEditor?.document.uri.path.endsWith("worker.ts") && vscode.window.activeTextEditor.selection.active.line === 14, "a note's link goes to it", vscode.window.activeTextEditor?.document.uri.path);
    await hold("2-note");
    await run("cognitune.help.go", { box: "main" });
    help.more({ thread: help.open.main, text: "How many tries?" });
    b = await settle(3);
    ok(b?.main.by.join() === [b?.main.by[0], "You", b?.main.by[0]].join() && /Three/.test(b.main.text[2]) && b.others.length === 3, "a follow-up in the box; its note joins the others", b);
    ok(b?.others.filter((o) => o.line === 34).length === 1 && /taken[^]*Counted again/.test(b.others.find((o) => o.line === 34).text[0]), "two notes on one line share a box", b);
    ok(/YOU SAID: `inFlight`[^]*QUESTION: How many tries\?/.test(prompts().at(-1)), "the agent gets the answer it is about", prompts().at(-1));
    await run("cognitune.help.close");
    ok(help.boxes() === null, "close removes everything");

    // Unsaved edits
    e = await vscode.window.showTextDocument(at("queue.ts"));
    await e.edit((x) => x.insert(new vscode.Position(0, 0), "// not saved\n"));
    put(e, 48, 4, 53, 28);
    await run("cognitune.help");
    b = await settle();
    ok(b?.main.label === "Selected code, lines 48-53", "selected code: its lines", b);
    ok(/^1\| \/\/ not saved$/m.test(prompts().at(-1)) && /^SELECTED CODE: src\/queue\.ts:48-53$/m.test(prompts().at(-1)), "unsaved edits are sent as they are on screen", prompts().at(-1));
    await hold("3-selection");
    await e.edit((x) => x.insert(new vscode.Position(0, 0), "// one more\n"));
    help.more({ thread: help.open.main, text: "And after an edit?" });
    await settle();
    ok(/^SELECTED CODE: src\/queue\.ts:49-54$/m.test(prompts().at(-1)), "a follow-up after an edit is about the same code", prompts().at(-1));
    await run("undo");
    await run("undo");
    await vscode.workspace.saveAll();

    // Twice
    e = await vscode.window.showTextDocument(at("queue.ts"));
    put(e, 17, 14);
    const before = prompts().length, input = help.input;
    let title;
    help.input = async (o) => { title = o.title; return "What happens to a job that keeps failing?"; };
    run("cognitune.help.ask");
    b = await settle(2);
    help.input = input;
    ok(/Claude.*about this project/.test(title), "Alt+S: a question box that names the agent", title);
    ok(prompts().length === before + 1 && /^ON SCREEN: src\/queue\.ts$/m.test(prompts().at(-1)), "one question, with the open file", prompts().slice(before));
    ok(b?.others.map((o) => `${o.file}:${o.line} ${o.label}`).join() === "worker.ts:16 1. The worker reports the failure,queue.ts:53 2. The queue decides", "each card on its own lines", b);
    ok(/card 2\]\(command:cognitune\.help\.go/.test(b?.main.text[0]) && /card 2\]\(command/.test(b.others[0].text[0]), "the answer and the cards link to cards", b);
    ok(/worker\.ts:13-16\]/.test(b?.main.text[0]), "a card's link says its lines", b);
    await run("cognitune.help.go", { box: "main" });
    await hold("4-cards");
    await run("cognitune.help.close");

    // Diffs
    await vscode.extensions.getExtension("vscode.git").activate();
    const g = vscode.extensions.getExtension("vscode.git").exports.getAPI(1), f = at("queue.ts");
    await until(() => g.repositories.length);
    const diff = async (l, r) => { await run("vscode.diff", l, r, "queue.ts (change)"); await sleep(1200); return (u) => vscode.window.visibleTextEditors.find((x) => x.document.uri.toString() === u.toString()); };
    const old = g.toGitUri(f, "HEAD");
    let side = await diff(old, f);
    const focus = async (u) => {
      const to = u === old ? "workbench.action.compareEditor.focusSecondarySide" : "workbench.action.compareEditor.focusPrimarySide";
      // Only a window in front tells an extension that the cursor is on the old side.
      await until(() => vscode.window.state.focused, 90000);
      await run(to); await sleep(300);
      for (let i = 0; i < 20 && vscode.window.activeTextEditor?.document.uri.toString() !== u.toString(); i++) { await run(to); await sleep(300); }
    };
    await focus(f);
    put(side(f), 18, 12);
    await run("cognitune.help");
    b = await settle(1);
    ok(b?.main.scheme === "file" && b.main.line === 18, "in a diff, the new side", b);
    ok(/^IN A DIFF$/m.test(prompts().at(-1)) && /=== CHANGE src\/queue\.ts ===[^]*nextId = 100/.test(prompts().at(-1)), "the change goes with it", prompts().at(-1));
    await hold("5-diff");
    await focus(old);
    put(side(old), 18, 12);
    await run("cognitune.help");
    b = await settle(1);
    ok(b?.main.scheme === "git" && b.others[0]?.scheme === "git" && b.others[0].line === 24, "the old side: the box and its notes stay on it", b);
    ok(/OLD version/.test(prompts().at(-1)) && /^AT: src\/queue\.ts:18 \(in the old version\)$/m.test(prompts().at(-1)), "the agent knows it is the old version", prompts().at(-1));
    await hold("6-old");

    // A diff made by a tool
    const texts = { "/a": "", "/b": "" };
    const sub = vscode.workspace.registerTextDocumentContentProvider("tool", { provideTextDocumentContent: (u) => texts[u.query] });
    const w = await vscode.workspace.openTextDocument(at("worker.ts"));
    texts["/a"] = w.getText(); texts["/b"] = w.getText().replace("concurrency = 2", "concurrency = 9");
    const [l, r] = ["/a", "/b"].map((q) => vscode.Uri.from({ scheme: "tool", path: at("worker.ts").path, query: q }));
    side = await diff(l, r);
    await focus(r);
    put(side(r), 4, 26);
    await run("cognitune.help");
    b = await settle();
    ok(b?.main.scheme === "tool" && /=== CHANGE src\/worker\.ts ===[^]*concurrency = 9/.test(prompts().at(-1)), "a tool's own diff: its change goes with it", [b, prompts().at(-1)]);
    sub.dispose();
    await run("cognitune.help.close");
    await run("workbench.action.closeAllEditors");
    await require("./picked.cjs").picked({ help, proj: root.fsPath, prompts, ok, hold: process.env.TEST_HOLD && hold });
  } catch (e) {
    ok(false, "the run", String(e?.stack ?? e));
  }
  writeFileSync(TEST_RESULT, JSON.stringify({ checks }));
};
