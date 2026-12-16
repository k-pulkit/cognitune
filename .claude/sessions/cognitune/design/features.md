# Features: lens and guides first, the rest switched on by choice

Who it is for: people who use cognitune for lenses and guides and find the other pages noise (the user and one
outside user said so). How we will know it worked: a new install shows Explore, Changes and Library only, and
Library is one list; turning a feature on brings back its pages, buttons and data.

## Rules
- A switch changes presentation only. Data stays, and the server API answers whatever is switched off: agents
  and old links keep working. Turning a feature back on shows everything again.
- Always there: Projects, Explore (with lenses), Changes, guides, Library, Settings, Help.

## Switches
Settings keys `features.<id>`, booleans, in `DEFAULT_SETTINGS`; one list `FEATURES` in `src/core/features.ts`
gives each id its label, one-line description, the collections that hold its data, and its default.

| id | Covers | Data | Default |
|---|---|---|---|
| review | Review page and nav badge, cards (Library, lens "make a card"), the cards skill, cards from quiz misses | cards | off |
| quiz | Quiz page and buttons, weak spots | quizzes, misconceptions | off |
| practice | Practice page and buttons | practice | off |
| teach | Teach-back | teachbacks | off |
| tutor | Tutor threads | threads | off |
| walk | Walk-throughs | walks | off |
| hunt | Bug hunts | hunts | off |
| paths | Paths page | paths | off |
| map | Map page | (none) | off |
| today | Today page | (none) | off |
| progress | Progress page | (none) | off |
| notes | Margin notes in Explore, Library notes | notes | off |

Glossary shows when quiz or review is on.

## Existing users
At server start, when `settings.json` has no `features.*` key yet (first run of this version):
for each feature, on if any project has an item in one of its collections, else its default; the keys are then
written, so it happens once. A new install (no projects) gets the defaults. When any feature is kept on, Today
and Progress are kept on too (Today was the start page, Progress counts that work); Map takes its default. An
item that cannot be read counts as no data, so the migration never stops the server from starting.

## Web app
- `useFeatures()` (web/src/lib/features.ts): the settings query, `on(id)`. A failed read counts as loaded with
  everything optional off, so pages never hang blank.
- Nav shows a page only when its feature is on. The project index route opens Today when it is on, else Explore.
- A route for an off feature renders an "<label> is turned off" page with a link to Settings > Features.
- Buttons and panels that start an off feature are hidden: Explore's action buttons, the lens page's follow-ups,
  Changes' quiz button, guide page links.

## Library
One list instead of 12 tabs. A row of kind chips: All, then one per kind that is on (Lenses, Guides, then
Quizzes, Practice, Teach-backs, Walks, Hunts, Threads when on). "All" merges the tile kinds newest first. Cards,
Weak spots, Glossary and Notes keep their own views, as chips after a divider, shown only when on. Search and the
file filter apply to whatever is shown. An old `?tab=x` link opens that chip if it is on, else All. A Refresh
button reloads every list.

## Settings > Features
A section near the top: one switch per feature with its description, and two presets, "Lens and guides"
(all off) and "Everything" (all on). Saved like any setting.

## Outside the web app
- Agent skills: the cards skill row shows only with review on; "Install all" installs only the skills shown.
- VS Code: context keys `cognitune.feature.<id>` set from `/api/settings` when the server starts and when
  Settings save; menu items and palette entries for quiz, tutor, teach, walk, hunt, practice, review and
  quizChanges use `when` on them. The last switches read are kept in the extension's global state and applied at
  activation, so the menus are right before any server starts. The changes command is titled "Learn from
  uncommitted changes".

## Tests
- Unit: defaults; the first-run migration turns on a feature with data and leaves the rest default; it runs once.
- Smoke: the smoke run sets "Everything" first (it exercises every page), then checks the core view: nav has
  Explore, Changes, Library only; a quiz link shows the off page; Library has one list with Lenses and Guides
  chips; the presets set the table above.
