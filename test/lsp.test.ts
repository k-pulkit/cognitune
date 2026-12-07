import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import type { IncomingMessage } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { findPython } from "../src/core/lsp/env.js";
import { frame, FrameReader } from "../src/core/lsp/framing.js";
import { languageOf } from "../src/core/lsp/languages.js";
import { resolveLaunch } from "../src/core/lsp/resolve.js";
import { clipBytes, CLOSE_SERVER_STOPPED, LspSession, type Peer } from "../src/core/lsp/session.js";
import { Store } from "../src/core/store.js";
import { createApi } from "../src/server/app.js";
import { fileUri, pathOf } from "../web/src/lib/lsp/workspace.js";
import { SPECS, uriOf, type ServerSpec } from "../src/core/lsp/specs.js";
import { sameOrigin } from "../src/server/lsp.js";

const tmp = (p: string) => mkdtempSync(join(tmpdir(), p));
const FAKE = join(__dirname, "fixtures", "fake-lsp.mjs");

describe("LSP framing", () => {
  it("reads messages however the chunks split, including multi-byte text", () => {
    const got: string[] = [];
    const r = new FrameReader((m) => got.push(m));
    const a = frame(JSON.stringify({ text: "héllo ✓" }));
    const b = frame(JSON.stringify({ n: 2 }));
    const all = Buffer.concat([a, b]);
    for (let i = 0; i < all.length; i += 7) r.push(all.subarray(i, i + 7));
    expect(got.map((m) => JSON.parse(m))).toEqual([{ text: "héllo ✓" }, { n: 2 }]);
  });
});

describe("project facts", () => {
  it("finds the nearest venv between a folder and the project root", () => {
    const root = tmp("cognitune-env-");
    const pkg = join(root, "packages", "app");
    mkdirSync(join(root, ".venv", "bin"), { recursive: true });
    mkdirSync(join(pkg, ".venv", "bin"), { recursive: true });
    writeFileSync(join(root, ".venv", "bin", "python"), "");
    expect(findPython(root, pkg)).toBe(join(root, ".venv", "bin", "python"));
    writeFileSync(join(pkg, ".venv", "bin", "python"), "");
    expect(findPython(root, pkg)).toBe(join(pkg, ".venv", "bin", "python"));
    expect(findPython(tmp("cognitune-env-none-"))).toBeNull();
  });

  it("maps file extensions to languages", () => {
    expect(languageOf("/a/b.py")).toEqual({ lang: "python", languageId: "python" });
    expect(languageOf("/a/README.md")).toBeNull();
  });
});

describe("finding a language server", () => {
  const spec = SPECS.python;
  it("uses the Settings command, then PATH, then the managed install", () => {
    const home = tmp("cognitune-home-");
    expect(resolveLaunch(home, spec, "/opt/pyright-langserver --verbose")).toMatchObject({ command: "/opt/pyright-langserver", args: ["--verbose", "--stdio"] });

    const bin = tmp("cognitune-bin-");
    writeFileSync(join(bin, spec.bin), "#!/bin/sh\n");
    chmodSync(join(bin, spec.bin), 0o755);
    const path = process.env.PATH;
    process.env.PATH = `${bin}:${path}`;
    try {
      expect(resolveLaunch(home, spec)?.command).toBe(join(bin, spec.bin));
    } finally {
      process.env.PATH = path;
    }

    const pkg = join(home, "lsp", "python", "node_modules", "pyright");
    mkdirSync(join(pkg, "dist"), { recursive: true });
    writeFileSync(join(pkg, "package.json"), JSON.stringify({ bin: { "pyright-langserver": "dist/langserver.js" } }));
    writeFileSync(join(pkg, "dist", "langserver.js"), "");
    const onPath = process.env.PATH;
    process.env.PATH = "/nonexistent";
    try {
      expect(resolveLaunch(home, spec)).toMatchObject({ command: process.execPath, args: [join(pkg, "dist", "langserver.js"), "--stdio"] });
    } finally {
      process.env.PATH = onPath;
    }
  });
});

