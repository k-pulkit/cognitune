// A window with no folder open: which project is asked for in a list.
const vscode = require("vscode"), { mkdirSync, readFileSync, writeFileSync, existsSync } = require("node:fs"), { join } = require("node:path");
const { boxesOnScreen } = require("./dom.cjs"), { picked } = require("./picked.cjs");
const sleep = (n) => new Promise((r) => setTimeout(r, n));
const { TEST_RESULT, TEST_HOLD, TEST_AGENT, TEST_PORT, AGENT_LOG, TEST_PROJ: proj } = process.env;
const checks = [];
const ok = (v, what, got) => checks.push([!!v, what, v ? undefined : got ?? null]);
const until = async (f, ms = 15000) => { for (let i = 0; i < ms / 50; i++) { const v = await f(); if (v) return v; await sleep(50); } return undefined; };
const run = (c, ...a) => vscode.commands.executeCommand(c, ...a);
const hold = async (n) => { if (!TEST_HOLD) return; writeFileSync(join(TEST_HOLD, "at"), n); await until(() => existsSync(join(TEST_HOLD, `go-${n}`)), 240000); };
const api = `http://127.0.0.1:${TEST_PORT}/api`;
const send = (path, method, body) => fetch(api + path, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.json());
const roots = async () => (await fetch(`${api}/projects`).then((r) => r.json())).map((p) => p.root);
const prompts = () => readFileSync(AGENT_LOG, "utf8").trim().split("\n").filter(Boolean);

