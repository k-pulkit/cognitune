// Browser smoke test: drives every page end to end against a running server with COGNITUNE_AGENT=fake.
//
//   COGNITUNE_HOME=$(mktemp -d) COGNITUNE_AGENT=fake node dist/cli.js . --port 4799 --no-open &
//   node test/ui-smoke.mjs [--url http://127.0.0.1:4799] [--shots DIR] [--dark]
//
// Needs a Chromium: CHROME=/path/to/chrome, else the newest one in ~/.cache/ms-playwright.
import { existsSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright-core";

const arg = (name, def) => {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : def;
};
const url = arg("--url", "http://127.0.0.1:4799");
const shots = arg("--shots", "");
const dark = process.argv.includes("--dark");

function chrome() {
  if (process.env.CHROME) return process.env.CHROME;
  const cache = join(homedir(), ".cache", "ms-playwright");
  const dirs = existsSync(cache) ? readdirSync(cache).filter((d) => d.startsWith("chromium-")).sort().reverse() : [];
  for (const d of dirs) {
    const p = join(cache, d, "chrome-linux64", "chrome");
    if (existsSync(p)) return p;
  }
  throw new Error("no Chromium found; set CHROME");
}

const errors = [];
let failed = 0;
const ok = (cond, msg) => {
  console.log(`${cond ? "ok  " : "FAIL"} ${msg}`);
  if (!cond) failed++;
};

const browser = await chromium.launch({ executablePath: chrome() });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, colorScheme: dark ? "dark" : "light" });
page.on("pageerror", (e) => errors.push(String(e)));
page.on("console", (m) => m.type() === "error" && !/Failed to load resource/.test(m.text()) && errors.push(m.text()));
page.on("response", (r) => r.status() >= 500 && errors.push(`${r.status()} ${r.request().method()} ${r.url()}`));
const shot = async (name) => {
  if (!shots) return;
  mkdirSync(shots, { recursive: true });
  await page.screenshot({ path: join(shots, `${name}${dark ? "-dark" : ""}.png`) });
};

// Feature switches: this run uses every page, so turn them all on; the core view is checked at the end, and
// the switches are put back as they were (the server may be using the real home folder).
const FEATURE_IDS = ["review", "quiz", "practice", "teach", "tutor", "walk", "hunt", "paths", "map", "today", "progress", "notes"];
const featuresBefore = Object.fromEntries(Object.entries((await (await page.request.get(`${url}/api/settings`)).json()).settings).filter(([k]) => k.startsWith("features.")));
const setFeatures = (on) => page.request.put(`${url}/api/settings`, { data: Object.fromEntries(FEATURE_IDS.map((f) => [`features.${f}`, on])) });
await setFeatures(true);

// Projects
await page.goto(url);
// The code toolbars start folded (« shows the rest); these checks use the tools, so open them once.
await page.evaluate(() => localStorage.setItem("cognitune.toolbar-more", "1"));
await page.getByRole("heading", { name: "cognitune" }).waitFor();
ok(await page.getByText("Open a folder").isVisible(), "projects page shows 'Open a folder'");
await shot("1-projects");
const projects = await (await page.request.get(`${url}/api/projects`)).json();
ok(projects.length > 0, "a project is listed");
const pid = projects[0].id;

// Explore: open a file, make a lens
await page.goto(`${url}/p/${pid}/explore`);
await page.getByPlaceholder("Filter files").fill("prompts.ts");
await page.getByText("prompts.ts", { exact: true }).click();
await page.locator(".code-view .line").first().waitFor();
ok((await page.locator(".code-view .line").count()) > 50, "file opens in the viewer with lines");
await shot("2-explore");
await page.getByRole("button", { name: "Data flow" }).click();
await page.getByRole("button", { name: "Make the lens" }).click();
await page.getByText(/Reading the files|Finding the core idea/).waitFor();
ok(true, "job progress shows");
await page.waitForURL(/\/lens\//, { timeout: 30000 });
await page.getByText(/^Walkthrough/).waitFor();
ok(await page.getByText("How src/core/prompts.ts works").isVisible(), "lens page shows the title");
ok(await page.getByText("In one sentence").isVisible(), "lens opens with the one-sentence idea");
await page.getByText("Think first, then show the answer").first().click();
await page.getByText("It does the thing.").waitFor();
ok(true, "a step's check-yourself answer reveals");
ok((await page.locator("li.lens-step .code-view .line").count()) > 0, "steps show their own lines of code");
await page.getByRole("button", { name: "One at a time" }).click();
await page.getByText("Step 1 of 4").waitFor();
ok(true, "one-step-at-a-time mode");
await page.getByRole("button", { name: "All steps" }).click();
await page.locator(".prose-g svg").first().waitFor({ timeout: 15000 }).catch(() => {});
ok((await page.locator(".prose-g svg").count()) > 0, "mermaid diagram rendered");
// A pie chart draws the same SVG twice, so a theme change that keeps the colours must not lose it.
{
  const p = await browser.newPage({ colorScheme: "light" });
  await p.route(/\/api\/.*lenses\//, async (r) => {
    const res = await r.fetch();
    await r.fulfill({ response: res, body: (await res.text()).replace(/```mermaid\\n[\s\S]*?```/g, '```mermaid\\npie\\n  \\"a\\" : 3\\n  \\"b\\" : 5\\n```') });
  });
  await p.goto(page.url());
  await p.locator(".md-figure svg").first().waitFor();
  await p.locator('button[title^="Theme:"]').click(); // System to Light: both light here
  await p.waitForTimeout(800);
  ok((await p.locator(".md-figure svg").count()) > 0, "a diagram stays when the theme choice changes");
  await p.close();
}
await page.getByRole("button", { name: "open file" }).nth(1).click();
await page.locator(".code-view .line.hl").first().waitFor();
ok(true, "a step opens the whole file at its line");
await shot("3-lens");
// Revise one block: select its text, the button opens a box, the rewrite lands with Undo.
await page.locator("[data-block]").first().evaluate((el) => {
  el.scrollIntoView({ block: "center" });
  const r = document.createRange();
  r.selectNodeContents(el);
  const sel = window.getSelection();
  sel.removeAllRanges();
  sel.addRange(r);
  el.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
});
await page.getByRole("button", { name: /^Revise / }).click();
await page.getByPlaceholder(/Show this with real numbers/).fill("Shorter.");
await page.getByRole("button", { name: "Rewrite", exact: true }).click();
await page.getByRole("button", { name: "Undo" }).first().waitFor({ timeout: 30000 });
ok(true, "revise: a selection in a block opens the box, and the rewrite offers Undo");