describe("the session adapter", () => {
  const root = tmp("cognitune-proj-");
  mkdirSync(join(root, "repo-a", ".venv", "bin"), { recursive: true });
  writeFileSync(join(root, "repo-a", ".venv", "bin", "python"), "");
  const spec: ServerSpec = { ...SPECS.python, args: [] };

  function start() {
    const got: Record<string, unknown>[] = [];
    const closed: { code: number; reason: string }[] = [];
    let ended = 0;
    const peer: Peer = { send: (m) => got.push(JSON.parse(m)), close: (code, reason) => closed.push({ code, reason }) };
    const s = new LspSession(peer, spec, { root, folders: [root, join(root, "repo-a")] }, { command: process.execPath, args: [FAKE], label: "fake" }, () => ended++);
    const until = async (ok: () => boolean) => {
      for (let i = 0; i < 200 && !ok(); i++) await new Promise((r) => setTimeout(r, 10));
      expect(ok()).toBe(true);
    };
    return { s, got, closed, until, ended: () => ended };
  }

  it("gives initialize the project's folders and answers settings requests itself", async () => {
    const t = start();
    t.s.fromPeer(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { processId: null, rootUri: null, capabilities: {} } }));
    await t.until(() => t.got.length > 0);
    const echo = (t.got[0].result as { echo: { rootUri: string; workspaceFolders: { uri: string }[]; capabilities: { workspace: { configuration: boolean } } } }).echo;
    expect(echo.rootUri).toBe(uriOf(root));
    expect(echo.workspaceFolders.map((f) => f.uri)).toEqual([uriOf(root), uriOf(join(root, "repo-a"))]);
    expect(echo.capabilities.workspace.configuration).toBe(true);

    t.s.fromPeer(JSON.stringify({ jsonrpc: "2.0", method: "initialized", params: { scope: uriOf(join(root, "repo-a")) } }));
    await t.until(() => t.got.some((m) => m.method === "test/configAnswer"));
    const answer = t.got.find((m) => m.method === "test/configAnswer")!.params as [{ pythonPath?: string }, { diagnosticMode: string }];
    expect(answer[0].pythonPath).toBe(join(root, "repo-a", ".venv", "bin", "python"));
    expect(answer[1].diagnosticMode).toBe("openFilesOnly");
    // The configuration request itself never reached the browser.
    expect(t.got.some((m) => m.method === "workspace/configuration")).toBe(false);

    t.s.close();
    await t.until(() => t.ended() === 1);
    expect(t.closed).toEqual([]); // the browser closed first, so it is not told
  });

  it("tells the browser when the server stops on its own", async () => {
    const t = start();
    t.s.fromPeer(JSON.stringify({ jsonrpc: "2.0", method: "test/crash" }));
    await t.until(() => t.closed.length === 1);
    expect(t.closed[0].code).toBe(CLOSE_SERVER_STOPPED);
    expect(t.closed[0].reason).toContain("exit 3");
    expect(t.ended()).toBe(1);
  });
});

