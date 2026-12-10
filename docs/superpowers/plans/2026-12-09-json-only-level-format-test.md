# Format test: JSON-only third level — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Test whether an outsider can write a DailyBoss level from the format and its docs. A blind author writes a third level, small gaps get fixed, big gaps go in a report, and the level ships link-only.

**Architecture:** The format gains two optional v0.5 fields (`listed`, `labels`), checked by `src/game/validateLevel.ts` under the existing "additive, rejected in older files" rule. Levels are discovered from `content/levels/*.json` with `import.meta.glob` instead of a hand-kept registry. A Node script runs the real checker on any file through Vite's SSR loader. Two tasks are process, not code: the blind authoring run and a triage checkpoint with the user. The triage may add fix tasks to this plan.

**Tech Stack:** React 19, TypeScript 7, Vite 8, Vitest 5, Playwright 1.65. Docs and player copy are in Chinese.

**Spec:** `docs/superpowers/specs/2026-12-09-json-only-level-format-test-design.md`

## Global Constraints

- New fields are v0.5 only: `SUPPORTED_SCHEMA_VERSIONS` becomes `['0.1','0.2','0.3','0.4','0.5']`, and `listed`/`labels` in a 0.1–0.4 file are `unknown-field` errors.
- Unknown fields stay rejected at every level. The checker still returns a deep-frozen copy built only from known fields.
- `content/levels/printer-from-hell.json` and `content/levels/vending-machine.json` are not edited and stay at `"0.4"`.
- The default level stays `printer-from-hell`. The picker order of the listed levels stays printer, then vending machine.
- No field may run script, evaluate expressions or load from a URL.
- Player-facing text and the new docs (`docs/LEVELS.md`, `docs/FORMAT-TEST.md`) are Chinese.
- No new runtime dependency. A dev dependency only if nothing already installed can run the checker script.
- The blind author never sees anything outside its author kit, and gets no hints from me beyond checker output and visible observations.
- The third level's content stays the author's. Every change I make to it is listed in the report.
- Finished means `npm run check` and `npm run test:e2e` both pass.

## Review Focus

- **A remembered unlisted level:** someone opens `?level=<unlisted>` and then uses "换个副本", which stores it as last picked. The next plain visit must open a listed level (the default or the last listed pick). → Task 4, `initialLevelId ignores a stored unlisted level`.
- **The picker while an unlisted level is open:** it shows the open level, checked, after the listed ones. Arrow keys move between all shown levels, and picking a listed level leaves the unlisted one off the picker. → Task 4 e2e.
- **Partial `labels`:** a level that sets only `delivered` keeps the scene's `device` and status words. → Task 5, `sceneCopy falls back field by field`.
- **A bad file dropped into `content/levels/`** (invalid JSON content, or file name ≠ `id`) must not take down the other levels. The picker skips it, a direct link shows the config error view, and the content test names the file. → Task 4, the per-file test `every level file passes the checker and is named after its id`, plus `listLevels ignores an id that fails to load`.
- **`check-level` on a missing path or non-JSON text:** prints a readable Chinese error and exits 1, never a stack trace. → Task 1, `reports invalid JSON` plus the script's verification step.

---

### Task 1: `check-level` command

Built first because it is the checker harness for the blind run in Task 2. The author kit doesn't mention it, so the blind test still sees the format as it was.

**Files:**
- Create: `src/app/checkLevel.ts`, `scripts/check-level.mjs`, `tests/checkLevel.test.ts`
- Modify: `package.json` (script `"check-level": "node scripts/check-level.mjs"`)

**Interfaces:**
- Produces: `checkLevelSource(text: string, fileName?: string): CheckReport`, where `interface CheckReport { ok: boolean; levelId?: string; lines: string[] }`
- Consumes: `validateLevel` and `SCENE_CATALOG` (unchanged)

