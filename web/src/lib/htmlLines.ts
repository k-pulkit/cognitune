/** Code as one string of HTML per line. */

const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
export const plainLines = (text: string) => text.split(/\r?\n/).map(escapeHtml);

/** The inside of each line of the highlighter's `<pre><code>`: one `span.line` per line. */
export function linesOfHtml(html: string): string[] {
  const open = html.indexOf(">", html.indexOf("<code")) + 1;
  return html.slice(open, html.lastIndexOf("</code>")).split("\n").map((l) => l.replace(/^<span class="line">/, "").replace(/<\/span>$/, ""));
}
