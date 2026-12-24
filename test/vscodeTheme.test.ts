import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { COLOR_IDS, findTheme, overrides, parseJsonc, readSyntax } from "../extension/src/theme";
import { contrast, isDarkKind, parseColor, scopeColor, type SyntaxTheme, tokensFrom, type VsKind } from "../web/src/lib/vscodeTheme";

describe("colours of the app from VS Code's", () => {
  it("reads the colour forms VS Code writes", () => {
    expect(parseColor("#fff")).toEqual([255, 255, 255, 1]);
    expect(parseColor("#00245180")).toEqual([0, 36, 81, 128 / 255]);
    expect(parseColor("rgba(1, 2, 3, 0.5)")).toEqual([1, 2, 3, 0.5]);
    expect(parseColor("")).toBeUndefined();
    expect(parseColor("red")).toBeUndefined();
  });

  it("keeps a readable theme's own colours, and lays see-through ones on the background", () => {
    const t = tokensFrom({ "editor-background": "#002451", "editor-foreground": "#ffffff", "sideBar-background": "#001c40", "panel-border": "#ffffff20" }, "dark");
    expect(t.bg).toEqual([0, 36, 81]);
    expect(t.ink).toEqual([255, 255, 255]);
    expect(t.side).toEqual([0, 28, 64]);
    expect(t.line).toEqual([32, 63, 103]);
  });

  it.each(["light", "dark", "hc-dark", "hc-light"] as VsKind[])("stays readable in %s when a theme sets nothing, or sets faint colours", (kind) => {
    const bg = isDarkKind(kind) ? "#101010" : "#fafafa";
    const faint = Object.fromEntries(COLOR_IDS.map((id) => [id, bg]));
    for (const vars of [{}, faint]) {
      const t = tokensFrom(vars, kind);
      for (const on of [t.bg, t.side, t.rail, t.status, t.raised]) {
        expect(contrast(t.ink, on)).toBeGreaterThanOrEqual(4.5);
        expect(contrast(t.muted, on)).toBeGreaterThanOrEqual(3.5);
        expect(contrast(t.accent, on)).toBeGreaterThanOrEqual(3.5);
      }
      expect(contrast(t["accent-ink"], t.accent)).toBeGreaterThanOrEqual(3.5);
      expect(contrast(t.line, t.bg)).toBeGreaterThanOrEqual(kind.startsWith("hc") ? 3 : 1.2);
    }
  });

  it("tones down a loud status bar and border, and keeps grey text apart from the text", () => {
    const light = tokensFrom({ "editor-background": "#ffffff", "editor-foreground": "#000000", "statusBar-background": "#007acc", "textLink-foreground": "#006ab1", descriptionForeground: "#000000" }, "light");
    expect(light.status).toEqual([255, 255, 255]);
    expect(light.accent).toEqual([0, 106, 177]);
    expect(contrast(light.ink, light.muted)).toBeGreaterThan(1.5);
    const vars = { "editor-background": "#282a36", "editor-foreground": "#f8f8f2", "panel-border": "#bd93f9" };
    expect(contrast(tokensFrom(vars, "dark").line, [40, 42, 54])).toBeLessThanOrEqual(2.5);
    expect(tokensFrom(vars, "hc-dark").line).toEqual([189, 147, 249]);
  });

  it("does not take a selection colour that hides the change counts on the row", () => {
    const t = tokensFrom({ "editor-background": "#002451", "editor-foreground": "#ffffff", "sideBar-background": "#001c40", "list-activeSelectionBackground": "#ffffff60", "editorError-foreground": "#f14c4c" }, "dark");
    expect(contrast(t.bad, t.sel)).toBeGreaterThanOrEqual(2);
    expect(contrast(t.sel, t.side)).toBeGreaterThanOrEqual(1.08);
  });

  it("asks the panel for every colour it uses", () => {
    const used = new Set<string>();
    tokensFrom(new Proxy({}, { get: (_, id) => (used.add(String(id)), undefined) }), "dark");
    expect([...used].filter((id) => !COLOR_IDS.includes(id))).toEqual([]);
  });

  it("takes the most specific rule for a scope", () => {
    const theme = { name: "x", type: "dark", colors: {}, tokenColors: [{ scope: "string.regexp", settings: { foreground: "#111111" } }, { scope: "string, comment", settings: { foreground: "#222222" } }] } as SyntaxTheme;
    expect(scopeColor(theme, "string.regexp").color).toBe("#111111");
    expect(scopeColor(theme, "comment").color).toBe("#222222");
    expect(scopeColor(theme, "stringy").color).toBeUndefined();
  });
});

describe("syntax colours from the theme's file", () => {
  const dir = mkdtempSync(join(tmpdir(), "theme-"));
  const file = (name: string, text: string) => writeFileSync(join(dir, name), text);
  const entry = (path: string) => ({ id: "Mine", label: "Mine", uiTheme: "vs-dark", path: `./${path}`, root: dir });

  it("reads comments and trailing commas, and leaves strings alone", () => {
    expect(parseJsonc('\uFEFF{ // c\n "a": "http://x/*y*/", /* z */ "b": [1, 2,], "c": ",]", }')).toEqual({ a: "http://x/*y*/", b: [1, 2], c: ",]" });
  });

  it("puts included rules first, then the theme's, then the user's", () => {
    file("base.json", '{ "colors": { "editor.background": "#000000" }, "tokenColors": [{ "scope": "comment", "settings": { "foreground": "#010101" } }] }');
    file("top.json", '{ "include": "./base.json", "tokenColors": [{ "scope": "comment", "settings": { "foreground": "#020202" } }] }');
    const t = readSyntax(entry("top.json"), { comments: "#030303", "[Other]": { strings: "#040404" }, "[Mi*]": { strings: { foreground: "#050505" } } });
    expect(t?.type).toBe("dark");
    expect(t?.colors).toEqual({ "editor.background": "#000000" });
    expect(t?.tokenColors.map((r) => r.settings.foreground)).toEqual(["#010101", "#020202", "#030303", "#050505"]);
  });

  it("gives null for a file it cannot use", () => {
    file("loop.json", '{ "include": "./loop.json" }');
    file("bad.json", "{ nope");
    for (const p of ["loop.json", "bad.json", "missing.json", "old.tmTheme"]) expect(readSyntax(entry(p), undefined)).toBeNull();
    expect(readSyntax(undefined, undefined)).toBeNull();
    expect(overrides(null, [])).toEqual([]);
  });

  it("finds the theme on screen among the chosen and the preferred ones", () => {
    const e = [
      { id: "Dark Modern", uiTheme: "vs-dark", path: "", root: "" },
      { id: "Light Modern", uiTheme: "vs", path: "", root: "" },
      { label: "Mine", uiTheme: "vs-dark", path: "", root: "" },
    ];
    expect(findTheme(e, ["Mine", "Light Modern"], 2)?.label).toBe("Mine");
    expect(findTheme(e, ["Mine", "Light Modern"], 1)?.id).toBe("Light Modern");
    expect(findTheme(e, ["Default Dark Modern"], 2)?.id).toBe("Dark Modern");
    expect(findTheme(e, ["Gone"], 2)).toBeUndefined();
  });
});
