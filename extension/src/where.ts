import { type Side, thisSide, uncOf } from "../../src/core/wsl";

/** Which file on this computer an editor's address means: in the Agents window a folder may be in WSL, or on another computer. */

export interface Address { scheme: string; authority: string; path: string; query: string; fsPath: string }

const AGENT_HOST = "vscode-agent-host";

/** The WSL distribution an address is in; undefined for one that is not in WSL. */
export function distroOf(uri: Pick<Address, "scheme" | "authority">): string | undefined {
  const authority = decodeURIComponent(uri.authority);
  if (uri.scheme === "vscode-remote") return /^wsl\+(.+)$/i.exec(authority)?.[1];
  if (uri.scheme !== AGENT_HOST) return undefined;
  // VS Code writes "wsl:Ubuntu" as "hex-<its bytes>", and a name without capitals as "wsl__debian".
  const hex = /^hex-((?:[0-9a-f]{2})+)$/i.exec(authority)?.[1];
  return /^wsl(?::|__)(.+)$/i.exec(hex ? Buffer.from(hex, "hex").toString("utf8") : authority)?.[1];
}

/** The path an agent's address stands for: it may carry another one than it shows. */
function shown(uri: Address): string {
  try {
    const real = JSON.parse(Buffer.from(new URLSearchParams(uri.query).get("_ah") ?? "", "base64").toString("utf8")) as { path?: unknown };
    if (typeof real.path === "string") return real.path;
  } catch { /* none given */ }
  return uri.path;
}

/** The file as this computer knows it; undefined when it is on another one, or is no file. */
export function localPath(uri: Address, here: Side = thisSide()): string | undefined {
  if (uri.scheme === "file") return uri.fsPath;
  if (uri.scheme === AGENT_HOST && uri.authority === "local") return shown(uri);
  const distro = distroOf(uri);
  if (!distro) return undefined;
  const path = uri.scheme === AGENT_HOST ? shown(uri) : uri.path;
  if (here.platform === "win32") return uncOf(distro, path);
  return here.distro?.toLowerCase() === distro.toLowerCase() ? path : undefined;
}

/** An address on a computer that this one cannot read files of: SSH, a tunnel, a container. */
export const elsewhere = (uri: Address): boolean => (uri.scheme === "vscode-remote" || uri.scheme === AGENT_HOST) && localPath(uri) === undefined;

/** Paths that are compared with what an agent wrote ("src/a.ts") have forward slashes, also on Windows. */
export const slashed = (path: string, here: Side = thisSide()) => (here.platform === "win32" ? path.replace(/\\/g, "/") : path);
