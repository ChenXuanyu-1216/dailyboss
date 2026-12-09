# Design: testing the level format with a JSON-only third level

Date: 2026-12-09 · Branch: `feat/format-test` · Roadmap: "后续" (validate the protocol with a new level before community levels)

## Intent

The roadmap's next step after the MVP is to test the level format with a new level before thinking about community levels. The question this work answers is: **could someone outside the project write a DailyBoss level using only the level format and its docs?**

The third level is the test case, not the product. What matters is an honest answer, written down, together with a level that proves the answer.

## Goals

1. **Honest test.** An author who has never seen the source code writes a level from the outsider material alone. Every place they get stuck, guess or need something missing is logged.
2. **Small gaps get fixed.** Whatever keeps a level from being truly JSON-only, or keeps the docs from being enough, is fixed when it is small (definition below). After this work, adding a level means adding one JSON file and nothing else.
3. **Big gaps are recorded.** Anything too big to fix here goes in the report, with a rough size, for a later decision.
4. **A finished third level.** It is JSON-only, loads at `?level=<id>`, is playable to all three endings, and is **not** in the title-screen level picker.
5. **A report** (`docs/FORMAT-TEST.md`, in Chinese like the other project docs) with the method, what the author ran into, what was fixed, what was recorded and the verdict.

## Non-goals

- New fights, scenes, 3D models, intro art or skill types described as data. These are the known "big gaps". They get recorded, not built.
- A level editor, an upload or submission flow for community levels, or loading levels from outside the repo.
- Putting the third level in the picker, polishing it to the standard of the other two, or a real-player playtest of it.
- A second blind run after the fixes. The report may recommend one.

## Anti-goals (would count as failure even if everything works)

- **A contaminated test:** the blind author reads source code, or I quietly fill gaps for them, so the report makes the format look better than it is.
- **A changed experience for the two existing levels:** their behaviour, picker order, records or links change.
- **A format that can run code:** no new field may run script, evaluate expressions or load anything from a URL (an existing rule in `ARCHITECTURE.md`).
- **The level edited into shape by me** so it passes. Its content stays the author's. I may only make the changes the format fixes require (version bump, new fields) and fixes for errors the checker reports, and the report says which changes were mine.

## Constraints

- Format rules from `ARCHITECTURE.md` stand. New fields are additive under a new version (**v0.5**) and are rejected in older files as unknown fields. Unknown fields stay rejected. The checker returns a frozen copy with known fields only.
- The two existing level files stay at v0.4, unchanged.
- Player-facing text is Chinese.
- `npm run check` and the Playwright suite pass at the end.

## Approaches considered

**How to run the test.**

- **A. Blind author (chosen).** A fresh helper agent with no access to the source writes the level from the outsider material and logs where it struggled. This catches documentation gaps, which are probably the biggest barrier for outsiders and the ones someone who knows the code misses. It costs one extra agent run.
- B. I write it myself and log as I go. This is cheaper, but I know the code, so I'd fill gaps without noticing and the report would flatter the format.
- C. Fix the known gaps first, then write. This is fastest, but it would only confirm what we already know.

