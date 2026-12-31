import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, extname, join, relative, resolve, sep, basename } from "node:path";
import { importGraph } from "./graph.js";
import { pathAt, thisSide } from "./wsl.js";
import type { DiffFile, DiffSpec, FileContent, GitRepo, Graph, Project, TreeNode } from "./types.js";
import { notFound, UserError } from "./errors.js";

/** Read-only view of a project's folders: tree, files, git. */

const SKIP_DIRS = new Set([
  ".git", "node_modules", ".venv", "venv", "__pycache__", ".pytest_cache", ".mypy_cache", ".ruff_cache",
  "dist", "build", "out", "target", ".next", ".turbo", ".cache", "cdk.out", ".idea", ".tox", "coverage",
]);
const MAX_FILE_BYTES = 400_000;
/** git's well-known id of the empty tree. */
const EMPTY_TREE = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";
/** DiffSpec.head value for "staged changes only" (the index against base). */
const STAGED = "STAGED";
/** How deep to look for nested git repos under a folder that is not one. */
const REPO_SCAN_DEPTH = 4;
const MAX_TREE_FILES = 20_000;

const LANGS: Record<string, string> = {
  ".ts": "typescript", ".tsx": "tsx", ".js": "javascript", ".jsx": "jsx", ".mjs": "javascript", ".cjs": "javascript",
  ".py": "python", ".go": "go", ".rs": "rust", ".java": "java", ".kt": "kotlin", ".rb": "ruby", ".php": "php",
  ".cs": "csharp", ".c": "c", ".h": "c", ".cpp": "cpp", ".hpp": "cpp", ".swift": "swift", ".scala": "scala",
  ".sh": "bash", ".zsh": "bash", ".bash": "bash", ".sql": "sql", ".json": "json", ".yaml": "yaml", ".yml": "yaml",
  ".toml": "toml", ".md": "markdown", ".html": "html", ".css": "css", ".scss": "scss", ".vue": "vue",
  ".svelte": "svelte", ".tf": "hcl", ".hcl": "hcl", ".xml": "xml", ".ini": "ini", ".dockerfile": "docker",
  ".lua": "lua", ".r": "r", ".dart": "dart", ".ex": "elixir", ".exs": "elixir", ".jinja": "jinja", ".j2": "jinja",
};

export function langOf(path: string): string {
  const name = basename(path).toLowerCase();
  if (name === "dockerfile") return "docker";
  if (name === "makefile") return "make";
  return LANGS[extname(name)] ?? "text";
}

export function hashText(text: string): string {
  return createHash("sha1").update(text).digest("hex").slice(0, 12);
}

function git(cwd: string, args: string[]): string {
  // A missing folder makes git's spawn fail with ENOENT, which reads like "git is not installed": say what it is.
  if (!existsSync(cwd)) throw notFound(`folder ${cwd}`);
  return execFileSync("git", args, { cwd, encoding: "utf8", maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "ignore"] });
}

export function isGitRepo(dir: string): boolean {
  try {
    return git(dir, ["rev-parse", "--is-inside-work-tree"]).trim() === "true";
  } catch {
    return false;
  }
}

/** How bundle() starts its last line when a file did not fit. */
const BUNDLE_CUT = "(Not included, too large for one prompt:";

/** The real path (symlinks resolved), or the path itself when it does not exist. */
function realOrSelf(p: string): string {
  try {
    return realpathSync(p);
  } catch {
    return p;
  }
}

export class Workspace {
  constructor(readonly project: Project) {}

  /**
   * A view for one read-only pass over many items (the Library's staleness checks): each file is hashed and each
   * diff taken once. Not for jobs: a job hashes after its model call, when the code may have changed.
   */
  snapshot(): Workspace {
    return new Snapshot(this.project);
  }

  get roots(): string[] {
    return [this.project.root, ...this.project.contexts];
  }

  /**
   * `path` as an absolute path spelled from one of the project's folders. A path through a symlink (git gives the
   * real path: macOS temp folders are /private/var, opened as /var) is matched by its real path and spelled from
   * the folder the project was opened as. Unchanged when it is outside every folder.
   */
  private spelled(path: string): string {
    const abs = resolve(pathAt(path, thisSide()));
    const inside = (p: string, r: string) => p === r || p.startsWith(r.endsWith(sep) ? r : r + sep);
    if (this.roots.some((r) => inside(abs, r))) return abs;
    const real = realOrSelf(abs);
    for (const r of this.roots) {
      const rr = realOrSelf(r);
      if (inside(real, rr)) return real === rr ? r : join(r, relative(rr, real));
    }
    return abs;
  }