describe("robustness", () => {
  it("cuts a close reason to 123 bytes at a character boundary", () => {
    const r = clipBytes("Pyright stopped: Überprüfung fehlgeschlagen – é".repeat(5), 123);
    expect(Buffer.byteLength(r)).toBeLessThanOrEqual(123);
    expect(r.endsWith("\uFFFD")).toBe(false);
  });

  it("ignores malformed messages instead of crashing", async () => {
    const got: unknown[] = [];
    const s = new LspSession({ send: (m) => got.push(JSON.parse(m)), close: () => {} }, { ...SPECS.python, args: [] }, { root: tmpdir(), folders: [tmpdir()] }, {
      command: process.execPath, args: [FAKE], label: "fake",
    });
    expect(() => {
      s.fromPeer("null");
      s.fromPeer("[1]");
      s.fromPeer("{not json");
      s.fromPeer(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize" })); // no params at all
    }).not.toThrow();
    for (let i = 0; i < 100 && !got.length; i++) await new Promise((r) => setTimeout(r, 10));
    expect(got.length).toBe(1); // the bare initialize still got through, with the project's folders
    s.close();
  });

  it("encodes file URIs so #, %, @ and spaces survive the round trip", () => {
    for (const p of ["/x/C#/a.py", "/x/100%/b.ts", "/x/node_modules/@types/node/index.d.ts", "/x/my app/c.yaml"]) {
      expect(pathOf(fileUri(p))).toBe(p);
    }
    expect(pathOf("file:///x/node_modules/%40types/n.d.ts")).toBe("/x/node_modules/@types/n.d.ts");
  });
});

describe("LSP routes", () => {
  it("refuses an install without JSON, and file reads outside the allowed folders", async () => {
    const root = tmp("cognitune-routes-");
    writeFileSync(join(root, "a.py"), "x = 1\n");
    const api = createApi(new Store(tmp("cognitune-home-")));
    const pid = (await (await api.request("/projects", { method: "POST", body: JSON.stringify({ root }), headers: { "content-type": "application/json" } })).json()).id;
    expect((await api.request(`/projects/${pid}/lsp/python/install`, { method: "POST", body: "x=1", headers: { "content-type": "application/x-www-form-urlencoded" } })).status).toBe(415);
    const read = (p: string) => api.request(`/projects/${pid}/lsp/file?uri=${encodeURIComponent(uriOf(p))}`);
    expect((await read(join(root, "a.py"))).status).toBe(200);
    expect((await read("/etc/passwd")).status).toBe(404);
    expect((await read(join(root, "..", "elsewhere.py"))).status).toBe(404);
  });
});

describe("WebSocket origin check", () => {
  const req = (origin?: string, host = "127.0.0.1:4711") => ({ headers: { origin, host } }) as unknown as IncomingMessage;
  it("accepts only the app's own origin", () => {
    expect(sameOrigin(req("http://127.0.0.1:4711"))).toBe(true);
    expect(sameOrigin(req("https://evil.example"))).toBe(false);
    expect(sameOrigin(req(undefined))).toBe(false);
  });
});

// Real Pyright, when installed: set COGNITUNE_TEST_LSP to a folder holding python/node_modules/.bin/pyright-langserver.
const real = process.env.COGNITUNE_TEST_LSP;
describe.skipIf(!real || !existsSync(join(real ?? "", "python")))("real Pyright", () => {
  it("shows a library method's parameters and docstring, found through the project's venv", async () => {
    const root = tmp("cognitune-py-");
    execFileSync("python3", ["-m", "venv", "--without-pip", join(root, ".venv")]);
    const site = execFileSync(join(root, ".venv", "bin", "python"), ["-c", "import sysconfig; print(sysconfig.get_paths()['purelib'])"]).toString().trim();
    mkdirSync(join(site, "fakelib"), { recursive: true });
    writeFileSync(join(site, "fakelib", "__init__.py"), 'class Model:\n    def model_copy(self, *, update: dict | None = None, deep: bool = False) -> "Model":\n        """Return a copy of the model, with `update` applied."""\n        return self\n');
    const text = "from fakelib import Model\n\nModel().model_copy(";
    const file = join(root, "main.py");
    writeFileSync(file, text);

    const got: { id?: number; result?: unknown }[] = [];
    const peer: Peer = { send: (m) => got.push(JSON.parse(m)), close: () => {} };
    const launch = { command: join(real!, "python", "node_modules", ".bin", "pyright-langserver"), args: ["--stdio"], label: "pyright" };
    const s = new LspSession(peer, SPECS.python, { root, folders: [root] }, launch);
    const send = (m: object) => s.fromPeer(JSON.stringify({ jsonrpc: "2.0", ...m }));
    const reply = async (id: number) => {
      for (let i = 0; i < 300; i++) {
        const r = got.find((m) => m.id === id);
        if (r) return r.result;
        await new Promise((res) => setTimeout(res, 50));
      }
      throw new Error(`no reply to ${id}`);
    };
    send({ id: 1, method: "initialize", params: { processId: null, rootUri: null, capabilities: { textDocument: { signatureHelp: { signatureInformation: { documentationFormat: ["markdown"] } } } } } });
    await reply(1);
    send({ method: "initialized", params: {} });
    send({ method: "textDocument/didOpen", params: { textDocument: { uri: uriOf(file), languageId: "python", version: 1, text } } });
    send({ id: 2, method: "textDocument/signatureHelp", params: { textDocument: { uri: uriOf(file) }, position: { line: 2, character: 19 } } });
    const help = (await reply(2)) as { signatures: { label: string; documentation?: { value: string } | string }[] };
    s.close();
    expect(help.signatures[0].label).toMatch(/update: dict.*\| None = None, deep: bool = False/);
    expect(JSON.stringify(help.signatures[0].documentation)).toContain("Return a copy of the model");
  }, 30_000);
});

describe.skipIf(!real || !existsSync(join(real ?? "", "typescript")))("real TypeScript server", () => {
  it("shows a function's parameters and its JSDoc", async () => {
    const root = tmp("cognitune-ts-");
    writeFileSync(join(root, "tsconfig.json"), JSON.stringify({ compilerOptions: { strict: true, target: "es2022", module: "nodenext" } }));
    writeFileSync(join(root, "backoff.ts"), "/** Milliseconds to wait before retry `attempt`. */\nexport function backoffMs(attempt: number, baseMs = 100): number {\n  return baseMs * 2 ** attempt;\n}\n");
    const text = 'import { backoffMs } from "./backoff.js";\nbackoffMs(';
    const file = join(root, "main.ts");
    writeFileSync(file, text);
    const got: { id?: number; result?: unknown }[] = [];
    const s = new LspSession({ send: (m) => got.push(JSON.parse(m)), close: () => {} }, SPECS.typescript, { root, folders: [root] }, {
      command: join(real!, "typescript", "node_modules", ".bin", "typescript-language-server"), args: ["--stdio"], label: "ts",
    });
    const send = (m: object) => s.fromPeer(JSON.stringify({ jsonrpc: "2.0", ...m }));
    const reply = async (id: number) => {
      for (let i = 0; i < 300; i++) {
        const r = got.find((m) => m.id === id);
        if (r) return r.result;
        await new Promise((res) => setTimeout(res, 50));
      }
      throw new Error(`no reply to ${id}`);
    };
    send({ id: 1, method: "initialize", params: { processId: null, rootUri: null, capabilities: {} } });
    await reply(1);
    send({ method: "initialized", params: {} });
    send({ method: "textDocument/didOpen", params: { textDocument: { uri: uriOf(file), languageId: "typescript", version: 1, text } } });
    // tsserver loads the project in the background; until then it answers null, and an editor asks again.
    type Help = { signatures: { label: string; documentation?: unknown }[] } | null;
    let help: Help = null;
    for (let id = 2; id < 30 && !help?.signatures?.length; id++) {
      send({ id, method: "textDocument/signatureHelp", params: { textDocument: { uri: uriOf(file) }, position: { line: 1, character: 10 } } });
      help = (await reply(id)) as Help;
      if (!help?.signatures?.length) await new Promise((r) => setTimeout(r, 300));
    }
    if (!help) console.log(JSON.stringify(got.filter((m) => !("id" in m)).slice(-5)));
    s.close();
    expect(help!.signatures[0].label).toContain("attempt: number, baseMs?: number");
    expect(JSON.stringify(help!.signatures[0].documentation)).toContain("Milliseconds to wait");
  }, 30_000);
});

describe.skipIf(!real || !existsSync(join(real ?? "", "yaml")))("real YAML server", () => {
  it("documents keys from a project schema mapped by glob", async () => {
    const root = tmp("cognitune-yaml-");
    mkdirSync(join(root, "schemas"));
    writeFileSync(join(root, "schemas", "job.json"), JSON.stringify({
      type: "object",
      properties: {
        retries: { type: "integer", description: "How many times a failed run is retried." },
        cadence: { type: "string", enum: ["15min", "hourly", "daily"], description: "How often the job runs." },
      },
    }));
    const text = "retries: 3\ncad";
    const file = join(root, "jobs", "load.job.yaml");
    mkdirSync(join(root, "jobs"));
    writeFileSync(file, text);
    const got: { id?: number; result?: unknown }[] = [];
    const s = new LspSession({ send: (m) => got.push(JSON.parse(m)), close: () => {} }, SPECS.yaml, {
      root, folders: [root], yamlSchemas: [{ schema: "schemas/job.json", files: "**/*.job.yaml" }],
    }, { command: join(real!, "yaml", "node_modules", ".bin", "yaml-language-server"), args: ["--stdio"], label: "yaml" });
    const send = (m: object) => s.fromPeer(JSON.stringify({ jsonrpc: "2.0", ...m }));
    const reply = async (id: number) => {
      for (let i = 0; i < 300; i++) {
        const r = got.find((m) => m.id === id);
        if (r) return r.result;
        await new Promise((res) => setTimeout(res, 50));
      }
      throw new Error(`no reply to ${id}`);
    };
    send({ id: 1, method: "initialize", params: { processId: null, rootUri: null, capabilities: { textDocument: { hover: { contentFormat: ["markdown"] } } } } });
    await reply(1);
    send({ method: "initialized", params: {} });
    send({ method: "textDocument/didOpen", params: { textDocument: { uri: uriOf(file), languageId: "yaml", version: 1, text } } });
    let hover: { contents?: unknown } | null = null;
    for (let id = 2; id < 30 && !JSON.stringify(hover ?? "").includes("retried"); id++) {
      send({ id, method: "textDocument/hover", params: { textDocument: { uri: uriOf(file) }, position: { line: 0, character: 2 } } });
      hover = (await reply(id)) as { contents?: unknown } | null;
      if (!JSON.stringify(hover ?? "").includes("retried")) await new Promise((r) => setTimeout(r, 300));
    }
    send({ id: 40, method: "textDocument/completion", params: { textDocument: { uri: uriOf(file) }, position: { line: 1, character: 3 } } });
    const done = (await reply(40)) as { items: { label: string }[] } | { label: string }[];
    s.close();
    expect(JSON.stringify(hover)).toContain("How many times a failed run is retried");
    expect((Array.isArray(done) ? done : done.items).map((i) => i.label)).toContain("cadence");
  }, 30_000);
});