**What happens to gaps.** Record only (the level shows wrong machine wording, so it isn't really JSON-only) vs. **fix small gaps, record big ones (chosen)**.

**Where the level lives.** In the picker (a real third level, polish and playtest needed) vs. **link-only (chosen)**. It's a test level, and players won't stumble onto a third level that reuses another machine's look. Promoting it later means flipping one field.

## The work, in order

### 1. Blind authoring run (on the unchanged format)

- **Author kit.** Copy the outsider material into a fresh scratch folder: `README.md`, `docs/ARCHITECTURE.md` and the two files in `content/levels/`. Nothing else. The author agent is told to read and write only inside that folder.
- **Brief.** Write a third level as a JSON file. The story is the author's choice but must fit the look of one of the two existing machines (printer or vending machine), since a level can't bring its own scene. To exercise the format, the level must include: (a) at least one non-fight phase with several actions, at least one with a skill check, (b) at least one branch, meaning a route that differs depending on the choice or the skill result, and (c) at least one fight phase. An intro is encouraged.
- **No questions to me.** The author can't ask. When something is unclear it guesses, keeps going and logs it.
- **Log format.** One entry per problem: what they were trying to do, what they needed, what they did instead (guess, workaround, gave up), and a severity: **blocked**, **guessed** or **friction**.
- **Checker rounds.** When the author hands in a draft, I load it with the real checker (`validateLevel` with the real scene catalog) and send back the error messages word for word, nothing more. At most 5 rounds. The author logs anything those messages didn't make clear. I also try the draft in the running game and report what visibly goes wrong (for example "the result screen says 打印成功") as an observation, without explaining why. A real author could see that much.

### 2. Triage (a checkpoint with the user)

Each finding goes into one of two piles:

- **Small, fix now:** it makes a level JSON-only or makes the docs enough, it doesn't touch the fight or arena simulations, the scenes' drawing, or the engine rules, and it's roughly half a day or less.
- **Big, record:** everything else, with a rough size.

I share the triage list in chat before fixing anything. The user can move items between piles.

### 3. Fixes

These are expected already. The blind run will add or reshape some.

| Gap | Fix |
| --- | --- |
| A new level must be registered in `src/app/levels.ts` | Find levels automatically from `content/levels/*.json` (e.g. `import.meta.glob`, eager). The file name must equal the level `id` (already checked). The default level stays `printer-from-hell`. The picker order of the two current levels doesn't change. |
| No way to keep a level out of the picker | v0.5 level field `listed` (optional boolean, default `true`). Unlisted levels load by link and are left out of `listLevels()`'s picker list. |
| Machine wording is tied to the scene (`src/ui/copy.ts`: status panel label, end-of-run status words, the "delivered" heading) | v0.5 level field `labels` (optional). Each of `device`, `delivered`, `status.perfect/normal/failure` is optional and falls back to the scene's wording. The no-WebGL drawing's accessible name stays with the scene, because it describes the drawing. |
| No way for an author to check a file without running the game | `npm run check-level -- <path>`: runs the real checker with the real scene catalog on any JSON file, prints each issue (code, path, message) or "OK", and exits non-zero on errors. |
| Docs are a v0.1/v0.2 baseline with version notes added on; they don't list the fights, scenes, cues or intro art an author can use | An author guide (`docs/LEVELS.md`, Chinese): a minimal working example, every field, the scenes with their cues, every fight ID with one line on what it is (and which ones have hard versions), the intro art, how to check a file, how to open a level by link. `ARCHITECTURE.md` gets a v0.5 section and a link to the guide. |

**Unlisted levels in the title screen.** When the open level is unlisted, it still shows in the picker for that page (checked), so the radio group always has a selection. It isn't remembered as "last picked": a stored unlisted ID is ignored on the next visit, so a plain visit still opens a listed level.

### 4. Finish the level

- Take the author's last draft. Make the changes the fixes require: `schemaVersion: "0.5"`, `listed: false`, and `labels` if it borrows a machine for a different story. Fix only what the checker reports. Log every change I made in the report.
- Commit it to `content/levels/<id>.json`. No other file mentions it, except tests and docs.

### 5. Report and roadmap

- `docs/FORMAT-TEST.md` (Chinese): method, the author's log (summarised, with the severities), triage, what was fixed, big gaps with rough sizes, my changes to the level, and a one-paragraph verdict on whether outsiders can write levels today and what would most improve that.
- `docs/ROADMAP.md`: a new "迭代 8：格式测试" section with ticked items, and an updated "后续" that points at the report's big gaps.

## Tests

- **Vitest**
  - Every file in `content/levels/` passes the checker, and its file name equals its `id`.
  - Automatic discovery finds all of them. Unlisted ones are left out of the picker list but load by ID.
  - `listed` and `labels` are accepted in v0.5 and rejected in v0.4.
  - `labels` overrides the scene wording field by field, with fallback.
  - `initialLevelId` ignores a stored unlisted level.
  - A scripted run of the new level through the engine (ACT / HIT / FIGHT_WON) reaches perfect, normal and failure.
  - The check-level command's core (the function it calls) on a good file and a broken one.
- **Playwright**
  - `?level=<new>` opens the new level's title screen, starts it, and plays its first phase.
  - The default page's picker shows exactly the two listed levels.
  - The new level's `labels` show up where they replace the scene wording.
- Everything existing still passes, with no change to the two levels' tests except where they hard-code the registry.

## Deliverables

On `feat/format-test`, one PR: the format changes (v0.5), automatic discovery, `check-level`, `docs/LEVELS.md`, the third level, `docs/FORMAT-TEST.md`, the roadmap update and tests. This design doc goes in too.

## Left to the builder

- How `check-level` runs TypeScript (no `tsx` is installed; e.g. a small Vite or Vitest-based runner, or Node's type stripping if the imports allow it). Adding a dev dependency only if nothing built in works.
- Exact wording of the docs and report, and the guide's layout.
- How discovery keeps the current picker order (alphabetical happens to match today; an explicit order for listed levels is fine too).
- The blind author's agent type and exact brief text, within the rules above.

## Calls I made (not discussed, open to correction)

- Version **v0.5** for the two new fields, keeping the project's "additive, rejected in older files" rule.
- Field names `listed` and `labels`.
- The author guide is a new `docs/LEVELS.md` rather than a rewrite of `ARCHITECTURE.md`.
- The author kit includes `README.md`, so an outsider sees what a newcomer to the repo would see.
- The level must include a non-fight phase with a skill check, a branch and a fight, so it covers what the current levels barely use.
- A triage checkpoint with you before the fixes.
- The fight tips on the result screen (`src/ui/runStats.ts`) mention the printer by name because they belong to the printer's fights. That will look wrong in a level that reuses those fights for another story. I'll let the blind run decide whether it comes up, and expect it to land in the "big" pile (fight wording is part of the fight's code).