exports.run = async () => {
  try {
    ok(!vscode.workspace.workspaceFolders?.length, "no folder is open", vscode.workspace.workspaceFolders);
    // Not in the types: true in the Agents window.
    ok(!!vscode.workspace.isAgentManaged === !!process.env.TEST_AGENTS, `in ${process.env.TEST_AGENTS ? "the Agents window" : "a plain window"}`, vscode.workspace.isAgentManaged);
    const { help } = await vscode.extensions.getExtension("k-pulkit.cognitune").activate();
    const settle = () => until(async () => { const b = help.boxes(); if (!b || b.busy) return false; await sleep(200); return help.boxes(); });
    const show = async (f) => { const e = await vscode.window.showTextDocument(vscode.Uri.file(join(proj, f)), { preview: false }); e.selection = new vscode.Selection(16, 14, 16, 14); };

    // Next to the project, in no repository.
    mkdirSync(join(proj, "../loose"), { recursive: true });
    writeFileSync(join(proj, "../loose/a.ts"), readFileSync(join(proj, "src/queue.ts"), "utf8"));
    await show("../loose/a.ts");
    run("cognitune.help");
    ok(await until(() => fetch(`${api}/health`).then((r) => r.ok, () => false), 25000), "the server starts without a folder");
    await send("/settings", "PUT", { "agent.mode": "claude", "agent.claudeCommand": TEST_AGENT });
    await sleep(1500);
    ok(help.boxes()?.busy && !(await roots()).length, "for a file in no repository Alt+A waits for a project, and adds none by itself", [help.boxes(), await roots()]);
    await hold("1-explain");
    await run("workbench.action.closeQuickOpen");
    ok(await until(() => help.boxes() === null, 3000), "closing the list closes the answer", help.boxes());

    await show("src/queue.ts");
    run("cognitune.help");
    let b = await settle();
    ok(/holds jobs/.test(b?.main.text[0]) && b.others.length === 2, "a file in a repository is explained with no question asked, with its notes", b);
    ok((await roots()).length === 1 && (await roots())[0].endsWith("/proj"), "its repository is the project", await roots());

    await show("src/queue.ts");
    if (process.env.TEST_AGENTS) {
      const boxes = (v) => vscode.workspace.getConfiguration().update("chat.experimental.agentsWindowEditorComments", v, vscode.ConfigurationTarget.Global);
      await boxes(false);
      run("cognitune.help");
      await sleep(600);
      ok(help.boxes() === null, "where the Agents window draws no boxes, no agent is asked for an answer nobody sees", help.boxes());
      await run("notifications.clearAll");
      await boxes(true);
      await sleep(300);
    }

    // VS Code adds its reply button twice when a box is updated while that button is being made: when the box
    // appears, and when its editor is shown again.
    const seen = [];
    const look = async () => { const main = (await boxesOnScreen()).find((x) => x.title === "inFlight"); seen.push(main ? `${main.asks} ${main.actions.join("+")}` : "none"); };
    const busy = async (ms) => { for (const t = Date.now(); Date.now() - t < ms && help.open;) { help.open.turns[0] && (help.open.turns[0].text += " "); help.soon(help.open); await sleep(3); } };
    for (let i = 0; i < 4; i++) {
      run("cognitune.help");
      await until(() => help.boxes());
      await busy(900);
      await settle();
      await sleep(400);
      await look();
      await vscode.window.showTextDocument(vscode.Uri.file(join(proj, "src/worker.ts")), { preview: false });
      await sleep(200);
      const back = show("src/queue.ts");
      await busy(900);
      await back;
      await sleep(400);
      await look();
      await run("cognitune.help.close");
    }
    ok(seen.every((x) => x === (process.env.TEST_AGENTS ? "1 codicon-arrow-up+codicon-arrow-down+codicon-review-comment-close" : "1 codicon-arrow-up+codicon-arrow-down+codicon-close+codicon-review-comment-collapse")), "one ask button and one X on the box, every time", seen);

    await show("src/worker.ts");
    run("cognitune.help");
    b = await settle();
    ok(b && !/\$\(error\)/.test(b.main.text[0]), "another file of a known project: not asked again", b);
    await run("cognitune.help.close");

    // A question may be about any project.
    const other = join(proj, "../other"), loose = join(proj, "../loose");
    mkdirSync(other);
    writeFileSync(join(loose, "a.ts"), "export const a = 1;\n");
    writeFileSync(join(other, "b.ts"), "export const b = 1;\n");
    await send("/projects", "POST", { root: other, name: "Other" });
    await vscode.window.showTextDocument(vscode.Uri.file(join(loose, "a.ts")), { preview: false });
    help.input = async () => "What is here?";
    const n = prompts().length;
    run("cognitune.help.ask");
    await sleep(1500);
    await hold("2-question");
    await run("workbench.action.quickOpenSelectNext");
    await run("workbench.action.acceptSelectedQuickOpenItem");
    await until(() => prompts().length > n);
    ok(/b\.ts/.test(prompts().at(-1)) && !(await roots()).some((r) => r.endsWith("/loose")), "a question goes to the project picked from the list", [prompts().at(-1), await roots()]);
    await settle();
    await run("cognitune.help.close");

    await run("workbench.action.closeAllEditors");
    const opened = run("cognitune.open");
    await sleep(1500);
    await hold("3-open");
    await run("workbench.action.closeQuickOpen");
    await opened;
    ok(!vscode.window.tabGroups.all.flatMap((g) => g.tabs).length, "closing the list opens nothing");
    run("cognitune.open");
    await sleep(1500);
    await run("workbench.action.acceptSelectedQuickOpenItem");
    ok(await until(() => vscode.window.tabGroups.all.flatMap((g) => g.tabs).some((t) => /cognitune/i.test(t.label)), 5000), "picking a project opens it in the panel");

    await run("workbench.action.closeAllEditors");
    const picking = run("cognitune.pickProject");
    await sleep(1200);
    await hold("4-pick");
    await run("workbench.action.acceptSelectedQuickOpenItem");
    await picking;
    ok(await until(() => vscode.window.tabGroups.all.flatMap((g) => g.tabs).some((t) => /cognitune/i.test(t.label)), 5000), "\"Open a project…\" opens the picked one");

    // Nothing open, as in a new Agents window: the project, the question, and a page for the answer.
    await run("workbench.action.closeAllEditors");
    help.input = async () => "What happens to a job that keeps failing?";
    const before = prompts().length;
    run("cognitune.help.ask");
    await sleep(1500);
    for (let i = (await roots()).findIndex((r) => r.endsWith("/proj")); i > 0; i--) await run("workbench.action.quickOpenSelectNext");
    await run("workbench.action.acceptSelectedQuickOpenItem");
    b = await settle();
    ok(prompts().length === before + 1 && !/ON SCREEN|=== FILE/.test(prompts().at(-1)) && /PROJECT QUESTION/.test(prompts().at(-1)), "Alt+S with no file open asks for the project, then answers", prompts().slice(before));
    ok(b?.main.scheme === "cognitune-question" && b.others.map((o) => `${o.file}:${o.line}`).join() === "worker.ts:16,queue.ts:53", "the answer has a page of its own, and its cards are in the code", b);
    await sleep(500);
    const seenBoxes = await boxesOnScreen();
    ok(seenBoxes.some((x) => x.title.startsWith("What happens to a job")), "and it is on the screen", seenBoxes);
    await hold("5-page");
    await run("cognitune.help.close");
    ok(await until(() => !vscode.window.tabGroups.all.flatMap((g) => g.tabs).length, 3000), "closing the answer closes its page");

    await picked({ help, proj, prompts, ok, hold: TEST_HOLD && hold });

    // A folder of repositories that depend on each other, used as a project before.
    const many = join(proj, "../many");
    for (const r of ["api", "web"]) {
      mkdirSync(join(many, r, ".git"), { recursive: true });
      writeFileSync(join(many, r, "a.ts"), "export const total = 1;\n");
    }
    await send("/projects", "POST", { root: many, name: "Many" });
    const e = await vscode.window.showTextDocument(vscode.Uri.file(join(many, "web/a.ts")), { preview: false });
    e.selection = new vscode.Selection(0, 14, 0, 14);
    const had = prompts().length;
    run("cognitune.help");
    await until(() => prompts().length > had);
    ok(/REPOSITORY: web\//.test(prompts().at(-1)) && /AT: web\/a\.ts:1/.test(prompts().at(-1)) && !(await roots()).some((r) => r.endsWith("/web")), "a repository in a known folder of several: the agent has the folder, and starts in the repository", [prompts().at(-1), await roots()]);
    await settle();
  } catch (e) {
    ok(false, "the run", String(e?.stack ?? e));
  }
  writeFileSync(TEST_RESULT, JSON.stringify({ checks }));
};
