import { Workspace, LSPPlugin, type LSPClient, type WorkspaceFile } from "@codemirror/lsp-client";
import { Text } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";

/**
 * `file:///a/b%20c.py` for `/a/b c.py`. Language servers spell URIs their own way (`%40` for `@`), so
 * files are always compared by path (`pathOf`), never by URI string.
 */
export const fileUri = (path: string) => `file://${path.split("/").map(encodeURIComponent).join("/")}`;
export const pathOf = (uri: string) => {
  try {
    return decodeURIComponent(new URL(uri).pathname);
  } catch {
    return uri;
  }
};

/** An open file: in an editor (`view`), or a shadow with no editor (its text only). */
class OpenFile implements WorkspaceFile {
  constructor(readonly uri: string, readonly languageId: string, public version: number, public doc: Text, public view: EditorView | null) {}
  getView() {
    return this.view;
  }
}

/**
 * The files open in cognitune's editors, for one language server. Like the library's default workspace,
 * plus: a file opened again (an editor remounted) replaces its old view instead of failing; "go to
 * definition" in another file asks the page to open it (`open`) and waits for its editor; and shadow
 * files, open with given text but no editor, so the server reads a practice copy instead of the
 * original on disk (which still has the code behind the holes).
 */
export class AppWorkspace extends Workspace {
  files: OpenFile[] = [];
  private versions = new Map<string, number>();
  /** By path: who waits for an editor to open that file. */
  private waiting = new Map<string, (view: EditorView) => void>();
  /** Set by the page that hosts the editors: show this file (absolute path). */
  open: ((path: string) => void) | null = null;

  constructor(client: LSPClient) {
    super(client);
  }

  private nextVersion(uri: string) {
    const v = (this.versions.get(uri) ?? -1) + 1;
    this.versions.set(uri, v);
    return v;
  }

  getFile(uri: string) {
    const path = pathOf(uri);
    return this.files.find((f) => pathOf(f.uri) === path) ?? null;
  }

  syncFiles() {
    const out = [];
    for (const file of this.files) {
      if (!file.view) continue;
      const plugin = LSPPlugin.get(file.view);
      if (!plugin) continue;
      const changes = plugin.unsyncedChanges;
      if (changes.empty) continue;
      out.push({ changes, file, prevDoc: file.doc });
      file.doc = file.view.state.doc;
      file.version = this.nextVersion(file.uri);
      plugin.clear();
    }
    return out;
  }

  openFile(uri: string, languageId: string, view: EditorView) {
    this.add(new OpenFile(uri, languageId, 0, view.state.doc, view));
    const path = pathOf(uri);
    this.waiting.get(path)?.(view);
    this.waiting.delete(path);
  }

  /** Close the file's editor. Called by the editor's plugin as it goes away. */
  closeFile(uri: string, view?: EditorView) {
    const file = this.getFile(uri);
    // A newer editor (or a shadow) may already hold the file; only the editor that opened it closes it.
    if (!file || (view && file.view !== view)) return;
    this.remove(file);
  }

  /**
   * Keep exactly these shadow files open (absolute path, text), for files that have no editor. A file
   * with an editor is left alone; when its editor closes, the next call opens its shadow.
   */
  setShadows(list: { path: string; languageId: string; text: string }[]) {
    const want = new Map(list.map((s) => [s.path, s]));
    for (const f of [...this.files]) {
      if (f.view) continue;
      const s = want.get(pathOf(f.uri));
      if (!s || s.text !== f.doc.toString()) this.remove(f);
    }
    for (const s of list) {
      if (this.getFile(fileUri(s.path))) continue;
      this.add(new OpenFile(fileUri(s.path), s.languageId, 0, Text.of(s.text.split("\n")), null));
    }
  }

  private add(file: OpenFile) {
    const old = this.getFile(file.uri);
    if (old) this.remove(old);
    file.version = this.nextVersion(file.uri);
    this.files.push(file);
    this.client.didOpen(file);
  }

  private remove(file: OpenFile) {
    this.files = this.files.filter((f) => f !== file);
    this.client.didClose(file.uri);
  }

  displayFile(uri: string): Promise<EditorView | null> {
    const open = this.getFile(uri)?.getView();
    if (open) return Promise.resolve(open);
    if (!this.open || !uri.startsWith("file:")) return Promise.resolve(null);
    const path = pathOf(uri);
    this.open(path);
    return new Promise((resolve) => {
      this.waiting.set(path, resolve);
      setTimeout(() => {
        if (this.waiting.get(path) === resolve) this.waiting.delete(path), resolve(null);
      }, 5000);
    });
  }
}
