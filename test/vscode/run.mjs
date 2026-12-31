// Alt+A in a real VS Code window of its own (own profile, no other extensions), with a stand-in agent.
//   npm run build && npm run build:ext && node test/vscode/run.mjs
// Needs the `code` command. `--no-folder`: the checks for a window without a folder; `--agents`: those in the Agents window,
// with `--workspace` the usual ones in an Agents window that has a folder.
// `--hold <folder>`: stop at each picture until <folder>/go-<n> exists.
import { spawn, execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync, appendFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url)), repo = resolve(here, "../..");
const agents = process.argv.includes("--agents"), workspace = process.argv.includes("--workspace");
const bare = process.argv.includes("--no-folder") || (agents && !workspace);
const hold = process.argv.includes("--hold") ? resolve(process.argv[process.argv.indexOf("--hold") + 1]) : "";
const port = 4850 + Math.floor(Math.random() * 100);
const dir = mkdtempSync(join(tmpdir(), "cgvs-")), proj = join(dir, "proj"), user = join(dir, "u/User"), home = join(dir, "home");
cpSync(join(repo, "demo/sample"), proj, { recursive: true });
const git = (...a) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...a], { cwd: proj, stdio: "ignore" });
git("init", "-q"); git("add", "."); git("commit", "-qm", "demo");
const queue = join(proj, "src/queue.ts");
writeFileSync(queue, readFileSync(queue, "utf8").replace("private nextId = 1;", "private nextId = 100;"));
mkdirSync(user, { recursive: true }); mkdirSync(home);
writeFileSync(join(user, "settings.json"), JSON.stringify({ "cognitune.port": port, "git.openRepositoryInParentFolders": "never", "chat.commandCenter.enabled": false, "workbench.startupEditor": "none", ...(process.argv.includes("--agents") ? { "chat.experimental.agentsWindowEditorComments": true, "comments.thread.experimental.style": "floating" } : {}), "workbench.secondarySideBar.defaultVisibility": "hidden", "diffEditor.useInlineViewWhenSpaceIsLimited": false, "telemetry.telemetryLevel": "off", "update.mode": "none" }));
const result = join(dir, "result.json"), log = join(dir, "prompts");
writeFileSync(log, "");
const env = { ...process.env, COGNITUNE_HOME: home, AGENT_LOG: log, TEST_PROJ: proj, TEST_CDP: String(port + 700), TEST_AGENTS: process.argv.includes("--agents") ? "1" : "", TEST_RESULT: result, TEST_HOLD: hold, TEST_AGENT: join(here, "agent.cjs"), TEST_PORT: String(port) };
for (const k of Object.keys(env)) if (k.startsWith("VSCODE_") || k === "ELECTRON_RUN_AS_NODE") delete env[k];
const code = spawn("code", ["--new-window", `--extensionDevelopmentPath=${join(repo, "extension")}`, `--extensionTestsPath=${join(here, bare ? "bare.cjs" : "suite.cjs")}`,
  `--user-data-dir=${join(dir, "u")}`, `--extensions-dir=${join(dir, "x")}`, `--remote-debugging-port=${port + 700}`, "--disable-workspace-trust", "--skip-welcome", "--skip-release-notes", ...(agents ? ["--agents"] : []), ...(bare ? [] : [proj])], { env, stdio: "ignore" });
code.on("exit", () => {});
for (let i = 0; i < (hold ? 1800 : 900) && !existsSync(result); i++) await new Promise((r) => setTimeout(r, 300));
if (!existsSync(result)) { console.log("no result: VS Code did not run the checks"); process.exit(1); }
const { checks } = JSON.parse(readFileSync(result, "utf8"));
for (const [ok, what, got] of checks) console.log(`${ok ? "ok  " : "FAIL"} ${what}${ok ? "" : `\n     got: ${JSON.stringify(got)}`}`);
process.exit(checks.every((c) => c[0]) ? 0 : 1);