- [ ] **Step 1: Write the failing tests** in `tests/checkLevel.test.ts`:
  - `passes a shipped level`: the text of `content/levels/vending-machine.json` with fileName `vending-machine.json` → `ok: true`, `levelId: 'vending-machine'`, `lines[0]` starts with `通过：vending-machine`.
  - `reports invalid JSON`: `'{ "id": '` → `ok: false`, one line starting with `JSON 解析失败：`.
  - `reports each checker issue as "[code] path: message"`: shipped JSON plus `"colour": 1` at the top level → `ok: false`, and a line equal to `[unknown-field] colour: 未知字段 "colour"。允许的字段：…` (compare with `toMatch(/^\[unknown-field\] colour: 未知字段 "colour"/)`).
  - `shows the root path as （根）`: input `[]` → a line starting with `[invalid-type] （根）: `.
  - `flags a file name that differs from the id`: valid vending JSON with fileName `drinks.json` → `ok: false`, and a line that contains both `drinks.json` and `vending-machine`.
- [ ] **Step 2: Run** `npx vitest run tests/checkLevel.test.ts`. Expected: FAIL (module not found).
- [ ] **Step 3: Implement `checkLevelSource`** in `src/app/checkLevel.ts`. Parse with `JSON.parse` and catch the error. Run `validateLevel(parsed, SCENE_CATALOG)`. On success, the first line is `通过：<id>（<title>），协议 <schemaVersion>`. When `fileName` is given, compare its basename without `.json` to `id`, and on a mismatch add the line `[invalid-value] id: 文件名 "<fileName>" 应与关卡 id "<id>" 一致。` and set `ok: false`.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Write `scripts/check-level.mjs`.** With no arguments it checks every `content/levels/*.json`; otherwise it checks each argument path. It loads `/src/app/checkLevel.ts` through `createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' })` and `server.ssrLoadModule`. If Vite 8 lacks `ssrLoadModule`, it uses `createServerModuleRunner(server.environments.ssr).import(...)` instead. A missing or unreadable file prints `<path>：无法读取文件（<reason>）`. It prints `== <path>` followed by the report lines for each file, closes the server, and exits 1 if any file failed.
- [ ] **Step 6: Verify.**
  - `npm run check-level`: both shipped levels print `通过：…`, exit 0.
  - `npm run check-level -- nope.json`: the 无法读取文件 line, exit 1.
  - Copy `vending-machine.json` into the scratchpad with an added `"colour": 1`, then `npm run check-level -- <that path>`: the `[unknown-field]` line, exit 1.
- [ ] **Step 7: Commit** `feat: npm run check-level runs the level checker on any file`.

### Task 2: Blind authoring run (process)

**Files:**
- Create (scratchpad, not committed): `<scratchpad>/author-kit/` containing copies of `README.md`, `docs/ARCHITECTURE.md` and `content/levels/*.json`, plus the author's draft and `log.md`.
- Keep in the scratchpad for Task 9: every draft version, the checker output of each round, and my observations.

- [ ] **Step 1: Build the author kit.** Copy exactly those four files. Nothing else goes in it.
- [ ] **Step 2: Start the author.** Use a fresh `general-purpose` Agent; the user chose a blind author, so this spawn is approved. The brief must say:
  - Read and write only inside the kit folder. Don't open, list or search anything outside it, including the repository.
  - The task: write a third DailyBoss level as `<id>.json` in the kit. The story is your choice, but it has to fit the look of the printer or the vending machine, because a level can't bring its own scene.
  - The level must include at least one non-fight phase with several actions, at least one of them with a skill check; at least one branch (a route that depends on the choice or the skill result); and at least one fight phase. An intro is encouraged. Player text is in Chinese.
  - You can't ask questions. When something is unclear, guess, keep going, and log it.
  - Keep `log.md` with one entry per problem: what you were trying to do, what you needed, what you did instead, and a severity (`blocked`, `guessed` or `friction`).
  - Hand in the draft and the log when done. Feedback will come back as checker output only.
- [ ] **Step 3: Checker rounds.** For each draft, run `npm run check-level -- <draft path>` and send back its output word for word, with no commentary, using SendMessage to the same agent. Stop when it passes or after 5 rounds.
- [ ] **Step 4: Observation round, once the draft passes.** Copy the draft into `content/levels/` locally, uncommitted; the registry gap means it also needs a temporary line in `src/app/levels.ts`. Run `npm run dev` and open `?level=<id>&render=simple` in a browser (Playwright script or the Chrome tools). Go through the title screen, the intro and the first phase, and reach an ending if action phases allow it. Send the author only what is visibly wrong, as short observations (for example "结果页写着「打印成功」"), without saying why. The author may revise once more, and the revision goes through the checker again. Then remove the temporary file and line.
- [ ] **Step 5: Collect** the final draft, the full log and the round outputs into the scratchpad. Copy them to a stable folder outside the kit, for example `<scratchpad>/format-test-results/`.

