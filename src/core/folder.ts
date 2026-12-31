import { statSync } from "node:fs";
import { folderProblem, pathAt, thisSide } from "./wsl.js";

/** A folder someone named, as this computer knows it, and why it cannot be used when it cannot. */
export function folderAt(path: string): { dir: string; problem?: string } {
  const side = thisSide(), dir = pathAt(path, side);
  try {
    return statSync(dir).isDirectory() ? { dir } : { dir, problem: folderProblem(path, side) };
  } catch (e) {
    return { dir, problem: folderProblem(path, side, (e as NodeJS.ErrnoException).code ?? "unknown error") };
  }
}