  /** Throw unless `path` is inside one of the project's folders. Returns the absolute path. */
  guard(path: string): string {
    const abs = this.spelled(path);
    const ok = this.roots.some((r) => abs === r || abs.startsWith(r.endsWith(sep) ? r : r + sep));
    if (!ok) throw new UserError(`outside the project: ${path}`);
    return abs;
  }

  rel(path: string): string {
    const abs = this.spelled(path);
    for (const r of this.roots) {
      if (abs.startsWith(r + sep)) {
        const inner = relative(r, abs);
        return r === this.project.root ? inner : `${basename(r)}/${inner}`;
      }
    }
    return abs;
  }

  /** Inverse of rel(): a path the model wrote back to an absolute one, or undefined if unknown. */
  absFromRel(rel: string | undefined): string | undefined {
    if (!rel) return undefined;
    const clean = rel.replace(/^\.\//, "");
    const candidates = [join(this.project.root, clean)];
    for (const c of this.project.contexts) {
      const name = basename(c);
      if (clean.startsWith(name + "/")) candidates.push(join(c, clean.slice(name.length + 1)));
    }
    if (clean.startsWith("/")) candidates.unshift(clean);
    for (const c of candidates) {
      try {
        if (statSync(this.guard(c)).isFile()) return c;
      } catch {
        /* next */
      }
    }
    return undefined;
  }

  // ---- tree ------------------------------------------------------------

  tree(): TreeNode[] {
    return this.roots.filter((r) => existsSync(r)).map((r) => {
      const files = listFiles(r);
      return {
        name: r === this.project.root ? this.project.name : basename(r),
        path: r,
        kind: "dir" as const,
        children: buildTree(r, files),
        ...(files.length >= MAX_TREE_FILES ? { cut: true } : {}),
      };
    });
  }

  /** Every file in the main folder, absolute paths. */
  files(): string[] {
    const r = this.project.root;
    return existsSync(r) ? listFiles(r).map((f) => join(r, f)) : [];
  }

  /** The innermost git repository inside the project that holds `path`; undefined when there is none, or `path` is outside the project. */
  repoOf(path: string): string | undefined {
    let at: string;
    try {
      at = this.guard(path);
    } catch {
      return undefined; // a question about another project than the open file's
    }
    for (let d = dirname(at); d === this.project.root || d.startsWith(this.project.root + sep); d = dirname(d)) if (existsSync(join(d, ".git"))) return d;
    return undefined;
  }

  /** The project's files, those of `repo` first and all there: a folder of many repositories may be cut before it. */
  filesFrom(repo?: string): string[] {
    const all = this.files();
    if (!repo || repo === this.project.root) return all;
    const own = listFiles(repo).map((f) => join(repo, f)), has = new Set(own);
    return [...own, ...all.filter((f) => !has.has(f))];
  }

  graph(): Graph {
    return importGraph(this.project.root, this.files());
  }

  /**
   * The file's recent git history with patches, newest first, cut to `maxBytes`.
   * Throws when the file is not in a git repo.
   */
  history(path: string, maxBytes: number): string {
    const abs = this.guard(path);
    const dir = dirname(abs);
    if (!isGitRepo(dir)) throw new UserError("the history lens needs a file inside a git repo");
    const out = git(dir, ["log", "--follow", "-n", "15", "-p", "--format=--- commit %h, %an, %cr%n%s%n%n%b", "--", abs]);
    if (!out.trim()) throw new UserError("this file has no commits yet");
    return out.length > maxBytes ? `${out.slice(0, maxBytes)}\n(older history cut)` : out;
  }

  // ---- files -----------------------------------------------------------

  read(path: string): FileContent {
    const abs = this.guard(path);
    const st = statSync(abs);
    if (!st.isFile()) throw new UserError("not a file");
    const buf = readFileSync(abs);
    const truncated = buf.length > MAX_FILE_BYTES;
    const slice = truncated ? buf.subarray(0, MAX_FILE_BYTES) : buf;
    const text = slice.includes(0) ? "(binary file)" : slice.toString("utf8");
    return { path: abs, rel: this.rel(abs), lang: langOf(abs), text, hash: hashText(text), truncated };
  }

  /** A project file with this text in place of what is on disk: unsaved edits, or an old version. It need not exist. */
  asRead(path: string, text: string): FileContent {
    const abs = this.guard(path);
    const cut = text.slice(0, MAX_FILE_BYTES);
    return { path: abs, rel: this.rel(abs), lang: langOf(abs), text: cut, hash: hashText(cut), truncated: cut.length < text.length };
  }

  hash(path: string): string | null {
    try {
      return this.read(path).hash;
    } catch {
      return null;
    }
  }

  /**
   * Files with line numbers, for a prompt. Stops at `maxBytes` and says which files were cut,
   * so the model knows it did not see everything.
   */
  bundle(paths: string[], maxBytes: number): string {
    const parts: string[] = [];
    let used = 0;
    const cut: string[] = [];
    for (const p of paths) {
      let f: FileContent;
      try {
        f = this.read(p);
      } catch {
        continue;
      }
      const numbered = f.text.split("\n").map((l, i) => `${String(i + 1).padStart(4)}| ${l}`).join("\n");
      const block = `=== FILE ${f.rel} (${f.lang}) ===\n${numbered}\n`;
      if (used + block.length > maxBytes) {
        cut.push(f.rel);
        continue;
      }
      used += block.length;
      parts.push(block);
    }
    if (cut.length) parts.push(`${BUNDLE_CUT} ${cut.join(", ")})`);
    return parts.join("\n");
  }

  /** True when bundle() had to leave a file out. Looks at the last line only: code may hold the same words. */
  static bundleCut(bundle: string): boolean {
    return bundle.slice(bundle.lastIndexOf("\n") + 1).startsWith(BUNDLE_CUT);
  }

  // ---- git -------------------------------------------------------------

  /**
   * Git repos in the project: a folder that is itself in a repo counts as one; otherwise
   * sub-folders are scanned (up to REPO_SCAN_DEPTH levels, not inside a found repo), so a
   * workspace folder that holds many repos lists each of them.
   */
  repos(): GitRepo[] {
    const found: string[] = [];
    const scan = (dir: string, depth: number) => {
      let entries;
      try {
        entries = readdirSync(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const e of entries) {
        if (!e.isDirectory() || e.name.startsWith(".") || SKIP_DIRS.has(e.name)) continue;
        const p = join(dir, e.name);
        if (existsSync(join(p, ".git"))) found.push(p);
        else if (depth < REPO_SCAN_DEPTH) scan(p, depth + 1);
      }
    };
    for (const r of this.roots) {
      if (!existsSync(r)) continue;
      if (isGitRepo(r)) found.push(r);
      else scan(r, 1);
    }
    return found.map((path) => {
      let branch = "";
      try {
        branch = git(path, ["rev-parse", "--abbrev-ref", "HEAD"]).trim();
      } catch {
        /* no commits yet */
      }
      const name = path === this.project.root ? this.project.name : this.project.contexts.includes(path) ? basename(path) : this.rel(path);
      return { path, name, branch };
    });
  }

  /** The repo folder for a request: the given one (checked), or the project root. */
  private repo(path?: string): string | null {
    const dir = path ? this.guard(path) : this.project.root;
    return isGitRepo(dir) ? dir : null;
  }

  refs(repoPath?: string): { branches: string[]; commits: { sha: string; subject: string; when: string }[]; current: string } {
    const root = this.repo(repoPath);
    if (!root) return { branches: [], commits: [], current: "" };
    let current = "";
    try {
      current = git(root, ["rev-parse", "--abbrev-ref", "HEAD"]).trim();
    } catch {
      /* repo with no commits */
    }
    let branches: string[] = [];
    let commits: { sha: string; subject: string; when: string }[] = [];
    try {
      branches = git(root, ["for-each-ref", "--format=%(refname:short)", "refs/heads", "refs/remotes"])
        .split("\n").filter(Boolean).filter((b) => !b.endsWith("/HEAD"));
      commits = git(root, ["log", "-30", "--format=%h%x09%s%x09%cr"]).split("\n").filter(Boolean).map((l) => {
        const [sha, subject, when] = l.split("\t");
        return { sha, subject, when };
      });
    } catch {
      /* repo with no commits */
    }
    return { branches, commits, current };
  }

  /**
   * A ref git can diff. HEAD in a repo with no commits becomes the empty tree, so a new repo
   * shows all its files as added.
   */
  private resolveRef(root: string, ref: string): string {
    if (!/^[\w./~^@{}-]+$/.test(ref) || ref.startsWith("-")) throw new UserError(`bad ref: ${ref}`);
    try {
      git(root, ["rev-parse", "--verify", "--quiet", `${ref}^{commit}`]);
      return ref;
    } catch {
      if (ref === "HEAD") return EMPTY_TREE;
      throw new UserError(`bad ref: ${ref} is not a commit`);
    }
  }

  /**
   * What a diff is between, in a form that does not move: the repo folder and the commit id each
   * ref points at now. `fixed` is true when both sides are commits, so the code can never change;
   * the working tree and the index (`head` "" or STAGED) can.
   */
  diffIdentity(spec: DiffSpec): { repo: string; base: string; head: string; fixed: boolean } {
    const root = this.repo(spec.repo);
    if (!root) throw new UserError(`${spec.repo ?? this.project.root} is not a git repository: a diff needs the repo folder (diff.repo), or make a guide without a diff`);
    const id = (ref: string) => {
      const r = this.resolveRef(root, ref);
      return r === EMPTY_TREE ? r : git(root, ["rev-parse", "--verify", `${r}^{commit}`]).trim();
    };
    const fixed = spec.head !== "" && spec.head !== STAGED;
    return { repo: root, base: id(spec.base), head: fixed ? id(spec.head) : spec.head, fixed };
  }

  /**
   * Changed files between `base` and `head` (empty head = working tree, untracked files included;
   * `STAGED` = the index, so only what `git commit` would take).
   * `--relative` keeps paths relative to the folder, also when it sits inside a bigger repo.
   * `only` limits it to one file (absolute path); `full` puts the whole file in the patch as context,
   * so the page can show and colour every line, not only the changed ones.
   */
  diff(spec: DiffSpec, { only, full = false }: { only?: string; full?: boolean } = {}): DiffFile[] {
    const root = this.repo(spec.repo);
    if (!root) return [];
    const staged = spec.head === STAGED;
    const range = staged
      ? ["--cached", this.resolveRef(root, spec.base)]
      : (spec.head ? [spec.base, spec.head] : [spec.base]).map((r) => this.resolveRef(root, r));
    const files: DiffFile[] = [];
    const numstat = git(root, ["diff", "--relative", "--numstat", "-M", ...range, "--"]).split("\n").filter(Boolean);
    const status = new Map<string, string>();
    /** New path to old path, for renames. */
    const renamedFrom = new Map<string, string>();
    for (const l of git(root, ["diff", "--relative", "--name-status", "-M", ...range, "--"]).split("\n").filter(Boolean)) {
      const parts = l.split("\t");
      status.set(parts[parts.length - 1], parts[0][0]);
      if (parts[0][0] === "R" && parts.length === 3) renamedFrom.set(parts[2], parts[1]);
    }
    for (const l of numstat) {
      const [add, del, ...rest] = l.split("\t");
      let path = rest.join("\t");
      // numstat writes renames as "dir/{old => new}" or "old => new"
      if (path.includes(" => ")) path = path.replace(/\{[^}]* => ([^}]*)\}/, "$1").replace(/^.* => /, "");
      if (only && join(root, path) !== only) continue;
      const s = status.get(path) ?? "M";
      // A rename needs both paths: with only the new one git cannot pair them and shows a whole new file.
      const from = renamedFrom.get(path);
      // A blank context line must keep its leading space: the row parsers count rows by their first character.
      const patch = git(root, ["-c", "diff.suppressBlankEmpty=false", "diff", "--relative", "-M", ...(full ? ["--unified=1000000"] : []), ...range, "--", ...(from ? [from] : []), path]);
      files.push({
        path: join(root, path),
        status: s === "A" ? "added" : s === "D" ? "deleted" : s === "R" ? "renamed" : "modified",
        additions: Number(add) || 0,
        deletions: Number(del) || 0,
        patch,
      });
    }
    if (!spec.head) {
      const untracked = git(root, ["ls-files", "--others", "--exclude-standard"]).split("\n").filter(Boolean);
      for (const rel of untracked.slice(0, 200)) {
        const abs = join(root, rel);
        if (only && abs !== only) continue;
        let text = "";
        try {
          text = this.read(abs).text;
        } catch {
          continue;
        }
        // A file that ends in a newline has no extra empty last line (git shows it the same way).
        const lines = text.split("\n");
        if (lines.length > 1 && lines[lines.length - 1] === "") lines.pop();
        const patch = `--- /dev/null\n+++ b/${rel}\n@@ -0,0 +1,${lines.length} @@\n${lines.map((l) => "+" + l).join("\n")}`;
        files.push({ path: abs, status: "added", additions: lines.length, deletions: 0, patch });
      }
    }
    return files;
  }
}

