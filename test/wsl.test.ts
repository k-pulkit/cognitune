import { mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { details, unreachable } from "../extension/src/failure.js";
import { distroOf, elsewhere, localPath } from "../extension/src/where.js";
import { folderAt } from "../src/core/folder.js";
import { folderProblem, pathAt, pathFrom, type Side } from "../src/core/wsl.js";

const win: Side = { platform: "win32" }, ubuntu: Side = { platform: "linux", distro: "Ubuntu" }, mac: Side = { platform: "darwin" }, linux: Side = { platform: "linux" };
const UNC = "\\\\wsl.localhost\\Ubuntu\\home\\me\\app";

describe("one file, two names", () => {
  it.each([
    [UNC, ubuntu, "/home/me/app"],
    ["\\\\wsl$\\ubuntu\\home\\me", ubuntu, "/home/me"],
    ["//wsl.localhost/Ubuntu/home/me", ubuntu, "/home/me"],
    ["\\\\wsl.localhost\\Ubuntu", ubuntu, "/"],
    ["C:\\Users\\me\\app", ubuntu, "/mnt/c/Users/me/app"],
    ["c:/Users/me", ubuntu, "/mnt/c/Users/me"],
    ["/mnt/c/Users/me/app", win, "C:\\Users\\me\\app".replace("C", "c")],
  ])("%s", (path, at, there) => expect(pathAt(path, at)).toBe(there));

  it.each([
    ["/home/me/app", ubuntu], [UNC, win], ["C:\\a", win], ["/home/me", win], ["/a", mac], [UNC, mac], ["C:\\a", linux], ["\\\\wsl$\\Debian\\home", ubuntu],
  ])("%s stays", (path, at) => expect(pathAt(path, at)).toBe(path));

  it("a server inside WSL answers a window on Windows", () => {
    expect(pathFrom("/home/me/app", ubuntu, win)).toBe(UNC);
    expect(pathFrom("/mnt/c/a", ubuntu, win)).toBe("c:\\a");
    expect(pathFrom("/home/me", ubuntu, ubuntu)).toBe("/home/me");
    expect(pathFrom("C:\\a", win, win)).toBe("C:\\a");
  });
});

describe("the address of a folder in the Agents window", () => {
  const uri = (scheme: string, authority: string, path = "/home/me/app", query = "") => ({ scheme, authority, path, query, fsPath: path });
  const hex = `hex-${Buffer.from("wsl:Ubuntu").toString("hex")}`;
  it("names its WSL distribution", () => {
    expect(distroOf(uri("vscode-remote", "wsl+Ubuntu"))).toBe("Ubuntu");
    expect(distroOf(uri("vscode-remote", "wsl%2BUbuntu"))).toBe("Ubuntu");
    expect(distroOf(uri("vscode-agent-host", hex))).toBe("Ubuntu");
    expect(distroOf(uri("vscode-agent-host", "wsl__debian"))).toBe("debian");
    expect(distroOf(uri("vscode-remote", "ssh-remote+box"))).toBeUndefined();
  });
  it("is a path on this computer, or not", () => {
    expect(localPath(uri("vscode-agent-host", hex), win)).toBe(UNC);
    expect(localPath(uri("vscode-remote", "wsl+Ubuntu"), ubuntu)).toBe("/home/me/app");
    expect(localPath(uri("vscode-remote", "wsl+Debian"), ubuntu)).toBeUndefined();
    expect(localPath(uri("vscode-agent-host", "local"), win)).toBe("/home/me/app");
    expect(localPath(uri("file", ""))).toBe("/home/me/app");
    expect(elsewhere(uri("vscode-remote", "ssh-remote+box"))).toBe(true);
    expect(elsewhere(uri("git", ""))).toBe(false);
  });
});

describe("why a folder cannot be used", () => {
  it.each([
    [UNC, win, "ERR_UNC_HOST_NOT_ALLOWED", /wsl\.localhost.*security\.allowedUNCHosts/],
    [UNC, { platform: "linux", distro: "Debian" }, "ENOENT", /is in WSL \(Ubuntu\), but cognitune runs in WSL \(Debian\)/],
    [UNC, linux, "ENOENT", /Windows path.*runs on Linux/],
    [UNC, win, "ENOENT", /Is the WSL distribution Ubuntu running/],
    ["/home/me/app", win, "ENOENT", /Linux path, but cognitune runs on Windows/],
    ["C:\\app", ubuntu, "ENOENT", /finds no folder "C:\\app" \(here: "\/mnt\/c\/app"\)/],
    ["/a", mac, "EACCES", /no permission/],
  ])("%s on %o, %s", (path, at, code, says) => expect(folderProblem(path, at, code)).toMatch(says));

  it("real ones", () => {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), "ct-dir-"))), file = join(dir, "a.txt");
    writeFileSync(file, "");
    expect(folderAt(dir)).toEqual({ dir });
    expect(folderAt(file).problem).toMatch(/is a file, not a folder/);
    expect(folderAt(join(dir, "gone")).problem).toMatch(/finds no folder .*gone"\. Was it moved/);
  });
});

describe("what the log says", () => {
  it("the cause of a server that does not answer", () => {
    const e = Object.assign(new TypeError("fetch failed"), { cause: { code: "ECONNREFUSED" } });
    expect(unreachable(e, "http://127.0.0.1:4711", "/api/projects?x=1", 5000).message).toBe("cannot reach the cognitune server at http://127.0.0.1:4711 (ECONNREFUSED, /api/projects)");
  });
  it("what is known, one line each", () => {
    const text = details("Alt+A", new Error("no"), { about: "file:///a", folders: undefined }, new Date(0));
    expect(text).toMatch(/^\[error\] 1970-01-01T00:00:00\.000Z Alt\+A: no\n {2}about: file:\/\/\/a\n {2}at /);
  });
});