### Task 3: Triage checkpoint with the user (stop)

- [ ] **Step 1: Sort.** Put each log entry and observation into **small, fix now** or **big, record**, using the spec's rule: small means it makes a level JSON-only or the docs enough, doesn't touch the fight or arena sims, the scenes' drawing or the engine rules, and takes about half a day or less. Merge duplicates. Map each one already covered by Tasks 4–6 to that task.
- [ ] **Step 2: Present** the list in chat: each item in one line with its severity and the task it maps to, or "new". **Stop and wait** for the user to confirm or move items.
- [ ] **Step 3: Amend this plan.** For each confirmed small item that Tasks 4–6 don't cover, add it as a subtask of Task 7 (7a, 7b and so on), in this plan's task shape (files, interfaces, failing test, implementation, verification, commit). A pure-docs item instead gets a step added to Task 6. Commit the amended plan as `docs: add triage fixes to the format-test plan`.

### Task 4: v0.5 fields, automatic discovery and unlisted levels

**Files:**
- Modify: `src/game/contracts.ts`, `src/game/validateLevel.ts`, `src/app/levels.ts`, `src/app/App.tsx`
- Test: `tests/validateLevel.test.ts`, `tests/levelChoice.test.ts`, `tests/difficulty.test.ts` (only where it reads `LEVEL_SOURCES`), `e2e/levelSelect.spec.ts`
- Create: `tests/fixtures/unlisted-v0.5.json` (a minimal valid v0.5 level with `"listed": false`, id `unlisted-v0.5`, scene `printer`, one action phase that resolves). It lives in fixtures, not `content/levels/`.

**Interfaces:**
- Produces in `contracts.ts`:
  - `interface LevelLabels { device?: string; delivered?: string; status?: Partial<Record<Outcome, string>> }`
  - On `LevelDefinition`: `listed?: boolean` (v0.5; absent means listed) and `labels?: LevelLabels` (v0.5)
  - `function isListed(level: LevelDefinition): boolean` (returns `level.listed !== false`)
- Produces in `levels.ts`:
  - `LEVEL_SOURCES: Readonly<Record<string, unknown>>`, built from `import.meta.glob('../../content/levels/*.json', { eager: true, import: 'default' })` and keyed by file basename. Key order: `DEFAULT_LEVEL_ID` first, then the rest alphabetically.
  - `listLevels(includeId?: string): LevelDefinition[]`: the listed levels that load, in key order, plus `includeId`'s level at the end when it loads and is unlisted.
  - `pickerLevels(listed: readonly LevelDefinition[], open: LevelDefinition): LevelDefinition[]`: a pure helper `listLevels` uses. It returns `listed` unchanged when `open` is listed, and appends `open` otherwise.
  - `listedLevelIds(): string[]`
  - `loadLevel` keeps its signature.
- Consumes: `initialLevelId` from `levelChoice.ts`, unchanged. `App` passes `listedLevelIds()` as `known`.

- [ ] **Step 1: Write the failing validator tests** in `tests/validateLevel.test.ts`, in a `describe('v0.5')` block:
  - `accepts listed and labels in a 0.5 file`: the shipped level with `schemaVersion: '0.5'`, `listed: false`, and `labels: { device: '复印机状态', delivered: '复印成功', status: { perfect: '复印完成' } }` → ok, and the value carries both fields as given.
  - `rejects listed and labels in a 0.4 file`: the same fields at `'0.4'` → codes include `unknown-field` at paths `listed` and `labels`.
  - `listed must be a boolean`: `listed: 'no'` → `invalid-type` at `listed`, message `应为布尔值，实际为 string。`.
  - `labels rejects unknown keys and empty strings`: `labels: { colour: 'x' }` → `unknown-field` at `labels.colour`; `labels: { device: '' }` → `invalid-value` at `labels.device`; `labels: { status: { win: 'x' } }` → `unknown-field` at `labels.status.win`.
  - `a 0.5 file without the new fields keeps them absent`: shipped at `'0.5'` → `'listed' in value` and `'labels' in value` are both false.
  - Update the existing assertion that the shipped level is `'0.4'` only if it now fails. It shouldn't, because the file is unchanged.
