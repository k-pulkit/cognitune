/**
 * One file, two names: Windows calls a file inside WSL `\\wsl.localhost\Ubuntu\home\me\a.ts`, and WSL calls a file of
 * Windows `/mnt/c/a.ts`. The editor may run on one side and the server on the other.
 */

/** A computer as paths see it: Node's platform, and inside WSL the distribution's name. */
export interface Side { platform: string; distro?: string }

export const thisSide = (): Side => ({ platform: process.platform, ...(process.platform === "linux" && process.env.WSL_DISTRO_NAME ? { distro: process.env.WSL_DISTRO_NAME } : {}) });

const UNC = /^[\\/]{2}wsl(?:\.localhost|\$)[\\/]+([^\\/]+)([\\/].*)?$/i;
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** `path`, however the other side wrote it, as `at` knows it. A path that is already right, or that `at` cannot reach, comes back as it is. */
export function pathAt(path: string, at: Side): string {
  if (at.platform === "win32") {
    const drive = /^\/mnt\/([a-z])(\/.*)?$/i.exec(path);
    return drive ? `${drive[1]}:${(drive[2] ?? "/").replace(/\//g, "\\")}` : path;
  }
  if (!at.distro) return path;
  const unc = UNC.exec(path);
  if (unc) return same(unc[1], at.distro) ? (unc[2] ?? "/").replace(/\\/g, "/") : path;
  const drive = /^([a-z]):([\\/].*)?$/i.exec(path);
  return drive ? `/mnt/${drive[1].toLowerCase()}${(drive[2] ?? "").replace(/\\/g, "/")}` : path;
}

/** A path from `from`, for `at`: also a plain `/home/me` from a server inside WSL, which only makes sense there. */
export function pathFrom(path: string, from: Side, at: Side): string {
  if (at.platform !== "win32" || !from.distro || !path.startsWith("/") || path.startsWith("//")) return path;
  const here = pathAt(path, at);
  return here !== path ? here : uncOf(from.distro, path);
}

export const uncOf = (distro: string, path: string) => `\\\\wsl.localhost\\${distro}${path.replace(/\//g, "\\")}`;

/** "Windows", "WSL (Ubuntu)", "macOS", "Linux": for messages. */
export const sideName = (s: Side) => (s.distro ? `WSL (${s.distro})` : (({ win32: "Windows", darwin: "macOS", linux: "Linux" }) as Record<string, string>)[s.platform] ?? s.platform);

/** Why `path` cannot be used as a folder on `at`, with what to do about it. `code` is the error of looking at it; none when it is there but no folder. */
export function folderProblem(path: string, at: Side, code?: string): string {
  const looked = pathAt(path, at), distro = UNC.exec(path)?.[1], here = sideName(at);
  const what = `"${path}"${looked === path ? "" : ` (here: "${looked}")`}`;
  if (distro && at.distro && !same(distro, at.distro)) return `${what} is in WSL (${distro}), but cognitune runs in ${here}, which cannot read it. Stop that cognitune and start it in ${distro}, or open the folder in a VS Code window connected to ${distro}.`;
  if (distro && at.platform === "win32" && code === "ERR_UNC_HOST_NOT_ALLOWED") return `VS Code does not let cognitune read ${what}. Add "${/^[\\/]{2}([^\\/]+)/.exec(path)![1]}" to the VS Code setting security.allowedUNCHosts and restart VS Code, or open the folder in a VS Code window connected to WSL (${distro}).`;
  if (at.platform !== "win32" && !at.distro && (distro || /^[a-z]:[\\/]/i.test(path) || path.startsWith("\\\\"))) return `${what} is a Windows path, but the cognitune that answers runs on ${here}. Stop it, or give this window another cognitune.port.`;
  if (at.platform === "win32" && looked === path && /^\/(?!\/)/.test(path)) return `${what} is a Linux path, but cognitune runs on Windows. Pick the folder as \\\\wsl.localhost\\<distribution>\\…, or open it in a VS Code window connected to WSL.`;
  if (code === "EACCES" || code === "EPERM") return `cognitune (on ${here}) has no permission to read ${what}.`;
  if (!code) return `${what} is a file, not a folder.`;
  if (code === "ENOENT" || code === "ENOTDIR") return `cognitune (on ${here}) finds no folder ${what}. Was it moved, renamed or deleted?${distro ? ` Is the WSL distribution ${distro} running?` : ""}`;
  return `cognitune (on ${here}) cannot read the folder ${what} (${code}).`;
}
