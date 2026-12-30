import { describe, expect, it } from "vitest";
import { codeToHtml } from "shiki";
import { linesOfHtml, plainLines } from "../web/src/lib/htmlLines";

const words = (html: string) => html.replace(/<[^>]+>/g, "").replace(/&#x3C;|&lt;/g, "<").replace(/&#x26;|&amp;/g, "&").replace(/&gt;/g, ">");

describe("coloured lines", () => {
  it("gives one line of HTML per line of text, blank and last ones too", async () => {
    const text = "/* a\n\n  b </code> */\nconst x = a < b && c;\n";
    for (const t of [text, text.replace(/\n/g, "\r\n")]) {
      const html = linesOfHtml(await codeToHtml(t, { lang: "ts", themes: { light: "one-light", dark: "one-dark-pro" }, defaultColor: false }));
      expect(html.map(words)).toEqual(text.split("\n"));
      expect(plainLines(t).map(words)).toEqual(text.split("\n"));
      // Every line of the comment has the comment's colour.
      expect(html[2].match(/--shiki-light:[^;"]+/)?.[0]).toBe(html[0].match(/--shiki-light:[^;"]+/)?.[0]);
    }
  });
});
