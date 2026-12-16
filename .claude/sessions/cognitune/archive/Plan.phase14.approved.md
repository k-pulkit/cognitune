# Plan draft — Phase 14: lens and guides first (review, then say "approved")

Why: you and one outside user use only a few features; the rest is noise in the nav, on the lens page and in
Settings. This phase makes a small core the default and lets anyone turn the rest on.

## What is on by default (my picks, since you asked me to say)

| Feature | Where it shows today | Default | Why |
|---|---|---|---|
| Explore + lens | Explore page, lens page | **on** | what you use most |
| Guides | Changes page, guide page, agent skill | **on** | what you use most |
| Changes | nav | **on** | where guides start (tick files, Guide) |
| Library: lenses and guides tabs | nav | **on** | where you find them again |
| Agent skills: guide, lens | Settings > Agent skills | **on** | how your agent writes them |
| Review + cards (spaced review, cards skill) | nav, lens page, Library tab | off | needs a daily habit; easy to turn on |
| Quiz, Practice | lens page buttons, Library tabs | off | |
| Teach-back, Tutor, Walk, Hunt | lens page, Paths | off | |
| Paths | nav | off | |
| Map | nav | off | |
| Today | nav, project landing page | off | it mostly points at Review and Paths |
| Progress | nav | off | counts the off features |
| Glossary, notes, weak spots | Library tabs | off | follow Quiz and Review |

Projects, Settings and Help are always there.

## Phase 14 — Lens and guides first
- [ ] Step 1 [build]: feature switches in settings with the defaults above, read in one place by the server and the web app — why: every other step keys off them. design: design/features.md (session-design writes it)
- [ ] Step 2 [build]: the web app follows the switches: nav, project landing page, lens and guide page buttons and panels, Explore's side tabs; a link to a turned-off page says so and links to Settings — why: the visible change. design: design/features.md
- [ ] Step 3 [build]: Library rework: only the kinds whose feature is on; with the core alone, one list of lenses and guides (newest first, a kind filter, search, the file filter kept) instead of 12 tabs — why: Library is where the clutter shows most. design: design/features.md
- [ ] Step 4 [build]: Settings > Features: a switch per feature, with "Lens and guides" and "Everything" presets — why: how users customise. design: design/features.md
- [ ] Step 5 [build]: the rest follows: the cards skill is offered only with Review on, and VS Code commands for turned-off features are hidden — why: no dead ends outside the web app. design: design/features.md
- [ ] Step 6 [quick]: Help, README, CHANGELOG — why quick: docs only.

## Decide

[DECIDE] People already on 0.13 who use Review or Quiz: what happens when they update?
- they get the new defaults: one rule for everyone; someone who used Review must turn it back on
- they keep everything on; only new installs get the core: no surprise; you would turn things off yourself
- a feature with their data in it (saved cards, quizzes, paths) stays on; the rest gets the new defaults
My pick: the third.
A:

[DECIDE] Data from a feature that is turned off (cards, quizzes, paths):
- kept and hidden; turning the feature back on shows it again
- kept, and Library still lists it read-only
My pick: kept and hidden. A switch never deletes anything.
A:

[DECIDE] Library with more features on (say Quiz and Review too):
- still one list, the kind filter grows (Lenses, Guides, Quizzes, Cards …)
- one list for lenses and guides, and a tab per other kind that is on
My pick: one list with a growing filter; the same page shape whatever is on.
A:

[DECIDE] Where a project opens, with Today off:
- Explore
- Changes
- Library
My pick: Explore, since lenses start there.
A:

## Analyze pass
- Tests: a turned-off feature has no nav item, button or Library tab, and its page says it is off (step 2);
  Library lists only on kinds, as one list (step 3); each preset sets exactly the table above (step 4).
- Edge case: an old lens or guide links to a quiz or path whose feature is off: step 2 shows the "turned off" page.
- Edge case: Library opened with an old `?tab=quizzes` link while Quiz is off: opens the list, unfiltered.
- [VERIFY] The server API stays on for turned-off features (agents and old links keep working); only the UI hides
  them. Fine, or should the API refuse too?