// Quiz from the lens
await page.getByRole("button", { name: "Quiz me on this" }).click();
await page.waitForURL(/\/quiz\//, { timeout: 30000 });
const boxes = page.getByPlaceholder("Your answer, in your own words");
await boxes.first().waitFor();
const n = await boxes.count();
ok(n >= 1, `quiz shows ${n} questions`);
for (let i = 0; i < n; i++) await boxes.nth(i).fill(i === 0 ? "short" : "a long enough answer to count as right");
await page.getByRole("button", { name: "Sure" }).first().click();
await shot("4-quiz");
await page.getByRole("button", { name: /Grade my answers/ }).click();
await page.getByText("Score").waitFor({ timeout: 30000 });
ok(await page.getByText("A good answer:").first().isVisible(), "grades show a model answer");
await shot("5-graded");

// Practice
await page.goto(`${url}/p/${pid}/explore`);
await page.getByRole("button", { name: "Practice" }).click();
await page.getByRole("button", { name: "Make the practice" }).click();
await page.waitForURL(/\/practice\//, { timeout: 30000 });
await page.locator(".cm-content").waitFor();
ok(await page.getByText("HOLE 1", { exact: true }).isVisible(), "practice shows hole 1");
await page.getByText("Show a hint").click();
ok(await page.getByText("Look at the names.").isVisible(), "a hint opens");
await page.locator(".cm-content").click();
await page.keyboard.type("// my try");
await page.getByText("saved").waitFor();
await page.getByRole("button", { name: "Check my work" }).click();
await page.getByText("Fake review.").waitFor({ timeout: 30000 });
ok(true, "review shows");
await page.getByRole("button", { name: "Show original" }).click();
await page.locator(".code-view .line.hole").first().waitFor();
ok(true, "original shows with holes marked");
await shot("6-practice");

// Library, Progress, Changes, Settings
await page.goto(`${url}/p/${pid}/library`);
await page.getByText("How src/core/prompts.ts works").first().waitFor();
ok(true, "library lists the lens");
await shot("7-library");
await page.goto(`${url}/p/${pid}/progress`);
// Progress rolls files up into folders: drill into src, then search for the file.
await page.locator("tbody tr", { hasText: /^src/ }).first().click();
await page.waitForURL(/[?&]in=src/);
await page.getByPlaceholder("Search in here").fill("prompts");
// "prompts.ts" when src/core is the only touched folder: the drill then goes straight into it.
await page.locator("tbody tr", { hasText: /prompts\.ts/ }).first().waitFor();
ok(true, "progress drills into a folder and finds the file");
await shot("8-progress");
// Reading help: a name's uses, the agent on Alt (the fake one), and the ask bar on Alt twice.
{
  const root = (await (await page.request.get(`${url}/api/projects`)).json()).find((p) => p.id === pid).root;
  await page.goto(`${url}/p/${pid}/explore?open=${encodeURIComponent(`${root}/src/core/helper.ts`)}`);
  const word = async (w, n = 0) => {
    const at = () => page.evaluate(([w, n]) => {
      let k = 0;
      for (const row of document.querySelectorAll("[data-line]")) {
        const walk = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
        for (let t = walk.nextNode(); t; t = walk.nextNode()) {
          const i = t.data.search(new RegExp(`\\b${w}\\b`));
          if (i < 0 || k++ < n) continue;
          const r = document.createRange();
          r.setStart(t, i);
          r.setEnd(t, i + w.length);
          row.scrollIntoView({ block: "center" });
          const b = r.getBoundingClientRect();
          return [b.x + b.width / 2, b.y + b.height / 2];
        }
      }
      return null;
    }, [w, n]);
    await page.waitForFunction((w) => [...document.querySelectorAll("[data-line]")].some((e) => e.textContent.includes(w)), w);
    await page.waitForTimeout(600);
    await at();
    await page.waitForTimeout(150);
    return at();
  };
  let p = await word("MAX_TURNS");
  await page.evaluate(() => { document.querySelector('[data-line="1"]').kept = true; });
  await page.mouse.click(...p);
  await page.locator("[data-name-strip]").waitFor();
  ok(await page.evaluate(() => document.querySelector('[data-line="1"]').kept === true && document.querySelectorAll(".line.hl").length === 1), "a click marks its line without drawing the file again");
  const count = await page.locator("[data-name-count]").textContent();
  ok(/^1 of 2 here$/.test(count), `clicking a name counts its uses (${count})`);
  ok((await page.evaluate(() => (CSS.highlights.get("name-use")?.size ?? 0) + (CSS.highlights.get("name-now")?.size ?? 0))) === 2, "and lights them up");
  await page.getByRole("button", { name: "Where used" }).click();
  await page.locator("[data-name-uses] button.font-mono").first().waitFor();
  ok((await page.locator("[data-name-uses] button.font-mono").count()) >= 2, "Where used lists them by text without a language server");
  await page.keyboard.press("Escape");
  ok((await page.locator("[data-name-strip]").count()) === 0, "Escape clears the name");
  p = await word("MAX_TURNS");
  await page.mouse.move(p[0], p[1], { steps: 3 });
  await page.waitForTimeout(500);
  ok((await page.locator("[data-name-card]").count()) === 0, "without a server, resting on a name shows nothing");
  await page.keyboard.press("Alt");
  await page.locator("[data-name-help] input").waitFor();
  ok(/Fake help/.test(await page.locator("[data-name-help]").textContent()), "Alt asks the agent");
  ok((await page.locator("[data-line-note]").count()) === 1, "its note sits on the next line");
  await shot("reading-help");
  p = await word("AROUND");
  await page.mouse.click(p[0], p[1]);
  await page.locator("[data-name-strip]").waitFor();
  ok((await page.locator("[data-name-help]").count()) === 1 && (await page.locator("[data-line-note]").count()) === 1, "a click in the code leaves the answer and its note open");
  await page.locator('[data-name-strip] [aria-label="Clear the highlight"]').click();
  await page.locator("[data-name-help] input").fill("see `helper.ts:3` and line 90");
  await page.keyboard.press("Enter");
  await page.locator("[data-name-help] .prose-g .codeline").nth(1).click();
  await page.waitForFunction(() => { const b = document.querySelector('[data-line="90"]')?.getBoundingClientRect(); return b && b.top > 0 && b.bottom < innerHeight; });
  ok((await page.locator("[data-name-help]").count()) === 1, "a line named in the answer is a link that shows it");
  await page.locator("[data-name-help-notes] li").nth(1).waitFor().catch(() => {}); // its last words may still be coming in
  ok((await page.locator("[data-name-help-notes] li").count()) === 2, "a follow-up adds its notes to the earlier ones");
  await page.keyboard.press("Escape");
  ok((await page.locator("[data-name-card], [data-line-note]").count()) === 0, "Escape clears the card and the note");
  await page.mouse.move(5, 5);
  await page.keyboard.down("Alt");
  await page.keyboard.press("ArrowUp");
  await page.keyboard.up("Alt");
  await page.keyboard.press("Alt");
  await page.waitForTimeout(100);
  ok((await page.locator("[data-ask-bar]").count()) === 0, "Alt with another key is not a tap");
  await page.waitForTimeout(500);
  await page.keyboard.press("Alt");
  await page.keyboard.press("Alt");
  const bar = page.locator("[data-ask-bar]");
  await bar.locator("input").fill("where does it start?");
  await page.keyboard.press("Enter");
  await bar.locator("[data-ask-card]").nth(1).waitFor();
  ok((await bar.locator("[data-ask-card]").count()) === 2, "Alt twice opens the ask bar; the answer is cards");
  await bar.getByRole("button", { name: "card 2" }).first().click();
  ok(/accent/.test(await bar.locator('[data-ask-card="0:2"]').getAttribute("class")), "a card links to another card");
  await shot("ask-bar");
  await page.locator("[data-ask-dim]").click({ position: { x: 5, y: 400 } });
  ok((await bar.getAttribute("data-ask-bar")) === "corner" && (await bar.locator("[data-ask-card]").count()) === 2, "a click beside the bar keeps the answer, in the corner");
  await bar.getByRole("button", { name: "Back to the middle" }).click();
  await bar.locator('[data-ask-card="0:1"] button[title="Open in the code"]').click();
  await page.locator('[data-ask-bar="corner"]').waitFor();
  ok(true, "opening a card's code moves the bar to the corner");
  await page.keyboard.press("Escape");
  ok((await bar.count()) === 0, "Escape closes the bar");
  // The same answers inside the code, then back.
  await page.getByRole("button", { name: "Ask", exact: true }).click();
  await bar.locator('[data-answers-where] button', { hasText: "In code" }).click();
  const inCode = page.locator('[data-code-answer="ask:1"]');
  await inCode.waitFor();
  ok(/It leads to/.test(await inCode.textContent()), "In code puts a card under its lines");
  ok(!!(await inCode.locator("[data-ask-by]").textContent()), "and names the agent that wrote it");
  await inCode.getByRole("button", { name: "Next card" }).click();
  await page.locator('[data-code-answer="ask:2"]').waitFor();
  ok(true, "its arrows go to the next card's code");
  await page.evaluate(() => document.activeElement?.blur());
  await page.keyboard.press("Escape");
  await page.waitForTimeout(100);
  ok((await page.locator("[data-code-answer]").count()) === 0, "closing the bar takes the cards out of the code");
  // An Alt answer in the code and the ask bar: Escape closes one at a time, the answer first.
  const help = page.locator("[data-name-help]");
  const explain = async (w) => {
    const at = await word(w);
    await page.mouse.move(at[0] - 2, at[1]);
    await page.mouse.move(...at);
    await page.waitForTimeout(450); // not the second tap of the one before
    await page.keyboard.press("Alt");
    await help.locator("input").waitFor();
  };
  await page.goto(`${url}/p/${pid}/explore?open=${encodeURIComponent(`${root}/src/core/helper.ts`)}`);
  await page.getByRole("button", { name: "Ask", exact: true }).click();
  await page.locator("[data-ask-dim]").click({ position: { x: 5, y: 400 } });
  await explain("MAX_TURNS");
  await page.keyboard.press("Escape");
  await page.waitForTimeout(150);
  ok((await help.count()) === 0 && (await bar.count()) === 1, "Escape closes the answer in the code, not the ask bar with it");
  await page.keyboard.press("Escape");
  ok((await bar.count()) === 0, "a second Escape closes the bar");
  // A name under the pointer with no docs to show has no card: Escape goes to the bar.
  await page.getByRole("button", { name: "Ask", exact: true }).click();
  await page.locator("[data-ask-dim]").click({ position: { x: 5, y: 400 } });
  const rested = await word("MAX_CACHE");
  await page.mouse.move(rested[0] - 2, rested[1]);
  await page.mouse.move(...rested);
  await page.waitForTimeout(500);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(150);
  ok((await bar.count()) === 0, "Escape is not used up by a name that shows no card");
  await page.evaluate(() => localStorage.setItem("cognitune.answersInCode", "0"));
  // An answer stays while you look at another page, and goes on being written.
  await page.goto(`${url}/p/${pid}/explore?open=${encodeURIComponent(`${root}/src/core/helper.ts`)}`);
  const away = async (first) => {
    await page.locator(`a[href$="/library"]`).first().click();
    await page.locator(".code-view").first().waitFor({ state: "detached" });
    await first?.();
    await page.goBack();
    await word("MAX_TURNS");
  };
  let release;
  const wait = new Promise((r) => (release = r));
  await page.route("**/helper", async (r) => { await wait; await r.continue(); });
  const name = await word("MAX_TURNS");
  await page.mouse.move(name[0] - 2, name[1]);
  await page.mouse.move(...name);
  await page.waitForTimeout(450);
  await page.keyboard.press("Alt");
  await help.waitFor();
  await away(async () => { release(); await page.waitForTimeout(500); });
  await page.unroute("**/helper");
  ok(/Fake help/.test(await help.textContent()) && (await page.locator("[data-line-note]").count()) === 1, "an answer goes on while you are on another page, and is there when you come back");
  await page.keyboard.press("Escape");
  await away();
  ok((await help.count()) === 0, "after Escape it does not come back");
  // A server that stops in the middle of an answer.
  await page.route("**/helper", (r) => r.fulfill({ contentType: "application/x-ndjson", body: '{"by":"X"}\n{"text":"Half an ans"}\n' }));
  await explain("MAX_CACHE");
  ok(/Half an ans/.test(await help.textContent()) && /cut off/.test(await help.textContent()), "an answer that was cut off says so");
  await page.unroute("**/helper");
  await page.keyboard.press("Escape");
  // Selected code: Alt explains it, Alt twice asks about it, and it stays marked.
  const marked = () => page.evaluate(() => [...(CSS.highlights.get("asked-code") ?? [])].map((r) => r.toString()).join("|"));
  const select = async () => {
    await page.evaluate(() => getSelection().removeAllRanges()); // a press on selected text would drag it
    const a = await word("MAX_TURNS");
    const line = await page.evaluate(() => document.querySelector('[data-line="70"]').getBoundingClientRect().height);
    await page.mouse.move(...a);
    await page.mouse.down();
    await page.mouse.move(a[0] + 20, a[1] + 2 * line, { steps: 5 });
    await page.mouse.up();
    return page.evaluate(() => getSelection().toString());
  };
  await page.goto(`${url}/p/${pid}/explore?open=${encodeURIComponent(`${root}/src/core/helper.ts`)}`);
  const chosen = await select();
  await page.keyboard.press("Alt");
  await page.locator("[data-name-help] input").waitFor();
  ok(/^Selected code, lines \d+-\d+$/.test(await page.locator("[data-name-help-piece]").textContent()), "Alt on selected code explains that code");
  await page.mouse.click(700, 20);
  ok((await marked()).replace(/\W/g, "") === chosen.replace(/\W/g, ""), "and it stays marked, exactly, after a click elsewhere");
  await shot("explain-selection");
  await page.keyboard.press("Escape");
  ok(!(await marked()), "until Escape");
  await select();
  await page.waitForTimeout(500);
  await page.keyboard.press("Alt");
  await page.keyboard.press("Alt");
  await page.locator("[data-ask-piece]").waitFor();
  await bar.locator("input").fill("why these numbers?");
  await page.keyboard.press("Enter");
  await bar.getByText(/why these numbers\? \(lines \d+-\d+\)/).waitFor();
  await page.locator("[data-ask-dim]").click({ position: { x: 5, y: 400 } });
  ok((await marked()).replace(/\W/g, "") === chosen.replace(/\W/g, ""), "Alt twice asks about the selected code, and marks it");
  const spot = () => bar.boundingBox();
  const g = await page.locator("[data-ask-grip]").boundingBox(), was = await spot();
  await page.mouse.move(g.x + 40, g.y + 8);
  await page.mouse.down();
  await page.mouse.move(g.x - 260, g.y - 142, { steps: 5 });
  await page.mouse.up();
  const now = await spot();
  ok(Math.abs(was.x - 300 - now.x) < 3 && now.y < was.y, "the bar can be dragged");
  await shot("ask-selection");
  await page.keyboard.press("Escape");
  ok(!(await marked()) && (await bar.count()) === 0, "Escape closes it and the mark goes");
}

await page.goto(`${url}/p/${pid}/changes`);
await page.getByText(/files$/).first().waitFor();
ok(true, "changes page loads");
if (process.env.SMOKE_DIFF_DIR) {
  await page.getByText(process.env.SMOKE_DIFF_DIR, { exact: true }).waitFor();
  ok(true, "changed files show as a tree with folded folders");
}
// refs() only reads the most recent 30 commits, so filter on HEAD's own sha: it is always
// rank 1 in that window, unlike a fixed historical commit which ages out as history grows.
const refs = await (await page.request.get(`${url}/api/projects/${pid}/refs`)).json();
const headSha = refs.commits[0].sha;
await page.getByRole("button", { name: /^Working tree/ }).click();
await page.getByPlaceholder("Type to filter").fill(headSha);
// The ref list loads in the background (a git log read); give it real time on a loaded CI runner.
for (let i = 0; i < 300 && (await page.locator("[data-i]").count()) !== 1; i++) await page.waitForTimeout(100);
ok((await page.locator("[data-i]").count()) === 1, "typing filters the ref list");
await page.keyboard.press("Enter");
await page.getByRole("button", { name: new RegExp(headSha) }).waitFor();
ok(true, "Enter picks the filtered ref");
await page.getByRole("button", { name: new RegExp(headSha) }).click();
await page.getByPlaceholder("Type to filter").waitFor();
await shot("12-combobox");
await page.keyboard.press("Escape");
await shot("9-changes");
// "ticked only": the file list hides the files you have not ticked, and shows them again.
{
  const repoPath = (await (await page.request.get(`${url}/api/projects/${pid}/repos`)).json())[0].path;
  let found;
  for (let i = 0; i + 1 < Math.min(refs.commits.length, 10) && !found; i++) {
    const pair = { base: refs.commits[i + 1].sha, head: refs.commits[i].sha };
    const r = await page.request.get(`${url}/api/projects/${pid}/diff?repo=${encodeURIComponent(repoPath)}&base=${pair.base}&head=${pair.head}`);
    const files = r.ok() ? await r.json() : [];
    if (files.length >= 3) found = { pair, paths: files.map((f) => f.path) };
  }
  if (found) {
    const { pair, paths } = found;
    await page.goto(`${url}/p/${pid}/changes?${new URLSearchParams({ repo: repoPath, base: pair.base, head: pair.head, pick: paths[0] })}`);
    const toggle = page.locator("[data-only-ticked]");
    await toggle.waitFor();
    const names = () => page.locator("[data-tree-file]").count();
    const all = await names();
    await toggle.click();
    await page.waitForFunction(() => document.querySelectorAll("[data-tree-file]").length === 1);
    ok(all >= 3 && (await toggle.getAttribute("aria-pressed")) === "true", `"ticked only" hides the unticked files (${all} -> 1)`);
    await toggle.click();
    await page.waitForFunction((n) => document.querySelectorAll("[data-tree-file]").length === n, all);
    ok(true, "and shows them all again");
    await page.evaluate((k) => sessionStorage.removeItem(k), `cognitune.changes.${pid}`);
  } else console.log("skip: ticked only (no recent commit with 3 files)");
}
// Explore's tree has "ticked only" too: two ticked files and the folders above them.
{
  const two = ["src/core/jobs.ts", "src/core/graph.ts"];
  await page.goto(`${url}/p/${pid}/explore?${two.map((f) => `pick=${encodeURIComponent(`${projects[0].root}/${f}`)}`).join("&")}`);
  const toggle = page.locator("[data-only-ticked]");
  await toggle.waitFor();
  await toggle.click();
  await page.waitForFunction(() => document.querySelectorAll("[data-tree-file]").length === 2);
  const shown = await page.locator("[data-tree-file]").evaluateAll((els) => els.map((e) => e.getAttribute("data-tree-file")).sort());
  ok(shown.length === 2 && shown[0].endsWith("src/core/graph.ts") && shown[1].endsWith("src/core/jobs.ts"), `explore's "ticked only" shows just the ticked files (${shown.length})`);
  await toggle.click();
  await page.waitForFunction(() => document.querySelectorAll("[data-tree-file]").length > 2);
  ok(true, "and the whole tree comes back");
  await page.getByRole("button", { name: "clear" }).click();
}
// Guide: notes inside the diff. Take a recent commit small enough to guide, so this also runs on a clean tree.
{
  const repoPath = (await (await page.request.get(`${url}/api/projects/${pid}/repos`)).json())[0].path;
  let pair;
  for (let i = 0; i + 1 < Math.min(refs.commits.length, 10) && !pair; i++) {
    const [head, base] = [refs.commits[i].sha, refs.commits[i + 1].sha];
    const r = await page.request.get(`${url}/api/projects/${pid}/diff?repo=${encodeURIComponent(repoPath)}&base=${base}&head=${head}`);
    const files = r.ok() ? await r.json() : [];
    const lines = files.reduce((n, f) => n + f.additions + f.deletions, 0);
    if (files.length && files[0].additions + files[0].deletions >= 3 && lines <= 1500) pair = { base, head };
  }
  ok(!!pair, "a recent commit is small enough for a guide");
  if (pair) {
    // A guide left by an earlier run on the same home would show at once and then be replaced mid-test.
    for (const g of await (await page.request.get(`${url}/api/projects/${pid}/guides`)).json()) await page.request.delete(`${url}/api/projects/${pid}/guides/${g.id}`);
    await page.evaluate(([k, v]) => sessionStorage.setItem(k, v), [`cognitune.changes.${pid}`, JSON.stringify({ repo: repoPath, refs: { [repoPath]: pair }, mode: "unified" })]);
    await page.goto(`${url}/p/${pid}/changes?do=guide`);
    await page.locator("[data-guide-steer]").fill("Focus on the error paths");
    await page.getByRole("button", { name: "Thorough", exact: true }).click();
    await page.getByRole("button", { name: /^Make guide for/ }).click();
    const notes = page.locator("[data-guide-note]");
    await notes.first().waitFor({ timeout: 30000 });
    ok(await page.locator("[data-guide-summary]").getByText("Focus on the error paths").isVisible(), "the guide shows the steer it was made with");
    // The hint is for someone without the guide skill: with it installed (for you, in this machine's home), it stays hidden.
    const skillInstalled = (await (await page.request.get(`${url}/api/skills?project=${pid}`)).json()).skills.some((s) => s.name === "cognitune-guide" && s.installed);
    if (!skillInstalled) {
      ok(await page.locator("[data-skill-hint]").isVisible(), "under the first guide: a hint that the coding agent can write guides");
      await page.locator("[data-skill-hint]").getByRole("button", { name: "Do not show again" }).click();
      ok(!(await page.locator("[data-skill-hint]").count()), "the hint goes away when closed");
    } else ok(!(await page.locator("[data-skill-hint]").count()), "the guide skill is installed: no hint under the guide");
    ok((await page.locator("[data-guide-steer]").inputValue()) === "Focus on the error paths", "the steer box keeps the saved steer for Make again");
    ok((await notes.count()) === 3, "the guide's notes sit under lines of the diff");
    // A selection over two diff rows offers to ask about those lines (new side).
    const want = await page.locator("[data-new]:not([data-old])").first().evaluate((first) => {
      const rows = [...document.querySelectorAll("[data-new]:not([data-old])")].filter((e) => !e.closest(".guide-note"));
      // Two added lines next to each other: the first two in the diff can sit in different hunks or files, and the
      // commit this picks changes with every commit to this repo.
      const i = rows.findIndex((r, k) => k + 1 < rows.length && Number(rows[k + 1].dataset.new) === Number(r.dataset.new) + 1);
      const a = rows[Math.max(0, i)], b = i >= 0 ? rows[i + 1] : a;
      const r = document.createRange();
      r.setStart(a, 0);
      r.setEnd(b, b.childNodes.length);
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(r);
      first.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
      const x = Number(a.dataset.new), y = Number(b.dataset.new);
      return x === y ? `Ask about line ${x}` : `Ask about lines ${Math.min(x, y)}-${Math.max(x, y)}`;
    });
    await page.locator("[data-ask-lines]").click();
    ok((await page.locator("[data-ask-box]").getByText(want, { exact: true }).count()) === 1, "a selection in the diff offers to ask about its lines");
    await page.keyboard.press("Escape");
    // A triple click selects one row; its end at the start of the next row does not take that row.
    // An added row with code on it: a triple click on an empty row selects nothing.
    const row = page.locator("[data-new]:not([data-old])").filter({ has: page.locator(":scope > span:last-child", { hasText: /\S/ }) }).first();
    const rowNo = await row.getAttribute("data-new");
    await row.locator("span").last().click({ clickCount: 3 });
    await page.locator("[data-ask-lines]").click();
    ok((await page.locator("[data-ask-box]").getByText(`Ask about line ${rowNo}`, { exact: true }).count()) === 1, "a triple click in the diff asks about that one line");
    await page.keyboard.press("Escape");
    const folded = () => notes.evaluateAll((els) => els.map((e) => `${e.dataset.weight}:${e.dataset.folded}`).join(" "));
    ok((await folded()) === "core:0 attention:0 minor:1", "notes start by weight: core and attention open, minor folded");
    ok(await page.getByText("Fake note 1 on line").isVisible() && !(await page.getByText("Fake note 3 on line").count()), "an open note shows its text, a folded one only its title");
    ok((await page.locator("[data-guide-note] [data-flag]").allTextContents()).join(" ") === "behavior error todo", "notes show their flags");
    ok((await page.locator("[data-note-count]").first().textContent()) === "3", "the tree shows the file's note count");
    // The Guide tab: the legend filters by weight, the files come in review order, the map lists the route.
    await page.locator('[data-guide-legend] [data-weight="attention"]').click();
    ok((await notes.count()) === 1 && (await notes.first().getAttribute("data-weight")) === "attention", "the legend shows only the weight clicked");
    await page.locator('[data-guide-legend] [data-weight="attention"]').click();
    ok((await notes.count()) === 3, "a second click on the legend shows every note again");
    ok((await page.locator("[data-guide-files] li").count()) >= 1 && (await page.locator("[data-guide-files] li").first().getByText("start here").count()) === 1, "the files are listed in review order with why");
    ok((await page.locator("[data-map-note]").count()) === 3, "the map lists the notes in reading order");
    await page.locator('[data-guide-legend] [data-weight="core"]').click();
    await page.locator('[data-map-note="n2"]').click();
    await page.locator("[data-guide-note].note-flash").waitFor();
    ok((await page.locator("[data-guide-note].note-flash").getAttribute("data-guide-note")) === "n2" && (await notes.count()) === 3, "a map entry goes to its note, clearing a filter that hid it");
    await shot("13-guide-notes");
    await notes.first().getByRole("button").first().click();
    ok((await folded()) === "core:1 attention:0 minor:1", "a click on a note's header folds it");
    await page.reload();
    await notes.first().waitFor();
    ok((await folded()) === "core:1 attention:0 minor:1", "the folds are remembered after a reload");
    await page.getByTitle("Unfold all notes", { exact: true }).click();
    ok((await folded()) === "core:0 attention:0 minor:0", "Unfold all opens every note");
    // A link in a note goes to the note it names.
    await notes.first().getByRole("button", { name: /Read this next/ }).click();
    await page.locator("[data-guide-note].note-flash").waitFor();
    ok((await page.locator("[data-guide-note].note-flash").getAttribute("data-guide-note")) === "n2", "a link in a note marks the note it leads to");
    await page.getByTitle("Fold all notes", { exact: true }).click();
    ok((await folded()) === "core:1 attention:1 minor:1" && !(await page.getByText(/Fake note \d on line/).count()), "Fold all leaves only the headers");
    await shot("14-guide-folded");
    await page.getByRole("button", { name: "Off", exact: true }).click();
    ok((await notes.count()) === 0, "the Notes switch hides the notes");
    await page.getByTitle("Show the guide's notes under their lines").click();
    // A lens made from the guide links back to it, and the guide then opens that lens.
    // The reload above dropped ?do=guide, so the panel is back on its first tab.
    await page.getByTitle("Short notes inside the code, with links between related places").click();
    await page.getByRole("button", { name: "Make a lens", exact: true }).click();
    await page.waitForURL(/\/lens\//, { timeout: 30000 });
    const back = page.locator("[data-made-from-guide] a");
    await back.waitFor();
    ok(true, "a lens made from a guide says which guide it came from");
    await page.evaluate((k) => sessionStorage.removeItem(k), `cognitune.changes.${pid}`);
    await back.click();
    await page.getByRole("button", { name: "Open lens", exact: true }).waitFor({ timeout: 15000 });
    ok((await notes.count()) === 3, "the link back opens the guide in its own diff and ticks, with Open lens");
    await page.evaluate((k) => sessionStorage.removeItem(k), `cognitune.changes.${pid}`);
    // The Library: the guide on the Guides tab with its lens inside; deleting it deletes the lens too.
    await page.goto(`${url}/p/${pid}/library?tab=guides`);
    const tile = page.locator("[data-guide-tile]");
    await tile.first().waitFor();
    const lensTitle = await tile.first().locator("[data-guide-tile-lens]").textContent();
    ok((await tile.count()) === 1 && !!lensTitle, "the Library's Guides tab shows the guide with its lens inside");
    await page.goto(`${url}/p/${pid}/library?tab=lenses`);
    await page.waitForLoadState("networkidle");
    ok((await page.getByText(lensTitle, { exact: true }).count()) === 0, "a lens made from a guide is not listed on its own");
    // The tile opens the guide in its own diff even after the ticks there changed (here: all unticked).
    await page.goto(`${url}/p/${pid}/library?tab=guides`);
    await page.evaluate(([k, v]) => sessionStorage.setItem(k, v), [`cognitune.changes.${pid}`, JSON.stringify({ repo: repoPath, refs: { [repoPath]: pair }, mode: "unified", view: { key: `${repoPath}|${pair.base}|${pair.head}`, active: null, picked: [], paths: [], extra: [] } })]);
    await tile.first().locator("a").first().click();
    await page.waitForURL(/\/changes/);
    await notes.first().waitFor({ timeout: 15000 });
    ok((await notes.count()) === 3, "a Library guide tile ticks the guide's files and shows that guide");
    await page.evaluate((k) => sessionStorage.removeItem(k), `cognitune.changes.${pid}`);
    await page.goto(`${url}/p/${pid}/library?tab=guides`);
    await tile.first().getByTitle("Delete this guide and its lens").click();
    await tile.first().getByRole("button", { name: "Delete", exact: true }).click();
    await tile.first().waitFor({ state: "detached" });
    const lensesLeft = await (await page.request.get(`${url}/api/projects/${pid}/lenses`)).json();
    ok(!lensesLeft.some((l) => l.title === lensTitle), "deleting a guide in the Library deletes its lens");
  }
}
// Guide in Explore: notes between the lines of the open file.
{
  for (const g of await (await page.request.get(`${url}/api/projects/${pid}/guides`)).json()) await page.request.delete(`${url}/api/projects/${pid}/guides/${g.id}`);
  await page.goto(`${url}/p/${pid}/explore?open=${encodeURIComponent(projects[0].root + "/src/core/guide.ts")}`);
  await page.locator(".code-view [data-line]").first().waitFor();
  await page.goto(`${url}/p/${pid}/explore?do=guide`);
  await page.getByRole("button", { name: /^Make guide for/ }).click();
  const notes = page.locator("[data-guide-note]");
  await notes.first().waitFor({ timeout: 30000 });
  ok((await notes.count()) === 3, "explore: the guide's notes sit in the file");
  // The brief's cited line is a link: it goes to the note on that line.
  await page.locator("[data-guide-summary] .guide-brief button.codeline").first().click();
  await page.locator("[data-guide-note].note-flash").waitFor();
  ok((await page.locator("[data-guide-note].note-flash").getAttribute("data-guide-note")) === "n2", "explore: a line cited in the brief links to its note");
  // The reading order steps through the notes with its arrows.
  await page.getByRole("button", { name: "Next note" }).click();
  ok((await page.locator("[data-map-at]").textContent()) === "3 of 3", "explore: → in the reading order goes to the next note");
  await page.getByRole("button", { name: "Previous note" }).click();
  ok((await page.locator("[data-map-at]").textContent()) === "2 of 3", "explore: ← goes back a note");
  await page.waitForTimeout(1500);
  ok((await page.locator("[data-guide-note][data-focused]").count()) === 1 && (await page.locator("[data-guide-note][data-focused]").getAttribute("data-guide-note")) === "n2", "explore: the note you are on keeps its glow");
  await page.screenshot({ path: shots ? `${shots}/26-note-focus.png` : "/dev/null" }).catch(() => {});

  // » folds the view tools away, « brings them back.
  await page.locator('[data-more-tools="open"]').click();
  ok(!(await page.getByTitle("Fold all notes", { exact: true }).count()) && (await page.locator('[data-more-tools="closed"]').count()) === 1, "explore: » folds the view tools away");
  await page.locator('[data-more-tools="closed"]').click();
  ok((await page.getByTitle("Fold all notes", { exact: true }).count()) === 1, "explore: « shows them again");
  // Related on the open file lists the guide.
  await page.getByRole("button", { name: /^Related/ }).click();
  ok((await page.getByText("notes here").count()) >= 1, "explore: Related lists the guide on this file");
  await page.keyboard.press("Escape");
  await page.mouse.click(700, 500);
  // A narrow window: the tree folds away so the code keeps room, and a note's title is not squeezed.
  await page.setViewportSize({ width: 800, height: 900 });
  await page.waitForTimeout(300);
  const titleWidth = await notes.first().locator("button span.font-medium").evaluate((e) => e.getBoundingClientRect().width);
  ok(titleWidth >= 120 && (await page.getByPlaceholder("Filter files").isHidden()) && (await page.locator("[data-guide-legend]").isVisible()), "explore: at 800px the tree folds, the guide pane stays, notes keep their width");
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.waitForTimeout(300);
  // The pieces keep the file's own numbers: lines 1, 2, 3 each end a piece, line 4 starts the last one.
  const firsts = await page.locator(".code-view").evaluateAll((els) => els.map((e) => e.style.getPropertyValue("--line-start") || "0"));
  ok(firsts.slice(0, 4).join(",") === "0,1,2,3", "explore: the code around the notes keeps its line numbers");
  // The tree starts with folders closed: filter it so the file's row shows.
  await page.getByPlaceholder("Filter files").fill("core/guide.ts");
  await page.locator("[data-note-count]").first().waitFor();
  ok((await page.locator("[data-note-count]").first().textContent()) === "3", "explore: the tree shows the file's note count");
  await page.getByPlaceholder("Filter files").fill("");
  await notes.first().getByRole("button", { name: /Read this next/ }).click();
  await page.locator("[data-guide-note].note-flash").waitFor();
  ok((await page.locator("[data-guide-note].note-flash").getAttribute("data-guide-note")) === "n2", "explore: a link in a note marks the note it leads to");
  // Ask on selected lines: file lines 5-6 sit in the last piece (it starts at line 4).
  // A triple click on line 8 asks about line 8 only.
  await page.locator('.code-view[data-first-line="4"] [data-line="5"]').click({ clickCount: 3 });
  await page.locator("[data-ask-lines]").click();
  ok((await page.locator("[data-ask-box]").getByText("Ask about line 8", { exact: true }).count()) === 1, "explore: a triple click asks about that one line");
  await page.locator("[data-ask-box] textarea").fill("a draft");
  await page.keyboard.press("Escape");
  // Escape drops the draft: the next box starts empty.
  await page.locator('.code-view[data-first-line="4"] [data-line="5"]').click({ clickCount: 3 });
  await page.locator("[data-ask-lines]").click();
  ok((await page.locator("[data-ask-box] textarea").inputValue()) === "", "explore: closing the ask box drops its draft");
  await page.keyboard.press("Escape");
  await page.locator('.code-view[data-first-line="4"]').evaluate((view) => {
    const l = (n) => view.querySelector(`[data-line="${n}"]`);
    const r = document.createRange();
    r.setStart(l(2), 0);
    r.setEnd(l(3), l(3).childNodes.length);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(r);
    view.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
  });
  await page.locator("[data-ask-lines]").click();
  ok((await page.locator("[data-ask-box]").getByText("Ask about lines 5-6").count()) === 1, "explore: a selection offers to ask about its lines");
  await page.locator("[data-ask-box] textarea").fill("Why is this here?");
  await page.locator("[data-ask-box]").getByRole("button", { name: "Ask", exact: true }).click();
  const asked = page.locator("[data-guide-note]", { has: page.locator("[data-asked]") }).filter({ hasText: "You asked about lines 5-6" });
  await asked.first().waitFor({ timeout: 30000 });
  ok((await asked.first().getByText("Fake answer to: Why is this here?").count()) === 1 && (await page.locator(".code-view .line.asked-bar").count()) === 2, "explore: the answer is a note marked you asked, with a bar on the asked lines");
  // Ask on a note: the answer joins its thread.
  const n1 = page.locator('[data-guide-note="n1"]');
  await n1.locator("[data-ask-note]").click();
  await n1.locator("[data-ask-note-box]").fill("What does this do?");
  await n1.getByRole("button", { name: "Ask", exact: true }).click();
  await n1.locator("[data-thread-reply]").first().waitFor({ timeout: 30000 });
  ok((await n1.locator("[data-thread-reply]").getByText("Fake answer to: What does this do?").count()) === 1, "explore: a question on a note shows in its thread");
  // A cited line in the answer is a link: guide.ts:2 goes to the note on line 2.
  await n1.locator("[data-thread-reply] .codeline").first().click();
  await page.locator('[data-guide-note="n2"].note-flash').waitFor({ timeout: 5000 });
  ok(true, "explore: a cited line in an answer goes to the note on that line");
  // A second question, then fold the thread: only the first answer stays, and the ask box hides.
  await n1.locator("[data-ask-note]").click();
  await n1.locator("[data-ask-note-box]").fill("And then?");
  // Hold the job's answer a moment, so the toast can be seen (and shot) while it runs.
  await page.route(/\/api\/jobs\//, async (r) => { await new Promise((ok) => setTimeout(ok, 1500)); await r.continue(); });
  await n1.getByRole("button", { name: "Ask", exact: true }).click();
  await page.locator("[data-revise-toast]").waitFor({ timeout: 5000 });
  await shot("15b-guide-asking");
  await page.unroute(/\/api\/jobs\//);
  await n1.locator("[data-thread-reply]").nth(1).waitFor({ timeout: 30000 });
  await n1.locator("[data-thread-toggle]").click();
  ok((await n1.locator("[data-thread-reply]").count()) === 1 && (await n1.locator("[data-ask-note]").count()) === 0
    && /1 more answer/.test(await n1.locator("[data-thread-toggle]").innerText()), "explore: a folded thread keeps only the first answer");
  await n1.locator("[data-thread-toggle]").click();
  ok((await n1.locator("[data-thread-reply]").count()) === 2 && (await n1.locator("[data-ask-note]").count()) === 1, "explore: opening the thread shows every answer and the ask box");
  await shot("15-guide-asked");
  await page.getByRole("button", { name: "Off", exact: true }).click();
  ok((await notes.count()) === 0 && (await page.locator(".code-view").count()) === 1, "explore: Notes off shows the plain file");
  // Activity: a guide question's row opens the guide where it shows.
  await page.goto(`${url}/p/${pid}/today`);
  await page.getByTitle("Activity: running and recent model jobs").click();
  await page.getByRole("button", { name: /Question · What does this do\?/ }).first().click();
  // Explore reads ?pick=&do=guide and then drops them from the address, so wait for the guide itself, not the URL.
  await page.waitForURL(/\/explore/, { timeout: 10000 });
  await page.locator("[data-guide-summary]").waitFor({ timeout: 10000 });
  // The summary can show before the notes under the code render: wait for a note, do not count at once.
  ok(await page.locator("[data-guide-note]").first().waitFor({ timeout: 10000 }).then(() => true, () => false), "activity: a guide question opens its guide");
  // Refine: three ticked files, a steer, the agent's pick of two, then "Use these 2 files" ticks only those.
  await page.goto(`${url}/p/${pid}/explore?${["src/core/jobs.ts", "src/core/graph.ts", "src/core/names.ts"].map((f) => `pick=${encodeURIComponent(`${projects[0].root}/${f}`)}`).join("&")}&do=guide`);
  // Explore drops ?pick= from the address once it has read it, and the panel starts over then: a steer typed
  // before that is cleared and Refine stays disabled. Type it after.
  await page.waitForURL((u) => !u.search.includes("pick="), { timeout: 10000 });
  await page.locator("[data-guide-steer]").fill("How jobs run");
  await page.locator("[data-guide-refine]:not([disabled])").click();
  await page.locator("[data-guide-refined]").waitFor({ timeout: 20000 });
  ok((await page.locator("[data-guide-refined] input[type=checkbox]").count()) === 2, "refine: the agent's pick is listed with checkboxes");
  await shot("15c-guide-refine");
  await page.locator("[data-guide-refine-use]").click();
  await page.getByRole("button", { name: "Make guide for these 2 files" }).waitFor({ timeout: 5000 });
  ok((await page.locator("[data-guide-steer]").inputValue()) === "How jobs run", "refine: using the pick ticks only those files and keeps the steer");
}
// Fold the file tree, peek it by hovering the rail, pin it back
await page.goto(`${url}/p/${pid}/explore`);
await page.getByPlaceholder("Filter files").waitFor();
await page.locator("[title^='Fold this pane']").first().click({ force: true });
ok(!(await page.getByPlaceholder("Filter files").isVisible()), "tree folds away");
await page.locator("[title^='Hover to peek, click to pin open']").first().hover();
await page.getByPlaceholder("Filter files").waitFor({ state: "visible" });
ok(true, "hovering the rail peeks the tree");
await page.locator("[title^='Hover to peek, click to pin open']").first().click();
await page.mouse.move(800, 400);
await page.waitForTimeout(400);
ok(await page.getByPlaceholder("Filter files").isVisible(), "click pins it open again");

await page.keyboard.press("[");
ok(!(await page.getByPlaceholder("Filter files").isVisible()), "[ folds the tree");
await page.keyboard.press("[");
ok(await page.getByPlaceholder("Filter files").isVisible(), "[ again brings it back");

// Add context from the picker; chips fold after 5
await page.getByRole("button", { name: "Lens" }).first().click();
await page.getByTitle(/Add files from the project/).click();
await page.getByRole("heading", { name: "Add context" }).waitFor();
const dialog = page.locator(".card", { has: page.getByRole("heading", { name: "Add context" }) });
await dialog.getByPlaceholder("Filter files").fill("src/core");
await dialog.locator("input[type=checkbox]").first().check();
await dialog.getByRole("button", { name: /^Use \d+ files$/ }).click();
await page.getByRole("button", { name: /^\+\d+ more$/ }).waitFor();
ok(true, "picker adds files; chips fold after 5");
await page.getByRole("button", { name: /^\+\d+ more$/ }).click();
ok(await page.getByRole("button", { name: "show less" }).isVisible(), "chips expand");
await shot("11-context");


// ---- learning features -------------------------------------------------
const P = `${url}/p/${pid}`;
const openExplore = async (act) => {
  await page.goto(`${P}/explore${act ? `?do=${act}` : ""}`);
  await page.getByPlaceholder("Filter files").first().waitFor();
};
// NameBox is a CodeMirror editor, not a textarea: its placeholder is a .cm-placeholder element, not an attribute,
// so getByPlaceholder cannot see it. Find the editor that shows the text and type into its content.
const nameBox = (re) => page.locator(".cm-editor", { has: page.locator(".cm-placeholder", { hasText: re }) }).locator(".cm-content");
const pickFile = async (name) => {
  await page.getByPlaceholder("Filter files").first().fill(name);
  await page.getByText(name, { exact: true }).first().click();
  await page.locator(".code-view .line").first().waitFor();
};

// Today
await page.goto(`${P}/today`);
await page.getByRole("heading", { name: "Today" }).waitFor();
ok(await page.getByText("Review cards").first().isVisible(), "today shows the review card box");
await shot("13-today");

// Review: the quiz misses above became cards
await page.goto(`${P}/review`);
await page.getByRole("button", { name: /Reveal/ }).waitFor();
ok(true, "review shows a due card from a quiz miss");
await page.keyboard.press("Space");
await page.getByRole("button", { name: /^Good/ }).waitFor();
await shot("14-review");
await page.getByRole("button", { name: /^Good/ }).click();
await page.waitForTimeout(300);
ok(true, "rating a card moves on");

// Lens with my take first, then the trace lens
await openExplore();
await pickFile("backoff.ts").catch(async () => pickFile("prompts.ts"));
await page.getByText("My take first").click();
await page.getByPlaceholder(/In 2-3 lines/).fill("It builds prompts for each task.");
await page.getByRole("button", { name: "Make the lens" }).click();
await page.waitForURL(/\/lens\//, { timeout: 30000 });
await page.getByText(/where it differs/).waitFor();
ok(await page.getByText(/you missed the error path/).isVisible(), "sketch-first lens shows the differences");
await openExplore();
await page.getByRole("button", { name: /Trace a run/ }).click();
await page.getByPlaceholder(/e\.g\. add\(3\)/).fill("n = 3");
await page.getByRole("button", { name: "Make the lens" }).click();
await page.waitForURL(/\/lens\//, { timeout: 30000 });
await page.getByText("Step 1: line 1 runs.").waitFor();
await page.getByRole("button", { name: "Next step" }).click();
await page.getByText("Step 2: line 2 runs.").waitFor();
ok(true, "trace lens steps forward");
await shot("15-trace");

// Teach back
await openExplore("teach");
await nameBox(/What does this code do, how/).fill("It builds the system and user prompts for each model task and parses the JSON reply from the last fence.");
await page.getByRole("button", { name: "Grade my explanation" }).click();
await page.waitForURL(/\/teach\//, { timeout: 30000 });
await page.getByText("Fake teach-back grade.").waitFor();
ok(true, "teach-back is graded");
await shot("16-teach");

// Tutor
await openExplore("tutor");
await page.getByPlaceholder(/Why does this return early/).fill("Why is the last fence used?");
await page.getByRole("button", { name: "Ask the tutor" }).click();
await page.waitForURL(/\/tutor\//, { timeout: 30000 });
await page.getByText("What do you see on line 2?").first().waitFor();
await page.getByRole("button", { name: "Just tell me" }).click();
await page.getByText(/Here is the answer/).waitFor({ timeout: 30000 });
ok(true, "tutor hints first, tells on request");
await shot("17-tutor");

// Walk
await openExplore("walk");
await page.getByRole("button", { name: "Walk me through it" }).click();
await page.waitForURL(/\/walk\//, { timeout: 30000 });
await page.getByPlaceholder(/Your answer, from the block/).fill("it imports the shared types it needs");
await page.getByRole("button", { name: "Check" }).click();
await page.getByText(/Fake check/).waitFor({ timeout: 30000 });
ok(true, "walk block is checked");
await shot("18-walk");

// Bug hunt
await openExplore("hunt");
await page.getByRole("button", { name: "Start the hunt" }).click();
await page.waitForURL(/\/hunt\//, { timeout: 30000 });
await page.locator(".code-view .line").first().click();
await nameBox(/What is wrong/).fill("the first line changed");
await page.getByRole("button", { name: "Check my hunt" }).click();
await page.getByRole("heading", { name: "Found" }).waitFor({ timeout: 30000 });
ok(true, "bug hunt finds the planted bug");
await shot("19-hunt");

// Notes: click a line, add a note
await openExplore("notes");
await page.locator(".code-view .line").nth(4).click();
await page.getByPlaceholder(/Click a line in the code/).fill("my note");
await page.getByRole("button", { name: "Add note" }).click();
await page.getByText("line 5").first().waitFor();
ok(true, "a note pins to the clicked line");

// Weak spots quiz
await openExplore("quiz");
await page.getByRole("button", { name: "Quiz my weak spots" }).click();
await page.waitForURL(/\/quiz\//, { timeout: 30000 });
await page.getByText("weak spots").first().waitFor();
ok(true, "weak-spot quiz opens");

// Map, paths, glossary, heatmap, palette
await page.goto(`${P}/map`);
await page.getByText("Most depended on").waitFor({ timeout: 30000 });
const nodes = page.locator("svg g.cursor-pointer");
await nodes.first().waitFor({ timeout: 30000 });
ok((await nodes.count()) > 2, "map draws the import graph");
// Folders show their file count; clicking one makes it the scope.
await page.locator("svg g.cursor-pointer:has(text[dy])").first().click();
await page.waitForURL(/[?&]in=/);
// The old map is swapped for a placeholder while the new one is laid out; wait for the new one.
await page.waitForFunction(() => !document.body.innerText.includes("Drawing the map") && document.querySelectorAll("svg g.cursor-pointer").length > 0, null, { timeout: 30000 });
ok((await nodes.count()) > 0, "clicking a folder drills into it");
await shot("20-map");
await page.goto(`${P}/paths`);
await page.getByRole("button", { name: "Make a path" }).click();
await page.waitForURL(/\/paths\/[a-z0-9]+$/, { timeout: 30000 });
await page.getByText("Stop 1", { exact: false }).first().waitFor();
ok(true, "a learning path is made");
await shot("21-path");
await page.goto(`${P}/library?tab=glossary`);
await page.getByText("Entry point").first().waitFor();
ok(true, "glossary lists lens concepts");
await page.goto(`${P}/progress`);
await page.getByRole("button", { name: "Heatmap" }).click();
await page.locator("button[title*='understood'], button[title*='seen']").first().waitFor();
ok(true, "progress heatmap shows the repo");
await shot("22-heatmap");
await page.keyboard.press("Control+k");
await page.getByPlaceholder(/Type a page/).fill("map");
await page.keyboard.press("Enter");
await page.waitForURL(/\/map$/);
ok(true, "command palette jumps to a page");

await page.goto(`${url}/settings`);
await page.getByRole("button", { name: "Clean up now" }).click();
await page.getByText(/Removed \d+ item/).waitFor();
ok(true, "storage cleanup runs from settings");
await shot("23-storage");

// Help: one section at a time, ← → between sections, search lists matches.
{
  await page.goto(`${url}/help?s=guide`);
  await page.locator('[data-help-section="guide"]').waitFor();
  await page.locator("[data-help-next]").click();
  ok((await page.locator("[data-help-section]").getAttribute("data-help-section")) === "lens", "help: Next goes to the next section");
  await page.goto(`${url}/help?s=start`);
  await page.locator('[data-help-section="start"]').waitFor();
  await page.locator("[data-help-next]").click();
  ok((await page.locator("[data-help-section]").getAttribute("data-help-section")) === "reading", "help: Alt and Alt twice come first");
  await shot("23-help-alt");
  await page.locator("[data-help-search]").fill("back and forward");
  await page.getByRole("button", { name: /Find your way around/ }).first().click();
  ok((await page.locator("[data-help-section]").getAttribute("data-help-section")) === "navigate", "help: search finds a section and opens it");
  await shot("25-help");
}
// Library "Code changed": a lens on a scratch project, its file edited, the filter shows it and Remove takes it away.
{
  const dir = mkdtempSync(join(tmpdir(), "cognitune-smoke-changed-"));
  const file = join(dir, "calc.ts");
  writeFileSync(file, "export const add = (a: number, b: number) => a + b;\n");
  const api = async (path, body) => (await page.request.post(`${url}/api${path}`, { data: body })).json();
  const sp = await api("/projects", { root: dir });
  const [kind] = await (await page.request.get(`${url}/api/lens-kinds`)).json();
  let job = await api(`/projects/${sp.id}/lenses`, { files: [file], kind: kind.id ?? kind });
  for (let i = 0; i < 60 && job.status === "running"; i++) {
    await page.waitForTimeout(500);
    job = await (await page.request.get(`${url}/api/jobs/${job.id}`)).json();
  }
  ok(job.status === "done", "code changed: a lens made on a scratch project");
  await page.goto(`${url}/p/${sp.id}/library?tab=lenses`);
  await page.locator(".group\\/tile").first().waitFor();
  ok((await page.locator("[data-changed-filter]").count()) === 0, "code changed: no filter while the code is as it was");
  writeFileSync(file, "export const add = (a: number, b: number) => b + a;\n");
  await page.reload();
  const filter = page.locator("[data-changed-filter]");
  await filter.waitFor();
  ok((await filter.textContent())?.includes("1"), "code changed: the filter counts the lens whose file changed");
  await filter.click();
  await page.locator("[data-changed]").getByRole("button", { name: "Remove this lens" }).click();
  await filter.waitFor({ state: "detached" });
  const left = await (await page.request.get(`${url}/api/projects/${sp.id}/lenses`)).json();
  ok(left.length === 0, "code changed: Remove takes the lens away");
}
// Back and forward: pages and the files opened on them.
{
  await page.goto(`${url}/p/${pid}/explore?open=${encodeURIComponent(projects[0].root + "/package.json")}`);
  await page.locator(".code-view [data-line]").first().waitFor();
  await page.getByText("README.md", { exact: true }).first().click();
  await page.locator('[data-open-file="README.md"]').waitFor();
  await page.goto(`${url}/p/${pid}/library`);
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await page.waitForURL(/explore/);
  await page.waitForTimeout(800);
  const openNow = () => page.locator("[data-open-file]").first().getAttribute("data-open-file");
  ok((await openNow()) === "README.md", "back returns to the page and the file open there");
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await page.waitForTimeout(800);
  ok((await openNow()) === "package.json", "back again opens the file before");
  await page.getByRole("button", { name: "Forward", exact: true }).click();
  await page.waitForTimeout(800);
  ok((await openNow()) === "README.md", "forward opens the next file again");
}
{
  // Copilot's model list comes from asking Copilot: a fake one answers here, so the smoke spends nothing.
  const { mkdtempSync, writeFileSync, chmodSync } = await import("node:fs");
  const { join } = await import("node:path");
  const { tmpdir } = await import("node:os");
  const fake = join(mkdtempSync(join(tmpdir(), "ct-smoke-copilot-")), "copilot");
  writeFileSync(fake, `#!/bin/sh\ncat <<'J'\n{"providers":[{"provider":"Anthropic","models":[{"id":"claude-opus-5.5","name":"Claude Opus 5.5"}]},{"provider":"OpenAI","models":[{"id":"gpt-6-sol","name":"GPT-6 Sol"}]}]}\nJ\n`);
  chmodSync(fake, 0o755);
  await page.request.put(`${url}/api/settings`, { data: { "agent.copilotCommand": fake } });
}
await page.goto(`${url}/settings`);
await page.getByText("Model ready: fake").waitFor();
ok(true, "settings shows the model");
await shot("10-settings");
{
  // Model pickers: Claude Code's aliases feed the writer field; a name outside the list is allowed, with a hint.
  // Open its tab: Settings opens on the first backend found, which on a machine with no CLIs is the fake Copilot.
  await page.locator("[data-backend-tabs]").getByRole("button", { name: "Claude Code" }).click();
  const field = page.locator('[data-model-input="claude"]').first();
  await field.getByText(/Claude Code aliases/).waitFor();
  const input = field.locator("input");
  await input.click();
  // The saved value must not filter the list: every model shows when it opens.
  ok(await field.locator("[data-model-menu] button").count() === 6, "the model list opens whole, not filtered by the saved value");
  await page.keyboard.press("Escape");
  const before = await input.inputValue();
  await input.fill("not-a-real-model");
  ok(await field.locator("[data-model-unknown]").isVisible(), "a model outside the list shows a hint");
  await input.fill(before);
  await page.keyboard.press("Escape");
  // One tab per backend; each holds its own writer and planning model.
  const tabs = page.locator("[data-backend-tabs]");
  await tabs.getByRole("button", { name: "Copilot" }).click();
  ok(await tabs.locator('[data-backend="copilot"] [data-model-input="copilot"]').count() === 2, "the Copilot tab has a writer and a planning model");
  ok(await tabs.locator('[data-model-input="copilot"]').first().getByRole("button", { name: "Test" }).count() === 1, "copilot gets a Test button");
  const cp = tabs.locator('[data-model-input="copilot"]').first();
  await cp.getByText(/as Copilot listed them/).waitFor();
  ok(/^cognitune \d+\.\d+\.\d+/.test(await page.locator("[data-settings-version]").textContent()), "settings shows the running version");
  ok(await cp.locator("[data-model-fetched]").isVisible(), "the list says when it was fetched");
  await cp.locator("input").click();
  const groups = await cp.locator("[data-model-group]").evaluateAll((els) => els.map((e) => e.getAttribute("data-model-group")));
  ok(groups.join(",") === "Copilot,Anthropic,OpenAI", `copilot's models are grouped by provider (${groups.join(", ")})`);
  await page.keyboard.press("Escape");
  await cp.getByRole("button", { name: /refresh/ }).click();
  await cp.locator("[data-model-refreshed]").waitFor({ timeout: 30_000 });
  const note = await cp.locator("[data-model-refreshed]").textContent();
  ok(note === "updated: no change", `refresh says what it changed (${note})`);
  ok(/today \d/.test(await cp.locator("[data-model-fetched]").textContent()), "the fetched line shows the time");
  ok(await page.locator('[data-model-input="claude"]').count() === 0, "only the open tab's fields show");
  await tabs.getByRole("button", { name: "Claude Code" }).click();
}

// Text sizes: the chosen code size is the pixels on screen at 100%, and holds after a reload.
const codePx = () => page.evaluate(() => {
  const root = document.getElementById("root");
  return parseFloat(getComputedStyle(root).getPropertyValue("--code-size")) * Number(root.style.zoom);
});
const near = (a, b) => Math.abs(a - b) < 0.06;
ok(near(await codePx(), 13.5), "code is 13.5px at 100%");
await page.getByRole("button", { name: "Code larger" }).click();
await page.getByRole("button", { name: "Code larger" }).click();
await page.getByRole("button", { name: "Interface larger" }).click();
ok(near(await codePx(), 14.645), "code size follows its setting and the zoom");
await page.reload();
await page.locator('[data-size="Code"]').getByText("14.5px").waitFor();
ok(near(await codePx(), 14.645), "text sizes survive a reload");
await page.locator('[data-size="Code"]').getByRole("button", { name: "Reset" }).click();
await page.locator('[data-size="Interface"]').getByRole("button", { name: "Reset" }).click();
await shot("24-text-sizes");

// A lens an agent wrote (cognitune lens import): saved through the API, it opens like any lens, marked as the agent's.
{
  // Library is open while the agent imports: Refresh shows the new lens without reloading the page.
  await page.goto(`${url}/p/${pid}/library`);
  await page.locator("[data-library-refresh]").waitFor();
  const r = await page.request.post(`${url}/api/projects/${pid}/lenses/import`, { data: { reply: {
    question: "How does clean.ts trim text?", title: "Trimming text", tldr: "Every field is cut to a limit before it is saved.",
    summary: "So one long reply cannot bloat the store.",
    deepDives: [{ title: "str cuts to a limit", file: "src/core/clean.ts", startLine: 1, endLine: 4, body: "The limit is per field." }],
  } } });
  const lens = await r.json();
  ok(r.ok() && lens.by === "agent", "lens import saves an agent's explanation");
  ok(!(await page.getByText("Trimming text").count()), "the open library does not show it yet");
  await page.locator("[data-library-refresh]").click();
  ok(await page.getByText("Trimming text").first().waitFor({ timeout: 10000 }).then(() => true, () => false), "library's refresh loads the new lens");
  await page.goto(`${url}/p/${pid}/lens/${lens.id}`);
  ok(await page.locator('[data-lens-by="agent"]').waitFor({ timeout: 10000 }).then(() => true, () => false), "an imported lens says it is by your agent");
  ok(await page.getByText("str cuts to a limit").first().isVisible(), "its deep dive shows");
  await page.request.delete(`${url}/api/projects/${pid}/lenses/${lens.id}`);
}

// Settings sections: a bookmark jumps to its section and is marked while that section is in view.
await page.goto(`${url}/settings`);
const nav = page.locator("[data-settings-nav]");
await nav.getByRole("button", { name: "Storage" }).waitFor();
ok((await nav.getByRole("button").count()) === 8, "settings has a bookmark per section");
await nav.getByRole("button", { name: "Storage" }).click();
await page.waitForTimeout(900);
ok(await page.locator('[data-settings-section="storage"]').evaluate((el) => { const r = el.getBoundingClientRect(); return r.top >= 0 && r.top < 200; }), "a bookmark scrolls its section to the top");
ok((await nav.getByRole("button", { name: "Storage" }).getAttribute("aria-current")) === "true", "the section in view is marked");

const SKILL_COUNT = (await (await page.request.get(`${url}/api/skills`)).json()).skills.length;
// Agent skills: install and remove for "you", only when the server's home is not this machine's real one.
const userSkill = (await (await page.request.get(`${url}/api/skills`)).json()).skills[0];
if (!userSkill.path.startsWith((await import("node:os")).homedir())) {
  await page.goto(`${url}/settings`);
  const cellOf = (n) => page.locator(`[data-skill="cognitune-${n}:user"]`);
  await cellOf("guide").waitFor();
  const rows = await page.locator("[data-skill-row]").evaluateAll((els) => els.map((e) => e.getAttribute("data-skill-row")));
  ok(rows.length === SKILL_COUNT && rows[0] === "cognitune-guide", `settings lists each agent skill on its own row (${rows.join(", ")})`);
  await cellOf("guide").getByRole("button", { name: "Install" }).click();
  await cellOf("guide").getByText("installed", { exact: true }).waitFor();
  ok(!(await page.locator('[data-skill$=":user"]').getByText("installed", { exact: true }).count() > 1), "settings installs one skill on its own");
  await cellOf("guide").getByRole("button", { name: "Remove" }).click();
  await cellOf("guide").getByText("not installed").waitFor();
  ok(true, "settings removes it again");
  await page.getByRole("button", { name: "Install all for you" }).first().click();
  await page.waitForFunction((n) => document.querySelectorAll('[data-skill$=":user"] .bg-good').length === n, SKILL_COUNT);
  ok(true, "Install all installs every skill for you");
  await page.locator('[data-skill-path="added"]').waitFor();
  ok(true, "installing a skill puts cognitune on PATH, and settings says where");
  await page.locator("[data-skill-path]").getByRole("button", { name: "Remove from PATH" }).click();
  await page.locator('[data-skill-path="off"]').waitFor();
  ok(true, "settings takes it off PATH again");
} else console.log("skip: agent skills (the server uses the real home folder)");

// The core view: with every feature off, only lens and guide pages show; an old link says the feature is off.
{
  await setFeatures(false);
  await page.goto(`${url}/p/${pid}`);
  await page.waitForURL(/\/explore/);
  ok(true, "with Today off a project opens on Explore");
  const navLabels = await page.locator("nav a, aside a").evaluateAll((els) => els.map((e) => e.getAttribute("title") || e.textContent?.trim()).filter(Boolean));
  const shownPages = ["Today", "Review", "Map", "Paths", "Progress"].filter((n) => navLabels.some((l) => l === n));
  ok(shownPages.length === 0 && navLabels.includes("Explore") && navLabels.includes("Library"), `the nav shows only the core pages (${shownPages.join(", ") || "none extra"})`);
  const tiles = await page.locator(".grid button[title]").evaluateAll((els) => els.map((e) => e.textContent?.trim()));
  ok(!tiles.some((t) => /Quiz|Teach|Tutor|Walk|Practice|Bug hunt/.test(t ?? "")), `Explore offers no switched-off activity (${tiles.join(", ")})`);
  await page.goto(`${url}/p/${pid}/review`);
  ok(await page.locator('[data-feature-off="review"]').waitFor({ timeout: 10000 }).then(() => true, () => false), "a link to a switched-off page says it is off");
  ok(await page.getByRole("link", { name: "Settings > Features" }).isVisible(), "and links to the switch");
  // Library: All, Lenses and Guides only; an old link to a switched-off tab opens All.
  await page.goto(`${url}/p/${pid}/library?tab=quizzes`);
  await page.locator("[data-library-refresh]").waitFor();
  const libTabs = await page.locator("[data-tab]").evaluateAll((els) => els.map((e) => e.getAttribute("data-tab")));
  ok(libTabs.join(",") === "all,lenses,guides", `library shows only the kinds that are on (${libTabs.join(", ")})`);
  ok((await page.locator('[data-tab][aria-pressed="true"]').getAttribute("data-tab")) === "all", "a link to a switched-off kind opens All");
  // Settings > Features: the presets set every switch, and saving brings the pages back.
  await page.goto(`${url}/settings#features`);
  const card = page.locator("[data-settings-features]");
  await card.waitFor();
  await card.locator('[data-feature-preset="all"]').click();
  ok((await card.locator("input:checked").count()) === FEATURE_IDS.length, "Everything switches every feature on");
  await card.locator('[data-feature-preset="core"]').click();
  ok((await card.locator("input:checked").count()) === 0, "Lens and guides switches them all off");
  await card.locator('[data-feature-switch="quiz"] input').check();
  await page.getByRole("button", { name: "Save" }).click();
  await page.getByText("Saved", { exact: true }).waitFor();
  const saved = (await (await page.request.get(`${url}/api/settings`)).json()).settings;
  ok(saved["features.quiz"] === true && saved["features.review"] === false, "one switch saves on its own");
  await page.goto(`${url}/p/${pid}/library`);
  await page.locator("[data-library-refresh]").waitFor();
  ok(await page.locator('[data-tab="quizzes"]').isVisible(), "and its kind shows in the library");
  await page.request.put(`${url}/api/settings`, { data: featuresBefore });
}

await browser.close();
const real = errors.filter((e) => !/favicon/.test(e));
ok(real.length === 0, `no console errors${real.length ? ":\n  " + real.join("\n  ") : ""}`);
process.exit(failed ? 1 : 0);
