/**
 * Shiki, loaded on first use (it is large), with the colour themes every read-only code view uses:
 * the file viewer, the diff and code blocks in lessons. They match the practice editor's themes
 * (CodeMirror's light default is close to One Light; dark is One Dark), so code looks the same
 * wherever it shows.
 */
let shikiPromise: Promise<typeof import("shiki")> | null = null;
export const shiki = () => (shikiPromise ??= import("shiki"));

export const CODE_THEMES = { light: "one-light", dark: "one-dark-pro" } as const;
