import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, delimiter, join } from "node:path";
import type { PathStatus } from "./types.js";

/**
 * Puts the agent launcher's folder (`<cognitune home>/bin`) on the user's PATH, so a coding agent runs a plain
 * `cognitune`. An agent that may only run commands inside its folders (Copilot with no one to approve) refuses a
 * full path outside them, but runs a command found on PATH. Done with a marked block in the shell's startup file,
 * so removing it takes out exactly what was added. POSIX shells only: the launcher is a sh script.
 */

const START = "# >>> cognitune: agents run `cognitune` from here (Settings > Agent skills removes it) >>>";
const END = "# <<< cognitune <<<";

const block = (bin: string) => {
  // Written with $HOME when it lives there, so the file still reads right if the home folder moves.
  const dir = bin.startsWith(homedir() + "/") ? `$HOME${bin.slice(homedir().length)}` : bin;
  return `${START}\ncase ":$PATH:" in *":${dir}:"*) ;; *) export PATH="${dir}:$PATH" ;; esac\n${END}\n`;
};

export const launcherDir = (home: string) => join(home, "bin");

/** The startup files the user's shell reads: zsh's .zshrc; bash's .bashrc (and .bash_profile, which macOS login shells read); else .profile. */
export function profiles(shell = process.env.SHELL ?? ""): string[] {
  const h = homedir();
  const name = basename(shell);
  if (name === "zsh") return [join(h, ".zshrc")];
  if (name === "bash") return [join(h, ".bashrc"), ...(existsSync(join(h, ".bash_profile")) ? [join(h, ".bash_profile")] : [])];
  return [join(h, ".profile")];
}

const read = (f: string) => (existsSync(f) ? readFileSync(f, "utf8") : "");
const has = (f: string) => read(f).includes(START);

export function pathStatus(home: string): PathStatus {
  const bin = launcherDir(home);
  if (process.platform === "win32") return { supported: false, bin, inPath: false, files: [] };
  const inPath = (process.env.PATH ?? "").split(delimiter).includes(bin);
  return { supported: true, bin, inPath, files: profiles().map((file) => ({ file, added: has(file) })) };
}

/** Adds the block to each startup file that lacks it. Running shells keep their PATH: a new terminal has it. */
export function addToPath(home: string): PathStatus {
  const s = pathStatus(home);
  if (!s.supported) return s;
  for (const { file, added } of s.files) {
    if (added) continue;
    const text = read(file);
    writeFileSync(file, `${text}${text && !text.endsWith("\n") ? "\n" : ""}\n${block(s.bin)}`);
  }
  return pathStatus(home);
}

/** Takes the block out of every startup file it is in, and the blank line written before it. */
export function removeFromPath(home: string): PathStatus {
  const s = pathStatus(home);
  for (const { file, added } of s.files) {
    if (!added) continue;
    const text = read(file);
    const a = text.indexOf(START);
    const b = text.indexOf(END, a);
    if (b < 0) continue;
    const before = text.slice(0, a).replace(/\n\n$/, "\n");
    writeFileSync(file, before + text.slice(b + END.length).replace(/^\n/, ""));
  }
  return pathStatus(home);
}
