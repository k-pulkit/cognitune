# Implementation (in progress) — cognitune

## Phase 6 / Step 2 [build] — `cognitune guide import`
Repo: .
Status: BUILD

### SPEC
- Where do subcommands live? (agent, mode loop) A new `src/commands.ts` with `runCommand(argv)`; `cli.ts` calls it first and exits with its code, so the server code never runs for a command. Step 3 adds `skills` there.
- Which project? (agent, mode loop) The current folder, opened through `POST /api/projects {root}`; paths in the JSON are relative to it and sent absolute (the server resolves against its own cwd).

### Code
- `src/commands.ts` new (agent): `runCommand(argv): Promise<number> | undefined`; `guide import [file|-] [--port n]`.
- `src/cli.ts` (agent): call `runCommand` before `parseArgs`; HELP lists the command.
- `test/commands.test.ts` new (agent): against a server from `createApi` on a free port.

```ts
// stdin / file: the guide task's JSON plus optional selection
{ files?: string[]; diff?: { base: string; head: string }; title: string; summary: string; notes: [...]; route?: string[]; order?: [...] }
```

### Edge cases
- No server on the port → "cognitune is not running on port N; start it with `cognitune` or from VS Code", exit 1.
- 400 from the server → its error printed as is (one bad note per line), exit 1.
- Bad JSON on stdin → "the input is not JSON", exit 2.
- `files` missing → the unique `file` values of the notes.

### Tests
- Good JSON → exit 0, prints `http://127.0.0.1:<port>/p/<pid>/guide/<id>`, guide saved.
- A note on line 99 → exit 1, prints "note 3: line 99 ...".
- Nothing listening → exit 1 with the start hint.

### BUILD notes
- Code: `src/commands.ts::runCommand` (:12), `::guideImport`; hook `src/cli.ts:81`; tests `test/commands.test.ts`.
- Own review: from a subfolder the import made a second project and its relative paths missed; it now uses the open project holding the folder and rewrites note/order paths to the project root (test added). fetch's unreachable error is a TypeError, not always ECONNREFUSED. End-to-end over stdin with the built cli ok. 189 tests.