/** Files under `root`, relative paths. Uses git when it can (respects .gitignore), else walks. */
class Snapshot extends Workspace {
  private readonly hashes = new Map<string, string | null>();
  private readonly diffs = new Map<string, DiffFile[]>();

  override hash(path: string): string | null {
    if (!this.hashes.has(path)) this.hashes.set(path, super.hash(path));
    return this.hashes.get(path)!;
  }

  override diff(spec: DiffSpec, o: { only?: string; full?: boolean } = {}): DiffFile[] {
    const key = JSON.stringify([spec, o]);
    let d = this.diffs.get(key);
    if (!d) this.diffs.set(key, (d = super.diff(spec, o)));
    return d;
  }
}

/** The change between two texts as a patch, for a diff that git does not know. Empty when they are the same. */
export function patchOf(rel: string, before: string, after: string): string {
  const dir = mkdtempSync(join(tmpdir(), "cognitune-diff-"));
  try {
    writeFileSync(join(dir, "a"), before);
    writeFileSync(join(dir, "b"), after);
    try {
      git(dir, ["diff", "--no-index", "--no-color", "--no-ext-diff", "--", "a", "b"]);
      return "";
    } catch (e) {
      // Exit code 1 only says that they differ.
      const out = String((e as { stdout?: unknown }).stdout ?? "");
      const at = out.indexOf("@@");
      return at < 0 ? "" : `--- a/${rel}\n+++ b/${rel}\n${out.slice(at)}`;
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** A repo's own file list (tracked and untracked, its .gitignore applied), relative to `dir`; null when git fails. */
function gitFiles(dir: string): string[] | null {
  try {
    return git(dir, ["ls-files", "--cached", "--others", "--exclude-standard"]).split("\n").filter((p) => p && existsSync(join(dir, p)));
  } catch {
    return null;
  }
}

export function listFiles(root: string, max = MAX_TREE_FILES): string[] {
  if (isGitRepo(root)) {
    const files = gitFiles(root);
    if (files) return files.slice(0, max);
  }
  const out: string[] = [];
  const walk = (dir: string) => {
    if (out.length >= max) return;
    // A repo inside a folder that is not one: ask its git, so its .gitignore holds (build output, worktree copies).
    if (dir !== root && existsSync(join(dir, ".git"))) {
      const files = gitFiles(dir);
      if (files) {
        const rel = relative(root, dir);
        for (const f of files) {
          if (out.length >= max) return;
          out.push(join(rel, f));
        }
        return;
      }
    }
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (out.length >= max) return;
      if (e.name.startsWith(".") && e.name !== ".github" && e.name !== ".claude") continue;
      const p = join(dir, e.name);
      if (e.isDirectory()) {
        // .claude/worktrees holds full copies of a repo (git worktrees): skip it like node_modules.
        const worktrees = e.name === "worktrees" && basename(dir) === ".claude";
        if (!SKIP_DIRS.has(e.name) && !worktrees) walk(p);
      } else if (e.isFile()) out.push(relative(root, p));
    }
  };
  walk(root);
  return out;
}

export function buildTree(root: string, files: string[]): TreeNode[] {
  const top: TreeNode = { name: "", path: root, kind: "dir", children: [] };
  for (const rel of files) {
    const parts = rel.split("/");
    let node = top;
    parts.forEach((part, i) => {
      const isFile = i === parts.length - 1;
      node.children ??= [];
      let child = node.children.find((c) => c.name === part && c.kind === (isFile ? "file" : "dir"));
      if (!child) {
        child = { name: part, path: join(node.path, part), kind: isFile ? "file" : "dir" };
        if (!isFile) child.children = [];
        node.children.push(child);
      }
      node = child;
    });
  }
  const sort = (n: TreeNode) => {
    n.children?.sort((a, b) => (a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === "dir" ? -1 : 1));
    n.children?.forEach(sort);
  };
  sort(top);
  return top.children ?? [];
}

/** Sub-folders of `dir`, for the folder picker. */
export function browse(dir: string): { path: string; parent: string | null; dirs: string[]; isGit: boolean } {
  const abs = resolve(dir);
  const dirs = readdirSync(abs, { withFileTypes: true })
    .filter((e) => e.isDirectory() && !e.name.startsWith(".") && !SKIP_DIRS.has(e.name))
    .map((e) => e.name)
    .sort((a, b) => a.localeCompare(b));
  const parent = resolve(abs, "..");
  return { path: abs, parent: parent === abs ? null : parent, dirs, isGit: existsSync(join(abs, ".git")) };
}
