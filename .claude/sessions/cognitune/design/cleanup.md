# Cleanup (Phase 4)

**Who it's for:** whoever edits cognitune next. **How we'll know it worked:** the same tests and smoke run pass,
the risky patterns below are gone, and adding a kind, a limit or a route means one edit, not four.

Found by three read-only reviews on 2026-12-11 (server core, routes/agents/extension, web app), each finding
checked in the code. `docs/TECH-DEBT.md` (2026-12-01) is updated at the end of the phase.

## Contents

- [Safety](#safety)
- [Errors](#errors)
- [Server core](#server-core)
- [Routes and agents](#routes-and-agents)
- [Web app](#web-app)
- [Limits table](#limits-table)
- [Left for later](#left-for-later)

## Safety

- **Lost updates.** Methods that read an item, wait for the model, then write the whole item back (lensRevise,
  lensMore, grade, review, walkcheck, walkRevise, tutorTurn, huntgrade) overwrite changes made meanwhile (a shelf
  move, another job). One `mutate(project, kind, id, fn)` re-reads the item after the model call and applies the
  change to the fresh copy.
- **Corrupt JSON.** `Store.read` returns the fallback for a file it cannot parse; a corrupt `projects.json` is
  then overwritten by the next save. The bad file is moved aside as `<name>.corrupt-<time>` and a warning logged.
- **Cross-site requests.** A web page can POST `text/plain` to the local server, which parses it as JSON. Every
  POST, PUT, PATCH and DELETE must carry `content-type: application/json` (forces a CORS preflight the server
  does not allow). The extension's shutdown call sends it too.
- **Static files.** `file.startsWith(web)` without a separator; a bad `%` escape returns 500.
- **Agent temp folders.** Codex and Copilot calls leave a temp folder each; removed after the call. `runCli`
  kills a child that ignores SIGTERM.

## Errors

Route status codes come from a regex over error messages (`api.onError`, the refine route). A missing agent CLI
(`ENOENT`) comes back as 404. Core throws `UserError(message, 400 | 404)`; `onError` reads the status from the
error; everything else is a 500. 404 wording becomes one form: "<thing> not found". A `need(pid, kind, id)` guard
in services and an `item()` guard in routes replace the 21 + 28 hand-written ones.

## Server core

- `services.ts` (1,700 lines) splits by area: `lens`, `shelves`, `guide`, `practice`, `hunt`, `walk`, with
  shared cleaning helpers in `clean.ts` (`str`, `arr`, `num`, `clip`, `requireText`, `cleanConcepts`,
  `chunked`, named text limits). `Learn` stays the one entry point.
- Shelf items get a typed store access (`listShelved`, `putShelved`); the `as never` / `unknown as` casts go.
- `quiz()` on a shelf no longer calls itself and saves twice; `lens()` returns what it saved.

## Routes and agents

- `app.ts` (750 lines) splits into route files by area, with shared helpers: `jobRoute` (project, guard, body,
  start job), `crud` with undo, and a small body checker for the routes that pass raw bodies on.
- `/related` moves into the service layer.
- The three CLI agents share prompt assembly, model choice and the time limit.

## Web app

- One selection popover hook for "Revise" and "Ask about these lines", and one `useDismiss` for the seven
  click-outside/Escape copies; the scroll container is passed in, not found by class name.
- One `useElapsed`, one `JobStatus` (progress, then error) for the ~25 repeated blocks; `JobProgress.kind` typed.
- Library tabs from a table with one `Tile`; one kinds table (`lib/kinds.ts`) for nouns, labels, icons, routes.
- `Lens.tsx`, `ActionPanel.tsx`, `Practice.tsx`, `GuidePanel.tsx`, `Shell.tsx` split into smaller files.

## Limits table

The lens depth numbers live in three tables (`DEPTH`, `SCREENS` in prompts.ts, `CAPS` in services.ts). One
`LIMITS` table feeds the prompt text and the server caps.

## Left for later

Phase 7 (2026-12-11) fixed the Library staleness cost, the routes and constants, removed skills in Storage, and
split `Settings.tsx` and `Lens.tsx` (see `docs/TECH-DEBT.md`, "After agent guides"). Still open:

- The fake agent reads facts from prompt text (TECH-DEBT 19): move to request metadata task by task.
- The extension (740 lines, no automated test): split server lifecycle and panel; needs manual checks.
- Push updates (SSE) instead of polling.
- `ActionPanel.tsx` and `Practice.tsx` (over 450 lines each); `LensPage` itself (about 440 lines).
- ~~`commands.ts` and `cli.ts` parse arguments by hand~~: `node:util` `parseArgs` since Phase 8 (0.12.1).
