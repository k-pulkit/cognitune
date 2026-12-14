import { mkdirSync, mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AddressInfo } from "node:net";
import { serve } from "@hono/node-server";
import { Hono } from "hono";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { runCommand } from "../src/commands.js";
import { liveServers } from "../src/core/servers.js";
import { Store } from "../src/core/store.js";
import { createApi } from "../src/server/app.js";

describe("running servers: the cli finds one without guessing ports", () => {
  const home = mkdtempSync(join(tmpdir(), "cognitune-home-"));
  const dir = join(home, "servers");
  mkdirSync(dir);
  const projA = mkdtempSync(join(tmpdir(), "cognitune-a-"));
  const projB = mkdtempSync(join(tmpdir(), "cognitune-b-"));
  const servers: ReturnType<typeof serve>[] = [];
  const ports: number[] = [];
  const env = { home: process.env.COGNITUNE_HOME, port: process.env.COGNITUNE_PORT };

  beforeAll(async () => {
    // Two servers, each with its own store and project: A is older, B newer.
    for (const [i, root] of [projA, projB].entries()) {
      const store = new Store(mkdtempSync(join(tmpdir(), "cognitune-store-")));
      store.openProject(root);
      const app = new Hono().route("/api", createApi(store));
      await new Promise<void>((done) => {
        servers.push(serve({ fetch: app.fetch, port: 0, hostname: "127.0.0.1" }, (info: AddressInfo) => { ports.push(info.port); done(); }));
      });
      writeFileSync(join(dir, `${ports[i]}.json`), JSON.stringify({ port: ports[i], pid: process.pid, version: "t", startedAt: `2026-12-13T0${i}:00:00Z` }));
    }
    // A server that crashed: its process is gone.
    writeFileSync(join(dir, "1.json"), JSON.stringify({ port: 1, pid: 99999999, version: "t", startedAt: "2026-12-13T09:00:00Z" }));
    process.env.COGNITUNE_HOME = home;
    process.env.COGNITUNE_PORT = "1"; // the launcher points at the stopped server
  });
  afterAll(() => {
    for (const s of servers) s.close();
    process.env.COGNITUNE_HOME = env.home;
    if (env.port === undefined) delete process.env.COGNITUNE_PORT; else process.env.COGNITUNE_PORT = env.port;
  });

  const run = async (argv: string[], cwd: string) => {
    const out = vi.spyOn(console, "log").mockImplementation(() => {});
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const code = await runCommand(argv, cwd);
      return { code, out: out.mock.calls.join("\n"), err: err.mock.calls.join("\n") };
    } finally {
      out.mockRestore();
      err.mockRestore();
    }
  };

  it("lists the live servers, newest first, and drops a dead one", () => {
    expect(liveServers(home).map((e) => e.port)).toEqual([ports[1], ports[0]]);
    expect(readdirSync(dir)).not.toContain("1.json");
  });

  it("the launcher's server is gone: a command uses the one that has this folder open", async () => {
    const a = await run(["lens", "list"], projA);
    expect(a.code).toBe(0);
    expect(a.out).toContain(`no lenses in project`);
    expect(a.out).toContain(projA);
    const b = await run(["lens", "list"], projB);
    expect(b.out).toContain(projB);
  });

  it("status lists each server with its projects and says which one the commands use", async () => {
    const r = await run(["status"], projA);
    expect(r.code).toBe(0);
    expect(r.out).toContain(`port ${ports[0]}: 1 open project, this folder in`);
    expect(r.out).toContain(`port ${ports[1]}: 1 open project`);
    expect(r.out).toContain(`The commands here use port ${ports[0]}`);
  });
});
