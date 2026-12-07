# Language servers in cognitune editors

Status: accepted 2026-12-07 (all picks); being built in the order under [Build order](#build-order).
Where the build differs from the first draft, the text below says so.

## Contents

- [Goal](#goal)
- [What the user gets](#what-the-user-gets)
- [Design](#design)
  - [Overview](#overview)
  - [Shared language list](#shared-language-list)
  - [Server side](#server-side)
  - [Web side](#web-side)
  - [Settings](#settings)
- [Decisions](#decisions)
- [Security](#security)
- [Errors and fallbacks](#errors-and-fallbacks)
- [Tests](#tests)
- [Build order](#build-order)
- [Rules for clean code](#rules-for-clean-code)
- [Facts to verify](#facts-to-verify)

## Goal

Real language help in cognitune's code editors (Practice first) for Python, TypeScript/JavaScript and YAML:
argument hints, docs on hover, typed completions and go to definition. Example: inside `self.model_copy(`,
see `update` and `deep` with their types and pydantic's docstring.

Out of scope: diagnostics as you type (red squiggles; they would give away practice answers), rename,
formatting, code actions. Easy to add later through the same client.

## What the user gets

| Feature | Python | TypeScript / JS | YAML |
|---|---|---|---|
| Argument hints in `f(` | yes | yes | no (no functions) |
| Docs on hover | yes | yes | yes, from the schema |
| Typed completions with docs | yes | yes | keys and values from the schema |
| Go to definition (F12) | yes | yes | no |
| Needs | Pyright; the project's venv for libraries | the server and `typescript` | a schema (SchemaStore or the project's) |

Shortcuts: Ctrl+Space completions, Ctrl+Shift+Space argument hints, F12 go to definition, hover for docs.
A `?` in the editor header lists them. A status chip in the header says `Python: ready`, `starting…`,
`not installed — Install` or `names only`.

When a language server is not installed, not ready or crashes, the editor keeps today's name completions.

## Design

### Overview

```mermaid
flowchart LR
  subgraph Browser
    E[CodeMirror editor] --> C[LSPClient<br/>@codemirror/lsp-client]
    C --> T[WebSocket transport]
  end
  subgraph cognitune server
    T --> U[WS upgrade<br/>origin check]
    U --> S[LspSession<br/>adapter]
    S --> P[(language server process<br/>stdio)]
    S --> R[ServerSpec<br/>registry]
    S --> V[Environment<br/>venv, schemas]
  end
```

- The browser runs the LSP client (`@codemirror/lsp-client`, the official CodeMirror package). It speaks
  plain JSON-RPC messages over a WebSocket.
- The server runs one language server **process per WebSocket connection** and puts a small adapter,
  `LspSession`, between them. The adapter owns everything that needs the file system or the project:
  the root folder, the Python interpreter, YAML schema settings, and answers to requests from the language
  server that the browser client does not implement.
- The browser keeps **one connection per project and language** for the whole app, shared by every editor,
  so opening five practice files starts one Pyright, not five.

Why one process per connection: the LSP handshake (`initialize`) happens once per process, and the browser
client performs it. Sharing one process between connections would mean faking handshakes in the middle,
which is the kind of hack this design avoids. Several browser tabs therefore start several processes; each
stops when its tab closes or goes idle.

### Shared language list

`src/core/lsp/languages.ts` — pure data, imported by both the server and the web app (like `names.ts`).
The single place that lists the languages; no other file repeats it.

```ts
export type LspLanguage = "python" | "typescript" | "yaml";

export interface LanguageInfo {
  id: LspLanguage;
  label: string;                 // "Python"
  /** LSP languageId per file extension: ".py" -> "python", ".tsx" -> "typescriptreact". */
  languageIds: Record<string, string>;
}

export const LANGUAGES: readonly LanguageInfo[];
export function languageOf(path: string): { lang: LspLanguage; languageId: string } | null;

/** What the server reports for each language. */
export type LspStatus =
  | { state: "ready"; command: string }   // "pyright-langserver (PATH)"
  | { state: "missing"; installable: boolean; sizeMb: number }
  | { state: "installing"; jobId: string }
  | { state: "disabled" };
```

### Server side

New folder `src/core/lsp/`, one job per file:

| File | Job | Depends on |
|---|---|---|
| `languages.ts` | the shared list above | nothing |
| `specs.ts` | `ServerSpec` per language: npm packages and pinned versions, the binary, args, how to build settings and `initializationOptions` | `languages.ts`, `env.ts` |
| `env.ts` | project facts: the Python interpreter for a file (nearest `.venv`/`venv` between the file and the project root, else `python3` on PATH), the project's own `typescript` if present, YAML schema settings | `node:fs` |
| `resolve.ts` | where a server's binary is: the path in Settings, else on PATH, else in `~/.cognitune/lsp/<id>/`; and installing a spec there | `specs.ts` |
| `framing.ts` | LSP stdio framing: `Content-Length` header codec, stream in, messages out; pure | nothing |
| `session.ts` | `LspSession`: one process and one WebSocket; the adapter rules below | all of the above |

```ts
interface ServerSpec {
  lang: LspLanguage;
  /** Packages installed together, pinned: [{ name: "pyright", version: "1.1.414" }]. */
  packages: { name: string; version: string }[];
  bin: string;                   // "pyright-langserver"
  args: string[];                // ["--stdio"]
  initializationOptions(ctx: SessionContext): unknown;
  /** Answers `workspace/configuration` and is pushed once with `workspace/didChangeConfiguration`. */
  settings(ctx: SessionContext): Record<string, unknown>;
}

interface SessionContext { project: Project; root: string; env: ProjectEnv }
```

**`LspSession` adapter rules** (typed with `vscode-languageserver-protocol`, no string matching on payloads):

1. Browser to server, `initialize`: set `rootUri` and `workspaceFolders` to the project root, set
   `initializationOptions` from the spec, add the `workspace.configuration` capability. Everything else in
   the browser's request passes through.
2. (Dropped while building: a `workspace/didChangeConfiguration` push. Because rule 1 advertises
   `workspace.configuration`, the servers ask for their settings, per workspace folder, and rule 3 answers.)
3. Server to client requests the browser client does not implement are answered by the session:
   `workspace/configuration` (from `spec.settings`), `client/registerCapability`,
   `client/unregisterCapability`, `window/workDoneProgress/create`. Anything else passes to the browser
   (which answers "method not found").
4. Everything else passes through unchanged.
5. The WebSocket closes: send `shutdown` then `exit`; kill the process after 2 s if it is still running.
6. The process exits: close the WebSocket with a code and reason the browser shows ("Pyright stopped").

Routes, in a new `src/server/lsp.ts` (kept out of the already long `app.ts`):

| Route | Does |
|---|---|
| `GET /api/projects/:pid/lsp` | `Record<LspLanguage, LspStatus>` |
| `POST /api/projects/:pid/lsp/:lang/install` | starts an install job (the existing jobs system, so Activity shows it) |
| `GET /api/projects/:pid/lsp/:lang/ws` | WebSocket upgrade into an `LspSession` |
| `GET /api/projects/:pid/lsp/file?uri=` | read a go-to-definition target (rules in [Security](#security)) |

WebSockets: the `ws` package on the Node server's `upgrade` event, not `@hono/node-ws` (its current version
needs a newer `@hono/node-server` than cognitune uses; see [VERIFY](#facts-to-verify)). The upgrade handler
lives in `src/server/lsp.ts` and is attached in `cli.ts` next to `serve()`.

Process registry: the server keeps the live sessions in one `Set` owned by `src/server/lsp.ts`, so
`/api/shutdown` and Ctrl+C stop every language server. No other global state.

### Web side

New folder `web/src/lib/lsp/`:

| File | Job |
|---|---|
| `clients.ts` | `Connection`: one `LSPClient` per project and language over a WebSocket (the transport is a few lines inside it); editors attach and detach (reference count); reconnects after 1 s, 3 s, 8 s, then stops until the next editor attaches; disconnects 5 min after the last editor detaches |
| `workspace.ts` | `AppWorkspace extends Workspace`: tracks open files by path (servers spell URIs differently), `displayFile(uri)` asks the page to open the file (go to definition), and **shadow files**: every holed practice file is opened with your copy of its text, so the server never reads the original behind the holes from disk |
| `useCodeIntel.ts` | the one hook editors use: `useCodeIntel({ path, fallback, onOpen })` returns `{ extensions, intel }`; it swaps name completions for server completions when the server is ready. The editor component reconfigures its extensions in place when they change, so no `Compartment` is needed. |
| `components/CodeIntelChip.tsx` | the status chip, its Install button, and the shortcuts popover |
| `components/YamlSchemas.tsx` | the project's YAML schema mapping (YAML files only) |

Editors in the first version: the Practice editor (editable) and the Practice read-only repo view. The
bug-hunt code view and Explore use a different, non-CodeMirror viewer today; they are later work.

Practice copies: the editor opens your copy under the original file's URI, so imports resolve, and the
other holed files are open as shadows with your copies. The language server reads your text for every file
with holes, never the original on disk. Nothing is written to disk.

Markdown in hover docs and completion details is rendered by the client; it passes through
`sanitizeHTML` (DOMPurify) first.

### Settings

- Global (Settings page): per language, on or off, and an optional path to a language server binary.
- Per project (`Project.lsp`): YAML schema mappings, `{ "schemas/mdaa.json": ["**/mdaa.yaml"] }`, and
  whether to use SchemaStore (on by default).

## Decisions

1. `[DECIDE]` **How language servers get on the machine.**
   - a) One click in the editor installs pinned versions into `~/.cognitune/lsp/<id>/` with `npm`; a binary
     on PATH or a path in Settings wins. Needs `npm` on PATH; without it the chip says how to install by hand.
   - b) Never install; the user installs them (`npm i -g pyright`) and cognitune finds them.
   - Pick: a. One click is what makes it get used; pinned versions keep it predictable.

2. `[DECIDE]` **One process per connection, or one shared per project.**
   - a) Per connection (per browser tab), as above.
   - b) One per project, shared by tabs, with a server-side multiplexer that fakes handshakes.
   - Pick: a. b saves memory only with several tabs open, and costs the most complex, most fragile code here.

3. `[DECIDE]` **Name completions once the server is ready.**
   - a) Off in code editors (server completions are typed and better; two lists would repeat names).
   - b) Both, server first.
   - Pick: a. Names stay as the fallback and stay on in the teach-back and bug-hunt text boxes.

4. `[DECIDE]` **Diagnostics (red squiggles).**
   - a) Off in Practice (they would point at the holes), on in read-only views.
   - b) Off everywhere in the first version.
   - Pick: b. Smaller first version; turning them on later is one extension.

5. `[DECIDE]` **YAML schema downloads.**
   - a) The YAML server downloads SchemaStore schemas itself; no cache of our own in the first version.
   - b) Our own cache in `~/.cognitune/schemas/` served to the YAML server.
   - Pick: a. Add b only if Zscaler or offline use turns out to be a problem.

## Security

- **WebSocket origin check.** Browsers do not apply CORS to WebSockets, so any web page could otherwise
  connect to `ws://127.0.0.1:4711` and drive a language server that reads files. The upgrade is accepted only
  when `Origin` matches the server's own host (the app, also inside the VS Code panel, is served from the
  same origin). Tested.
- **Definition targets.** `/lsp/file` reads only paths under the project roots (which include `.venv` and
  `node_modules` when they live inside the project), under `~/.cognitune/lsp/`, and inside the npm package
  of each language server in use, wherever it is installed (Pyright's bundled typeshed stubs, TypeScript's
  `lib.d.ts`). Anything else is refused. Tested. A venv outside the project (poetry's cache) is not readable.
- **Installs** run only on a click, only the pinned packages in `specs.ts`, with `npm install --prefix`. The
  route takes JSON only, which a cross-site form cannot send without a CORS preflight.
- **Malformed messages** from either side are dropped, never thrown; a close reason is cut to 123 bytes.
- **Hover markdown** is sanitized (DOMPurify).
- Language servers run with the user's own permissions on the project, the same as opening it in VS Code.

## Errors and fallbacks

| Case | What the user sees |
|---|---|
| Not installed | chip `Python: not installed — Install`; name completions |
| Installing | chip with progress; Activity shows the job |
| Starting (Pyright on a big repo takes seconds) | chip `starting…`; name completions until ready |
| Process crashes | chip `stopped — Restart`; name completions; Output log has stderr |
| No venv found | chip tooltip "using python3 from PATH; libraries may be missing"; works for the repo's own code |
| WebSocket drops | reconnect with backoff; editors keep working with names meanwhile |
| A request times out (3 s default) | nothing shown for that request; next keystroke tries again |

## Tests

- **Unit**, no real language server:
  - `framing.ts`: split and joined chunks, multi-byte characters, two messages in one chunk.
  - `env.ts`: finds `.venv` in the package folder before the repo root; falls back to PATH.
  - `resolve.ts`: Settings path, then PATH, then managed folder.
  - `languages.ts`: `languageOf` for each extension.
- **Session**, with a tiny fake language server (a Node script that speaks LSP over stdio):
  `initialize` gets the project `rootUri`; `workspace/configuration` is answered by the session with the
  spec's settings; closing the WebSocket sends `shutdown`/`exit` and the process ends; a crash closes the
  WebSocket with a reason.
- **Security**: a WebSocket upgrade with a foreign `Origin` is refused; `/lsp/file` refuses a path outside
  the allowed folders.
- **Real servers, opt-in** (skipped unless installed, like a slow integration test): Pyright on a temp
  project with a small package in a `.venv` — `signatureHelp` on `obj.model_copy(` returns the parameters
  and the docstring; hover returns markdown. The same for TypeScript and for a YAML file with a schema.
- **Browser** (added to `test/ui-smoke.mjs`, opt-in when Pyright is present): typing `job.model_copy(` in
  Practice shows the argument tooltip; F12 opens the definition in the repo view.
- **By hand**: the VS Code panel on WSL (the WebSocket goes over the same forwarded port as the app).

## Build order

Each step is committed on its own, with its tests.

1. **Plumbing and Python**: `languages.ts`, `framing.ts`, `env.ts`, `specs.ts` (Python), `resolve.ts`,
   `session.ts`, `src/server/lsp.ts`; web `lib/lsp/*`, the chip and help; Practice wired in. Tests above.
2. **TypeScript/JavaScript**: one spec, plus using the project's own `typescript` when present.
3. **YAML**: one spec, project schema mappings in Settings, SchemaStore on by default.
4. Later, separate: hover in the bug-hunt and Explore viewers (they need moving to CodeMirror first).

## Rules for clean code

- One home per fact: languages in `languages.ts`, packages and versions in `specs.ts`, project facts in
  `env.ts`. No language list written out twice (unlike the shelf kinds; see docs/TECH-DEBT.md item 4).
- LSP messages are typed with `vscode-languageserver-protocol`; the adapter matches on `method`, never on
  text inside payloads.
- No module-level state except the two registries (server sessions, browser clients), each owned by one
  file and cleaned up on shutdown or when the last user leaves.
- Editors change capabilities by reconfiguring in place (the editor component does it when its extensions change), not by rebuilding the editor.
- Every external process has an owner that stops it: the session.
- No `as unknown as` casts at boundaries; parse the WebSocket JSON once in the transport and type it.
- New TECH-DEBT entries are written if a shortcut is taken on purpose, at the time it is taken.

## Facts to verify

- `typescript` 7.x is the new native compiler; pinned `typescript` 5.9.3 next to `typescript-language-server` 6.1.0.
- `@hono/node-ws` 1.1.x would work with `@hono/node-server` 1.19, but `ws` on the upgrade event is used as
  planned: it lets the origin check refuse before the upgrade.
- Pyright asks for `python` and `python.analysis` settings per workspace folder once the client advertises
  `workspace.configuration`; checked with the fake server test and against real Pyright 1.1.414.
