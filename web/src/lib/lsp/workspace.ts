import { Workspace, LSPPlugin, type LSPClient, type WorkspaceFile } from "@codemirror/lsp-client";
import type { Text } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";

/** `file:///a/b c.py` for `/a/b c.py`, encoded the way the server's `pathToFileURL` does. */
export const fileUri = (path: string) => new URL(`file://${path}`).href;
export const pathOf = (uri: string) => decodeURIComponent(new URL(uri).pathname);

class OpenFile implements WorkspaceFile {
  constructor(readonly uri: string, readonly languageId: string, public version: number, public doc: Text, public view: EditorView) {}
  getView() {
    return this.view;
  }
}

/**
 * The files open in cognitune's editors, for one language server. Like the library's default workspace,
 * plus: a file opened again (an editor remounted) replaces its old view instead of failing, and
 * "go to definition" in another file asks the page to open it (`open`) and waits for its editor.
 */
export class AppWorkspace extends Workspace {
  files: OpenFile[] = [];
  private versions = new Map<string, number>();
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

  syncFiles() {
    const out = [];
    for (const file of this.files) {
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
    if (this.getFile(uri)) this.closeFile(uri);
    const file = new OpenFile(uri, languageId, this.nextVersion(uri), view.state.doc, view);
    this.files.push(file);
    this.client.didOpen(file);
    this.waiting.get(uri)?.(view);
    this.waiting.delete(uri);
  }

  closeFile(uri: string) {
    if (!this.getFile(uri)) return;
    this.files = this.files.filter((f) => f.uri !== uri);
    this.client.didClose(uri);
  }

  displayFile(uri: string): Promise<EditorView | null> {
    const open = this.getFile(uri)?.getView();
    if (open) return Promise.resolve(open);
    if (!this.open || !uri.startsWith("file:")) return Promise.resolve(null);
    this.open(pathOf(uri));
    return new Promise((resolve) => {
      this.waiting.set(uri, resolve);
      setTimeout(() => {
        if (this.waiting.get(uri) === resolve) this.waiting.delete(uri), resolve(null);
      }, 5000);
    });
  }
}