- [ ] **Step 2: Run** `npx vitest run tests/validateLevel.test.ts`. Expected: the new tests FAIL.
- [ ] **Step 3: Implement** in `validateLevel.ts`: `LEVEL_KEYS_V05 = [...LEVEL_KEYS_V04, 'listed', 'labels']`, `LABEL_KEYS = ['device','delivered','status']`, `readBoolean` and `readLabels(c, raw, path): LevelLabels | undefined`. Status keys are checked against `OUTCOMES`, and each value is a non-empty string via the existing string checks. Pick the key list by `atLeast(schemaVersion, '0.5')`, and add the two fields to the frozen value only when present. Update the module doc comment (v0.5 line) and the version list in `contracts.ts` with a `v0.5:` entry in its header comment.
- [ ] **Step 4: Run** the validator tests. Expected: PASS.
- [ ] **Step 5: Write the failing discovery tests** in `tests/levelChoice.test.ts`:
  - `discovers every file in content/levels`: `Object.keys(LEVEL_SOURCES)` equals the basenames of `fs.readdirSync('content/levels')` filtered to `.json`, with the default first and the rest sorted.
  - `every level file passes the checker and is named after its id`: for each key, `loadLevel(key).ok` is true, using `it.each` so a failure names the file.
  - `listLevels shows listed levels only, default first`: its ids equal `listedLevelIds()`, and the first is `DEFAULT_LEVEL_ID`. Replace the old `toEqual(Object.keys(LEVEL_SOURCES))` assertion.
  - `pickerLevels appends an open unlisted level`: with the validated fixture from `tests/fixtures/unlisted-v0.5.json` as `open` → the result is `[...listed, fixture]`; with a listed level as `open`, the result equals `listed`.
  - `listLevels ignores an id that fails to load`: `listLevels('does-not-exist')` equals `listLevels()`. (A broken file inside `content/levels/` is caught by the per-file test above, which names it.)
  - `initialLevelId ignores a stored unlisted level`: `initialLevelId('', 'unlisted-v0.5', listedLevelIds(), DEFAULT_LEVEL_ID)` → `DEFAULT_LEVEL_ID`.
- [ ] **Step 6: Run** `npx vitest run tests/levelChoice.test.ts`. Expected: FAIL.
- [ ] **Step 7: Implement** the `levels.ts` changes listed under Interfaces. In `App.tsx`: use `listedLevelIds()` in `startingLevelId`, and `const levels = useMemo(() => listLevels(levelId), [levelId])`. Fix any other `Object.keys(LEVEL_SOURCES)` user found by grep that means "listed" rather than "all".
- [ ] **Step 8: Run** `npm test`. Expected: all PASS.
- [ ] **Step 9: Picker e2e.** The unlisted case can only be exercised in the browser once a real unlisted level exists, so it waits for Task 8. Here, keep `lists both levels…` in `e2e/levelSelect.spec.ts` asserting exactly two radios, and run `npx playwright test e2e/levelSelect.spec.ts` after `npm run build:app`. Expected: PASS.
- [ ] **Step 10: Commit** `feat: v0.5 listed/labels fields and levels found from content/levels`.

### Task 5: `labels` replace the scene's wording

**Files:**
- Modify: `src/ui/copy.ts`, `src/ui/GameShell.tsx`
- Test: create `tests/sceneCopy.test.ts`

**Interfaces:**
- Produces: `sceneCopy(sceneId: string, labels?: LevelLabels): SceneCopy`. Same `SceneCopy` shape. `fallback` always comes from the scene.
- Consumes: `LevelLabels` (Task 4)

