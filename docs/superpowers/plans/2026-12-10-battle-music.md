# Battle Themes in Code — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give the printer and the vending machine their own battle themes. Code generates them, pre-renders them into seamless loops, and layers them with the fight.

**Architecture:** Themes are pure data, and a pure sequencer turns each layer into timed notes; both are unit-tested. A renderer turns one layer into an `AudioBuffer` with an `OfflineAudioContext`. A `music` player next to `sfx` loops all layers in sync and fades them. A hook, `useBattleMusic`, replaces the hum effect in both fight components.

**Tech Stack:** TypeScript, React 19, the Web Audio API, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-10-battle-music-design.md`

## Global Constraints

- No audio files and no new dependencies.
- **Themes:**
  - `ThemeId = 'printer' | 'vending'`;
  - lane fights play `printer`, and arena fights play `vending`;
  - each theme is an 8-bar loop.
- **Layers:**
  - `drums`, `bass`, `chords`, `lead`, `extra`;
  - a warm-up plays drums and bass;
  - boss stage 1 plays drums, bass and chords;
  - boss stage 2 adds the lead;
  - the final stage adds the extra, with a brighter filter.
- **Hard mode** (the fight is a value of `HARD_VARIANTS`) renders at **1.08×** tempo.
- **When rendering happens:**
  - it starts when a fight component mounts (the briefing), only if sound is on;
  - it is cached per `(theme, tempo)` for the page's lifetime;
  - the fight never waits for it.
- **Playback:**
  - it starts when the fight runs;
  - it stops with a **0.3 s** fade on pause, win, loss, restart and unmount;
  - resuming starts again from the top of the loop.
- **The drone** (`sfx.setHum`) plays only while the music isn't playing yet. It is the fallback.
- **The mix:** the music gain sits clearly below the sound effects. `telegraph` and `toner-warn` dip the music by about **6 dB** for about **0.4 s**.
- **On/off:** the music follows `sfx.on`. The 声音 toggle and `?sfx=0` silence it; with `?sfx=0` nothing is rendered.
- Everything else is unchanged: fight rules, sound effects, menus, and the title and result screens stay silent of music.

## Review Focus

- **Sound turned off, then on again during a fight.** It stops, then resumes with the right layers. *Tested in Task 3.*
- **Pause and resume pressed quickly, or R pressed mid-fight.** Exactly one set of layers ever plays, never two stacked. *Tested in Task 3.*
- **Leaving the fight while the render is still running.** A late render must not start music on the next screen. *Tested in Task 2 (player logic).*
- **The audio context isn't unlocked yet** (no gesture), or is suspended. Preparing is a quiet no-op, and the drone fallback behaves as today. *Tested in Task 2.*
- **A stage change during the loop.** Layers fade in at once and stay in sync, without restarting the loop. *Tested in Task 3.*

---

### Task 1: Themes and the sequencer (pure)

**Files:**
- Create: `src/ui/music/themes.ts`, `src/ui/music/sequence.ts`
- Test: `tests/music.test.ts`

**Interfaces:**
- Produces:
  - `export type ThemeId = 'printer' | 'vending'`
  - `export type Layer = 'drums' | 'bass' | 'chords' | 'lead' | 'extra'`
  - `export const LAYERS: readonly Layer[]`
  - `export interface Note { at: number; dur: number; voice: Voice; pitch: number; vel: number }`. `at` and `dur` are in beats; `pitch` is a MIDI note number, ignored by drum voices.
  - `export type Voice = 'kick' | 'snare' | 'hat' | 'bass' | 'pad' | 'square' | 'triangle' | 'blip'`
  - `export interface Theme { id: ThemeId; bpm: number; bars: 8; beatsPerBar: 4; layers: Record<Layer, readonly Note[]> }`
  - `export const THEMES: Record<ThemeId, Theme>`
  - `export function themeFor(fightId: string): ThemeId`. Uses `fightKind` from `src/game/fightCatalog.ts`: `'lane'` gives `'printer'`, and anything else gives `'vending'`.
  - `export function isHardFight(fightId: string): boolean`. True when `fightId` is a value of `HARD_VARIANTS`.
  - `export function tempoFor(theme: Theme, hard: boolean): number`, which returns `theme.bpm * (hard ? 1.08 : 1)`.
  - `export interface Situation { boss: boolean; stage: number; finalStage: boolean }`
  - `export function layersFor(s: Situation): readonly Layer[]`, following the table in Global Constraints.
  - `export function loopSeconds(bpm: number, bars = 8, beatsPerBar = 4): number`
  - `export function notesFor(theme: Theme, layer: Layer, bpm: number): { time: number; dur: number; voice: Voice; freq: number; vel: number }[]`. `time` and `dur` are in seconds and `freq` is in Hz; notes come out sorted.
- Character: the printer is mechanical and stuttery, with paper-feed rhythms and noise hats. The vending machine is arcade-like chiptune, with `blip` coin accents. Notes, keys and tempos are the builder's, between 120 and 160 bpm.

- [ ] **Step 1: Write the failing tests** in `tests/music.test.ts`:
  - `'every note of every layer lies inside the loop'`: for each theme and layer, `0 <= at` and `at + dur <= bars * beatsPerBar`;
  - `'every layer has notes and the themes differ'`, comparing the drums and lead of the two themes by deep-equal;
  - `'layersFor follows the fight'`:
    - `{boss:false, stage:0, finalStage:false}` gives `['drums','bass']`;
    - boss stage 0 gives `['drums','bass','chords']`;
    - boss stage 1 adds `'lead'`;
    - `finalStage: true` adds `'extra'`;
  - `'fights map to their theme'`: `themeFor('printer-boss')` is `'printer'`; `themeFor('vending-pay')` and `themeFor('vending-boss-hard')` are `'vending'`;
  - `'hard fights are 1.08× faster'`: `isHardFight('vending-boss-hard')` is true and `isHardFight('vending-boss')` false; `tempoFor(t, true)` is `t.bpm * 1.08`;
  - `'notesFor converts beats to seconds at the given tempo'`: a note at beat 4 at 120 bpm sits at 2 s; `loopSeconds(120)` is 16.
- [ ] **Step 2: Run `npx vitest run tests/music.test.ts`.** Expected: it fails, because the modules don't exist.
- [ ] **Step 3: Write `themes.ts` (the two themes, `themeFor`, `isHardFight`, `tempoFor`) and `sequence.ts` (`layersFor`, `loopSeconds`, `notesFor`).**
- [ ] **Step 4: Run `npx vitest run tests/music.test.ts`.** Expected: pass.
- [ ] **Step 5: Commit.** `feat: battle themes as data, with a pure sequencer`

### Task 2: The renderer and the music player

**Files:**
- Create: `src/ui/music/render.ts`, `src/ui/music/music.ts`
- Modify: `src/ui/audio.ts`. Expose the context and the on/off state to the player, and make `play` call `music.duck()` for `telegraph` and `toner-warn`.
- Test: `tests/musicPlayer.test.ts`

**Interfaces:**
- Consumes: Task 1.
- Produces:
  - `export async function renderLayer(theme: Theme, layer: Layer, bpm: number, sampleRate: number): Promise<AudioBuffer>` in `render.ts`. It creates `new OfflineAudioContext(2, Math.round(loopSeconds(bpm) * sampleRate), sampleRate)`, so the length is exact to the sample. It synthesises each note with its voice and lets any note that runs past the end wrap round to the start, so the loop point stays seamless.
  - `class Music`, exported as the singleton `music` from `music.ts`:
    - `prepare(theme: ThemeId, hard: boolean): void` starts rendering all five layers unless they're cached or sound is off. It never throws.
    - `play(theme: ThemeId, hard: boolean, situation: Situation): void` starts the cached layers together if they're ready, or remembers the request until they are, and sets the layer gains.
    - `setSituation(situation: Situation): void` fades layers in and out within 0.3 s, without restarting.
    - `stop(): void` fades everything over 0.3 s, then stops and disconnects the sources, and forgets any pending play request.
    - `duck(): void` dips the music bus about 6 dB for about 0.4 s.
    - `get playing(): boolean`.
  - A pure helper for the decision logic, `export function nextAction(st: PlayerState, ev: PlayerEvent): PlayerState`, so it can be tested without audio. The states are `idle`, `waiting` (play was requested but the render isn't ready), `playing` and `stopped`. The events are `play`, `ready`, `stop` and `soundOff`.
  - With `?probe=1`, the player publishes `window.__musicProbe = { theme, hard, layers, playing }` on every change.
- The drone: `music` tells `sfx` through `sfx.setMusicPlaying(boolean)`. While it is true, `setHum` keeps the drone silent.

- [ ] **Step 1: Write the failing tests** in `tests/musicPlayer.test.ts`, on `nextAction`:
  - `'a play request waits for the render, then plays'`: `idle` + `play` → `waiting`, then `ready` → `playing`;
  - `'a render that finishes after stop never plays'`: `waiting` + `stop` → `stopped`, then `ready` → `stopped`;
  - `'sound off stops and forgets the request'`;
  - `'play while playing does not start a second set'`: it stays `playing`, and the action says reuse.
- [ ] **Step 2: Run `npx vitest run tests/musicPlayer.test.ts`.** Expected: it fails.
- [ ] **Step 3: Implement `nextAction`, `renderLayer`, `Music` and the `audio.ts` changes.**
- [ ] **Step 4: Run `npm run check`.** Expected: pass.
- [ ] **Step 5: Commit.** `feat: pre-rendered battle music player with ducking`

### Task 3: Music in the fights

**Files:**
- Create: `src/ui/music/useBattleMusic.ts`, `e2e/music.spec.ts`
- Modify: `src/ui/ArenaFight.tsx` and `src/ui/FightArena.tsx`. In each, replace the hum effect with the hook; the hum stays inside the hook as the fallback.

**Interfaces:**
- Consumes: Tasks 1–2.
- Produces: `export function useBattleMusic(args: { fightId: string; isBoss: boolean; stage: number; stageCount: number; running: boolean }): void`. It:
  - calls `music.prepare(themeFor(fightId), isHardFight(fightId))` on mount;
  - calls `music.play(...)` when `running` turns true;
  - calls `music.setSituation(...)` when the stage changes;
  - calls `music.stop()` when `running` turns false and on unmount;
  - keeps the hum as `sfx.setHum(isBoss ? 2 : 1)` while running;
  - when sound is turned back on during a fight, calls `music.play` again (it subscribes through `useSoundOn`).

  `Situation` = `{ boss: isBoss, stage, finalStage: isBoss && stage === stageCount - 1 }`.

- [ ] **Step 1: Write the failing browser tests** in `e2e/music.spec.ts`. They use `?probe=1` with sound on: no `sfx=0`, and a click unlocks the audio.
  - `'a warm-up plays its theme with drums and bass'`: open the printer level, start the first fight, then wait until `window.__musicProbe` has `playing: true`, `theme: 'printer'` and `layers: ['drums','bass']`.
  - `'pausing stops the music and resuming starts it once'`: press Esc, then expect `playing: false`; resume and expect `playing: true`. Press Esc and resume twice quickly, and the probe shows one set of layers.
  - `'the vending boss adds the lead in its second stage'`: in Boss practice on `?level=vending-machine`, under the fake clock with the bot, wait for stage 2, then expect `layers` to contain `'lead'`.
  - `'turning sound off stops it, turning it on resumes it'`: use the pause menu's sound toggle.
  - `'with ?sfx=0 nothing plays'`: the probe never reports `playing: true`.
- [ ] **Step 2: Run `npm run build:app`, then `npx playwright test e2e/music.spec.ts`.** Expected: it fails.
- [ ] **Step 3: Implement the hook and wire it into both fight components.**
- [ ] **Step 4: Run `npx playwright test e2e/music.spec.ts e2e/arena.spec.ts e2e/fight*.spec.ts e2e/hardMode.spec.ts`.** Expected: all pass.
- [ ] **Step 5: Commit.** `feat: battle themes play in every fight`

### Task 4: Listening pass, docs, and verification

**Files:**
- Modify: `docs/ROADMAP.md` (section 「迭代 9：战斗音乐」 and the status line), `docs/ARCHITECTURE.md` (an audio section: the themes, the render, the player, the mix), and `README.md` (one line in Chinese and English)

- [ ] **Step 1: Ask the user to listen.** Use `npm run dev`, then each level's warm-up and boss. Adjust notes, tempo and the mix from their feedback, and commit each round as `tune: …`.
- [ ] **Step 2: Write the docs.**
- [ ] **Step 3: Run `npm run check`, then `npm run test:e2e` in the background, with nothing else using the CPU.** Expected: all pass.
- [ ] **Step 4: Commit.** `docs: iteration 9, battle music`
