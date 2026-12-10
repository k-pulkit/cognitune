# Plan draft: guide depth, brief, linked lens, shelves

Status: DRAFT — in review. Not the real Plan.md. Open markers: 3 [DECIDE], 1 [ASSUME].

## What changes in Phase 2

The steer step (4b) grows into a "what to make" step, and two new steps follow it. Steps 4, 8, 5, 6 and 9 stay as they are, except that step 5 (Library) also gets shelves and the linked lens.

- Step 4b [build]: on the Guide tab, a steer box and a depth scale. Both go into the prompt and are saved with the guide; "Make again" keeps them unless changed. The guide's summary becomes a heading "What this change does" (or "What this code does" in Explore) and a brief of 3-5 sentences.
- Step 4c [build] (new): a "Make a lens" button on the Guide tab. It makes a lens of the same files (and the same diff), with the guide's brief and notes as context. The lens is saved as linked to the guide (`guide.lensId`, `lens.guideId`). The Guide tab links to the lens, and the lens page links back.
- Step 5 [build] (wider): Library gets a Guides tab with the same shelved and unshelved views as the other kinds (`ShelfKind` gains "guides"). The linked lens shows nested under its guide. Deleting a guide also deletes its linked lens.

## Depth scale

[DECIDE] How many levels, and what do they mean?
- (a) Three levels, as the lens has: **Light** (5-8 notes, only Core and Attention, short), **Standard** (8-15 notes, today), **Thorough** (15-30 notes, every function touched, explains names and patterns a newcomer would not know, more Minor notes).
- (b) Five levels on a slider, from "only the risks" to "line by line for unknown code".
- My pick: (a). It matches the lens's own depth control, so the two feel the same, and three levels are easy to tell apart in what the model writes. Five levels blur into each other.

[DECIDE] Thorough needs more than today's 20-note cap. Raise the cap to 30 for Thorough only?
- My pick: yes, 30 for Thorough, 20 otherwise.

## Linked lens

[DECIDE] Deleting the lens on its own: allowed, and what happens to the guide?
- (a) Allowed: the guide stays and loses its link; its button says "Make a lens" again.
- (b) Not allowed: a linked lens is deleted only with its guide.
- My pick: (a). Deleting the guide deletes both, as you asked; deleting the lens alone only removes the lens.

## Shelves

[ASSUME] The shelving model needs to know what a guide is about to pick a shelf. It gets the guide's title, its brief, the files and the titles of its Attention and Core notes, the same kind of summary a lens gives today. A linked lens is shelved together with its guide, not on its own.
