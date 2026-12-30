// A window with no folder open: which project is asked for in a list.
const vscode = require("vscode"), { mkdirSync, readFileSync, writeFileSync, existsSync } = require("node:fs"), { join } = require("node:path");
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

    await show("src/queue.ts");
    run("cognitune.help");
    ok(await until(() => fetch(`${api}/health`).then((r) => r.ok, () => false), 25000), "the server starts without a folder");
    await send("/settings", "PUT", { "agent.mode": "claude", "agent.claudeCommand": TEST_AGENT });
    await sleep(1500);
    ok(help.boxes()?.busy && !(await roots()).length, "Alt+A waits for a project, and adds none by itself", [help.boxes(), await roots()]);
    await hold("1-explain");
    await run("workbench.action.closeQuickOpen");
    ok(await until(() => help.boxes() === null, 3000), "closing the list closes the answer", help.boxes());

    await show("src/queue.ts");
    run("cognitune.help");
    await sleep(1500);
    await run("workbench.action.acceptSelectedQuickOpenItem");
    let b = await settle();
    ok(/holds jobs/.test(b?.main.text[0]) && b.others.length === 2, "the first choice is the file's own folder; the answer comes with its notes", b);
    ok((await roots()).length === 1 && (await roots())[0].endsWith("/proj"), "that folder is now a project", await roots());

    await show("src/worker.ts");
    run("cognitune.help");
    b = await settle();
    ok(b && !/\$\(error\)/.test(b.main.text[0]), "another file of a known project: not asked again", b);
    await run("cognitune.help.close");

    // A question may be about any project.
    const other = join(proj, "../other"), loose = join(proj, "../loose");
    for (const d of [other, loose]) mkdirSync(d);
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
  } catch (e) {
    ok(false, "the run", String(e?.stack ?? e));
  }
  writeFileSync(TEST_RESULT, JSON.stringify({ checks }));
};
