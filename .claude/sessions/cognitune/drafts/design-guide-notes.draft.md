# Guide notes: weight, flags, folding (draft)

Status: DRAFT — in review. This is not the real file. On approval it changes `design/guide.md`
(the Data section and a new "How a note looks" section) and adds steps to Phase 2 in `Plan.md`.
Mock-up: section 4 of https://claude.ai/artifact/DSZBAvRoA6zFcYBEfe8w8P

Open markers: 8 `[DECIDE]`, 1 `[ASSUME]`. Answer each with an `A:` line (`A: ok` takes my pick).

## What you asked for (2026-12-09)

1. Note text the size of the code, a bit smaller.
2. Notes that fold and unfold, like comments in a GitHub review.
3. A colour per note that says how important it is (small change, core change, pay attention), with a legend.
4. Flags on a note, to give more context at a glance.
5. On the right, the files listed in the order they should be reviewed.
6. Plan this before building it.

## What is built and what waits

- Built and committed: the data, the service, the key and the routes (steps 1 and 2).
- Built, not committed: the Changes screen from the demo (step 3). It stays uncommitted until this
  draft is approved, then it is reworked to the design below.
- The loop is stopped.

## Design

### Weight: how important a note is

Each note gets one weight. The weight sets the note's colour.

| Weight | Means | Colour |
|---|---|---|
| `minor` | a small or mechanical change; safe to skim | grey |
| `core` | the change's main logic; read this to understand it | blue (the accent) |
| `attention` | a risk, a behaviour change or a thing left out; check this | amber |

`[DECIDE]` **N1. The three weights and their names.** As in the table, or other names (for example
Small / Core / Careful), or a fourth weight. My pick: the table, shown to you as "Minor", "Core",
"Attention".

`[DECIDE]` **N2. What happens to What / Why / Watch.** Today each note has a kind (what, why,
watch). Options: (a) drop the kind, the weight replaces it; (b) keep both, the kind as a small
word next to the weight. My pick: (a). "Watch" becomes the `attention` weight, and what-or-why is
clear from the text.

### Flags: what kind of thing the note is about

A note can carry up to 2 flags from a fixed list. A flag is a small chip in the note's header.

| Flag | Means |
|---|---|
| `behavior` | what the program does changes here |
| `api` | a function signature, a route or a data shape changes |
| `data` | stored data or its format is touched |
| `error` | an error or failure path |
| `test` | this is a test, or the note says what is not tested |
| `perf` | speed or memory |
| `security` | input checks, secrets, access |
| `todo` | left out on purpose, or unfinished |

`[DECIDE]` **N3. The flag list.** This list, a shorter one, or free text from the model. My pick:
this fixed list. Free text gives a different word every time and cannot be filtered.

### Folding

A note has a one-line title (3 to 8 words, written by the model). Folded, a note is one row: the
colour bar, the title, the flags. Unfolded, it also shows the text and the links.

- Click a note's header to fold or unfold it.
- "Fold all" and "Unfold all" sit next to the Notes switch in the diff header.
- A jump through a link or the map unfolds the target note.

`[DECIDE]` **N4. How notes start.** (a) all unfolded; (b) all folded; (c) `attention` and `core`
unfolded, `minor` folded. My pick: (c).

`[DECIDE]` **N5. Is the fold state remembered?** (a) per guide, in the browser, so it holds when
you come back; (b) not remembered. My pick: (a).

### Legend and filter

The legend shows the three colours with their meaning and a count each. It sits in the Guide tab
of the action panel, above the list of notes.

`[DECIDE]` **N6. Does the legend also filter?** A click on a weight shows only notes of that
weight (click again for all). My pick: yes. On a big diff, "only Attention" is the fast first pass.

### Review order of the files

The Guide tab lists the files in the order to review them, numbered, not in tree order. Each row
has the file, a few words on why it comes at that place, and its note counts by colour. A click
opens the file at its first note. Files with no notes come last, greyed.

`[DECIDE]` **N8. Where the file order comes from.** (a) worked out from the notes' reading order
(the file of the first note comes first); (b) the model also returns the file order itself, with
a few words of reason per file ("start here: the entry point", "then its only caller", "tests
last"). My pick: (b), with (a) as the fallback when the model leaves it out.

### Text size

The note text uses the interface font at the code's size minus one step (code is 13 px, notes
12 px). The title is the same size, in medium weight. Inline code in a note uses the code font.

`[ASSUME]` You want the interface font for the prose, not the code font, with only the size
matched to the code.

### Data (replaces the note shape in design/guide.md)

```ts
interface GuideNote {
  id: string;
  file: string;
  line: number;
  side: "old" | "new";
  anchor: string;
  title: string;                                  // new: the folded row, 3-8 words
  weight: "minor" | "core" | "attention";         // new: replaces kind
  flags: GuideFlag[];                             // new: 0-2 from the fixed list
  text: string;
  links: { to: string; label: string }[];
}

// on Guide, new: the files in review order, each with a short reason
order: { file: string; why: string }[];
```

Guides saved before this change have `kind` and no weight. They are read as: `watch` →
`attention`, anything else → `core`; the title is the first words of the text.

## Plan changes

`[DECIDE]` **N7. Where the work goes.** My pick: one new step before the Changes step, and the
Changes step widened. The steps after it keep their order.

- New **Step 2b [build]**: the note's title, weight and flags and the guide's file order in the task schema, the prompt, the
  note placing and the fake agent; old guides still load.
- **Step 3 [build]** (reworded): Changes: the Guide tile, notes in the diff as foldable rows
  coloured by weight with flags, the Notes switch with fold all and unfold all, counts in the tree.
- **Step 4 [build]** (reworded): links, the map, and the legend with counts and the weight filter
  in the action panel, and the files in review order.