- [ ] **Step 1: Write the failing tests** in `tests/sceneCopy.test.ts`:
  - `no labels gives the scene's wording`: `sceneCopy('printer')` deep-equals today's printer entry (`device: '打印机状态'`, `delivered: '打印成功'`).
  - `labels replace device, delivered and status`: `sceneCopy('printer', { device: '复印机状态', delivered: '复印成功', status: { perfect: 'A', normal: 'B', failure: 'C' } })` → those values, with `fallback: '打印机示意'`.
  - `sceneCopy falls back field by field`: `sceneCopy('vending', { delivered: '取到了' })` → `delivered: '取到了'`, `device: '售货机状态'`, and `status` equal to the vending status. `sceneCopy('vending', { status: { normal: 'X' } })` → `status.normal: 'X'` with perfect and failure from vending.
- [ ] **Step 2: Run** `npx vitest run tests/sceneCopy.test.ts`. Expected: FAIL on the labels cases.
- [ ] **Step 3: Implement** the merge in `sceneCopy`, and call `sceneCopy(level.sceneId, level.labels)` in `GameShell.tsx:268`. `SceneHost` keeps `sceneCopy(sceneId).fallback`.
- [ ] **Step 4: Run** `npm test`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: a level's labels replace its scene's machine wording`.

### Task 6: Author guide and architecture update

**Files:**
- Create: `docs/LEVELS.md` (Chinese)
- Modify: `docs/ARCHITECTURE.md` (title line to `协议 v0.1–v0.5`, a `### v0.5 增量字段` section, a link to `LEVELS.md` at the top of `## 内容协议`, and a row in `## 改动边界`: 新关卡（复用现有场景与战斗）→ 只需 `content/levels/<id>.json`), `README.md` (one line pointing level authors to `docs/LEVELS.md`)
- Test: create `tests/levelsGuide.test.ts`

**Interfaces:**
- Consumes: `ALL_FIGHT_IDS`, `HARD_VARIANTS` (`fightCatalog.ts`), `SCENE_CATALOG`, `INTRO_ARTS`, `SKILL_TYPES`, `SUPPORTED_SCHEMA_VERSIONS`

- [ ] **Step 1: Write the failing test** `tests/levelsGuide.test.ts`, `the author guide lists everything a level can name`: read `docs/LEVELS.md` and assert it contains, as `` `code` `` spans, every normal fight ID (every entry of `ALL_FIGHT_IDS` that isn't a value of `HARD_VARIANTS`), every scene ID, every cue of every scene, every `INTRO_ARTS` entry, every `SKILL_TYPES` entry, the latest schema version, and `npm run check-level`. On failure it lists the missing names.
- [ ] **Step 2: Run** `npx vitest run tests/levelsGuide.test.ts`. Expected: FAIL (file missing).
- [ ] **Step 3: Write `docs/LEVELS.md`** with these sections, in this order:
  1. What a level can and can't do (it reuses existing scenes and fights; new ones need code, see ARCHITECTURE's 改动边界).
  2. A minimal working v0.5 level (one action phase that resolves) that passes `check-level`. Run it to prove it.
  3. Every field with its type, required or optional, and the version it was added in.
  4. Scenes and their cues, with what each cue shows.
  5. Fights: ID, which scene they belong with, a one-line description, warm-up or boss, and whether hard mode has a harder version.
  6. Skill types, and how branching via `onFail` works.
  7. Intro art.
  8. How to check a file, add it, and open it by link (`?level=<id>`). Unlisted levels.
  9. Common checker errors and what they mean.
  Triage additions:
  - In section 5, for every fight, its fixed on-screen text: `copy.briefing`, `copy.progress` (health-bar label) and its stage titles, with the note that a level can't change them.
  - In section 4, each scene's title-card portrait and its sign (printer: none; vending: 「冰镇饮料」), and its default result wording (`device`, `delivered`, `status`) that `labels` can replace.
  - In `ARCHITECTURE.md`, update the `GameEvent`/`HitKind` sample to the current union. The guide test also asserts that every fight's `copy.briefing` appears in `docs/LEVELS.md`.
- [ ] **Step 4: Verify the example.** Save section 2's JSON to the scratchpad and run `npm run check-level -- <path>`. Expected: `通过：…`. Then run the guide test. Expected: PASS.
- [ ] **Step 5: Commit** `docs: author guide for writing levels, ARCHITECTURE v0.5`.

