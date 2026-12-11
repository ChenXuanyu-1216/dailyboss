# Second blind-author run — Plan

> Executed inline (superpowers:executing-plans). Steps use checkbox (`- [ ]`) syntax.

**Goal:** Run round 2 of the format test and record how it compares with round 1.

**Spec:** `docs/superpowers/specs/2026-12-10-second-blind-run-design.md`

## Global Constraints

- The author never reads source and never runs any command except `npm run check-level -- <its file>`. It gets no hints from me beyond visible observations.
- The author's level content stays theirs. I make only the changes the format requires and fixes for what the checker flags, and every change is listed in the report.
- The shipped levels (`printer-from-hell`, `vending-machine`) and `morning-coffee` are not edited.
- Fixes happen only after the user approves the triage, and each one gets a test that fails first.
- Finished means `npm run check` and `npm run test:e2e` pass.

## Review Focus

- If the new level uses printer fights, its result screen must still show sensible wording. Check the observation round's result screen text.
- If the author sets `labels`, the device panel and the result slip must show them. Check in the observation round.

---

### Task 1: Kit and blind author

- [ ] Kit at `<scratchpad>/author-kit-2/`: copies of `README.md`, `docs/ARCHITECTURE.md`, `docs/LEVELS.md` and `content/levels/*.json`, with the same paths.
- [ ] Start a fresh general-purpose agent with the round 1 brief, changed as follows:
  - The kit path is `author-kit-2`.
  - The machine must be the printer.
  - The author may run only `npm run check-level -- <absolute path of its file>` from `D:/我的项目/DailyBoss`, and must log every run and its outcome.
  - The log format and the closing "Overall" are unchanged.
- [ ] Save each draft and the log into `<scratchpad>/format-test-2-results/`.

### Task 2: Observation round

- [ ] Copy the passing draft into `content/levels/` (uncommitted; discovery is automatic) and build.
- [ ] Use a temporary Playwright script, which is not committed, to record the screen text and screenshots for:
  - the title screen and intro;
  - the first phase, including opening a skill check;
  - one full route to an ending, using the lane bot (`game.installBot()`) for printer fights;
  - the result screen.
- [ ] Send the author only what is visible. It may revise once, and the revision goes through `check-level` again.
- [ ] Remove the temporary files.

### Task 3: Triage (stop)

- [ ] Sort the findings into small (fix now) and big (record) using round 1's rule. Present them with the comparison counts, and **wait for the user**.
- [ ] Add one task per approved fix to this plan, in TDD shape, and commit.

### Task 3a: Boss bar name (approved at triage)

- [ ] Failing test in `tests/checkLevel.test.ts`: every `critical` phase gets a line `  Boss 血条（机器上方）：<level title>（取自关卡的 title）`.
- [ ] Implement it in `src/app/checkLevel.ts`.
- [ ] In `docs/LEVELS.md`, explain the two bars. A boss fight's own bar is 「Boss 血量」. In every `critical` phase there is also a bar above the machine, named by the level's `title`. Add a guide test for that sentence.
- [ ] Commit.

### Task 3b: check-level lists where each action goes (approved)

- [ ] Failing test: a menu phase prints one line per action, each with its label, destination and patience cost. A skill check also shows its type and where a failure leads.
- [ ] Implement it, then commit.

### Task 3c: Guide fixes (approved)

- [ ] Failing test: no doc and no README names `chenxuanyuf1.github.io`. Replace that host with `lachenxuanyu.com` in `docs/LEVELS.md` and `docs/FORMAT-TEST.md`.
- [ ] Describe what each cue looks like, for the printer and the vending machine, taken from `src/scenes/PrinterScene.tsx` `poseFor` and `src/scenes/arenaAnim.ts` `portraitPose`.
- [ ] Add these to the guide:
  - the skill panel's heading is the action label;
  - 「先不了（Esc）」 cancels without taking a turn;
  - a suggested length for feedback text, and the 「局面变化：…」 suffix;
  - when to set `listed: false`.
- [ ] Commit.

### Task 4: Level

- [ ] Commit the level if it plays to all endings. Allowed changes only: `schemaVersion` "0.5", `listed: false`, and checker fixes.
- [ ] `tests/formatTestLevel2.test.ts`: an engine run to each ending, plus `isListed` false.
- [ ] Add a case to `e2e/formatTest.spec.ts`: it opens by link and plays its first phase.
- [ ] Commit.

### Task 5: Report and roadmap

- [ ] Add a `## 第二轮（2026-12-10）` section to `docs/FORMAT-TEST.md`: method changes, comparison table, triage, fixes, my changes to the level, and verdict.
- [ ] Update `docs/ROADMAP.md` "后续" and the iteration 8 list.
- [ ] Commit.

### Task 6: Verify and PR

- [ ] Run `npm run check` and `npm run test:e2e` (in the background).
- [ ] If any production code changed, run one fresh whole-branch review on the most capable model, with one fix pass.
- [ ] Push and open a PR through a pre-filled compare URL, and paste the body in chat.
