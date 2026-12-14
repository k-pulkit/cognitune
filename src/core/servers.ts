import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Running cognitune servers, so the cli commands an agent runs can find one without guessing ports. Each server
 * writes `<home>/servers/<port>.json` when it starts listening and removes it when it exits; a file whose process
 * is gone (a crash, a killed VS Code) is dropped the next time the list is read.
 */
export interface ServerEntry { port: number; pid: number; version: string; startedAt: string }

const dir = (home: string) => join(home, "servers");

export function registerServer(home: string, port: number, version: string): void {
  mkdirSync(dir(home), { recursive: true });
  const file = join(dir(home), `${port}.json`);
  const entry: ServerEntry = { port, pid: process.pid, version, startedAt: new Date().toISOString() };
  writeFileSync(file, JSON.stringify(entry));
  process.on("exit", () => {
    try {
      // Only our own entry: another server may have taken the port since.
      if ((JSON.parse(readFileSync(file, "utf8")) as ServerEntry).pid === process.pid) rmSync(file);
    } catch {
      /* gone already */
    }
  });
}

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
};

/** The servers whose process still runs, newest first. */
export function liveServers(home: string): ServerEntry[] {
  let names: string[];
  try {
    names = readdirSync(dir(home)).filter((n) => n.endsWith(".json"));
  } catch {
    return [];
  }
  const out: ServerEntry[] = [];
  for (const n of names) {
    const file = join(dir(home), n);
    try {
      const e = JSON.parse(readFileSync(file, "utf8")) as ServerEntry;
      if (Number.isInteger(e.port) && alive(e.pid)) out.push(e);
      else rmSync(file, { force: true });
    } catch {
      rmSync(file, { force: true });
    }
  }
  return out.sort((a, b) => b.startedAt.localeCompare(a.startedAt));
}