### Task 7: Triage fixes

Triage (approved 2026-12-09) confirmed three code fixes, plus two doc fixes that were added to Task 6 Step 3 (each fight's fixed on-screen text, and the stale `GameEvent`/`HitKind` sample in `ARCHITECTURE.md`).

#### 7a: `check-level` summarises a passing level

**Files:** Modify `src/app/checkLevel.ts`. Test: `tests/checkLevel.test.ts`.
**Interfaces:** Consumes `getFight` (`src/game/fights.ts`) and `getArenaFight` (`src/game/arenaFights.ts`). `CheckReport` is unchanged.

- [ ] **Step 1: Write the failing tests:**
  - `summarises each phase with its cue and fight`: for vending, the lines contain `- pay（吞币）cue=pay 战斗 vending-pay` (and the same shape for `change` and `boss`).
  - `marks branches`: for the fixture `tests/fixtures/printer-v0.2.json`, some line starts with `- ` and contains `分支：`, and names both of the targets a skill action can lead to.
  - `prints the fixed text each fight shows`: the lines contain `  战斗说明：` followed by `getArenaFight('vending-pay')!.copy.briefing`, a line `  血条：` containing `要回货款`, and a line `  形态：` containing `扣款成功`.
- [ ] **Step 2: Run** `npx vitest run tests/checkLevel.test.ts`. Expected: the new tests FAIL.
- [ ] **Step 3: Implement.** After the 通过 line, write one line per phase: `- <id>（<title>）cue=<cue>`, then ` 战斗 <fight id>` for fight phases or ` 行动 <n> 个` for action phases. When a phase has more than one distinct target, add ` 分支：<target list>`, where a target is a phase id or `结算`. Under each fight phase add the indented lines `  战斗说明：<copy.briefing>`, `  血条：<copy.progress>`, `  形态：<stage titles joined by 、>`, and `  （以上文字属于战斗本身，关卡 JSON 改不了）`.
- [ ] **Step 4: Run** the tests. Expected: PASS. Then `npm run check-level`. Expected: both levels print their summaries.
- [ ] **Step 5: Commit** `feat: check-level summarises phases, branches and each fight's fixed text`.

#### 7b: vending result screen says 拔掉电源, not 打断更新

**Files:** Modify `src/ui/runStats.ts`, `src/ui/copy.ts`, `src/ui/ResultPanel.tsx`. Test: `tests/runStats.test.ts`, `tests/resultPanel.test.ts`.
**Interfaces:** `RunStats` gains `unplugs: number` (arena plug pulls). `interrupts` keeps counting only lane-fight interrupts. Adds `UI.statUnplugs(n)` → `拔掉电源 ×${n}`.

- [ ] **Step 1: Write the failing tests:**
  - `arena interrupts count as unplugs`: `addArenaFrame` with an `interrupt` event → `unplugs === 1`, `interrupts === 0`.
  - `the result panel shows 拔掉电源 for unplugs`: rendered with `unplugs: 2, interrupts: 0` → it contains `拔掉电源 ×2` and not `打断更新`.
- [ ] **Step 2: Run** `npx vitest run tests/runStats.test.ts tests/resultPanel.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the counting change, the copy entry and the panel line (shown when `unplugs > 0`, in the same `result__moves` paragraph).
- [ ] **Step 4: Run** `npm test`. Expected: PASS.
- [ ] **Step 5: Commit** `fix: vending result screen counts pulled plugs, not printer updates`.

#### 7c: the hard-version rule applies to listed levels only

**Files:** Modify `tests/difficulty.test.ts`.

- [ ] **Step 1: Change the test.** `every listed level's boss fight has a hard version…` iterates over `listedLevelIds()` instead of `Object.keys(LEVEL_SOURCES)`. Add `a level whose boss has no hard version still loads`: the fixture `tests/fixtures/unlisted-v0.5.json`, which has no fight, validates, and `hasHardVariant` is false for all its phases.
- [ ] **Step 2: Run** `npx vitest run tests/difficulty.test.ts`. Expected: PASS. This is a test-scope change, so there's nothing to see fail first: the rule now matches what the game does, since GameShell already hides hard mode when `hasHardVariant` is false.
- [ ] **Step 3: Commit** `test: hard-version rule covers listed levels only`.

### Task 8: The third level

**Files:**
- Create: `content/levels/<id>.json` (the author's final draft, with only the allowed changes), `e2e/formatTest.spec.ts`, `tests/formatTestLevel.test.ts`

**Interfaces:**
- Consumes: `loadLevel`, `listedLevelIds`, `createInitialState`/`transition` (`src/game/engine.ts`), `isListed`

- [ ] **Step 1: Apply the allowed changes** to the author's last draft, and note each one in the scratchpad results folder for the report:
  - `schemaVersion: "0.5"` and `listed: false`.
  - `labels` if the story renames the machine. Write the wording from the author's own story text.
  - Fixes for anything `check-level` reports.
- [ ] **Step 2: Run** `npm run check-level`. Expected: all three files `通过`.
- [ ] **Step 3: Write `tests/formatTestLevel.test.ts`:**
  - `is unlisted but loads by id`: `loadLevel('<id>').ok`, `isListed(level) === false`, and `listedLevelIds()` doesn't contain it.
  - `reaches all three endings`: a scripted run per ending through `transition`, using `ACT` with `skill` where required, `FIGHT_WON` for fight phases, and `HIT` to spend patience. Perfect needs zero cost, normal needs some cost and a win, and failure needs patience down to 0. The routes come from the level's own graph and are written out per ending in the test.
- [ ] **Step 4: Run** `npx vitest run tests/formatTestLevel.test.ts`. Expected: PASS.
- [ ] **Step 5: Write `e2e/formatTest.spec.ts`** (with `./?render=simple&fx=0`):
  - `opens by link`: `?level=<id>` shows its title as the h1, and its tagline if it has an intro.
  - `the picker shows it only while it is open`: on the plain page there are 2 radios, without it. On `?level=<id>` there are 3, the last is checked and is this level, and ArrowLeft moves to a listed level. After picking a listed level and reloading the plain page, the picker has 2 radios.
  - `starts and plays its first phase`: enter the game (skip the intro if present) and assert the first phase's title.
  - `its labels replace the machine wording` (only if the level sets `labels`): the device section's accessible name is `labels.device`.
- [ ] **Step 6: Run** `npm run build:app` and then `npx playwright test e2e/formatTest.spec.ts e2e/levelSelect.spec.ts`. Expected: PASS.
- [ ] **Step 7: Commit** `feat: third level from the format test (link-only)`.

### Task 9: Report and roadmap

**Files:**
- Create: `docs/FORMAT-TEST.md` (Chinese)
- Modify: `docs/ROADMAP.md`

- [ ] **Step 1: Write `docs/FORMAT-TEST.md`:**
  - 方法: the kit contents, the rules, the number of checker rounds.
  - 作者遇到的问题: the log, summarised, with a count per severity.
  - 分类: small vs big, with the user's changes from Task 3 noted.
  - 已修复: each fix with its commit.
  - 留待以后: the big gaps, each with a rough size and what it would unlock.
  - 我对关卡的改动: from Task 8 Step 1.
  - 结论: one paragraph on whether outsiders can write levels today and the single change that would help most.
  - It links the level (`?level=<id>` on the live site) and `docs/LEVELS.md`.
- [ ] **Step 2: Update `docs/ROADMAP.md`:**
  - Add a section `## 迭代 8：格式测试（JSON-only 第三关）` with ticked items for: the check command, v0.5 fields, automatic discovery, the guide, the level and the report.
  - Rewrite `## 后续` to point at the report's big gaps.
  - Mention the format test in the status line at the top.
- [ ] **Step 3: Commit** `docs: format test report and roadmap iteration 8`.

### Task 10: Full verification

- [ ] **Step 1: Run** `npm run check`. Expected: typecheck clean, all Vitest pass, build succeeds.
- [ ] **Step 2: Run** `npm run test:e2e` in the background (long). Expected: all Playwright tests pass.
- [ ] **Step 3: Check** `git status` is clean, the scratchpad kit isn't in the repo, and no temporary registry line remains (`git grep -n "<id>" src` finds nothing).
