# Design: battle themes, generated in code

Date: 2026-12-10 · Branch: `feat/battle-music` · Status: draft for approval

## Intent

Each boss gets its own battle theme for a more immersive fight. The user asked for it, and asked that the music be generated in code. Today the game has no music. During a fight there is only a low synthesised drone, `sfx.setHum` in `src/ui/audio.ts`. Every sound effect is already synthesised with the Web Audio API, with no audio files.

This comes before boss #3 (the self-checkout). Its theme then becomes one task in that plan, reusing this engine.

## Goals

- **One theme per machine,** each with its own character:
  - **printer:** mechanical and stuttery, built on paper-feed rhythms and a toner-hiss hi-hat;
  - **vending machine:** arcade-like chiptune with coin-blip accents;
  - **self-checkout:** added in its own plan, with scanner beeps as the melody over a store-music groove gone wrong.
- **It follows the fight:**
  - warm-ups play a stripped-down version (drums and bass);
  - the boss fight plays more, and each boss stage adds a layer;
  - hard mode plays a little faster.
- **It never hides the gameplay sounds.** The music sits well under the sound effects and dips briefly under warning sounds.
- **It stays smooth on a phone** while the 3D arena runs.
- **Generated in code:** no audio files, and no new dependency.

## Non-goals

- Music on the title screen, in menus, in the story phases or on the result screen. Those stay quiet, as today.
- A separate music volume or on/off switch. The existing 声音 toggle covers sound effects and music together (see Calls).
- Melodies that change as they play. The loops repeat exactly.

## Anti-goals (a failure even if it works)

- The music masks a warning sound, or makes the fight harder to read.
- It stutters, clicks at the loop point, or drifts out of sync between layers.
- It plays when sound is off, or in browser tests (`?sfx=0`).
- It's tiring: a loop so short or so loud that players turn the sound off.

## Approaches considered

1. **Pre-render the loops when a fight's briefing opens** (chosen by the user). Each layer is rendered with an `OfflineAudioContext` into a clip of a few bars. During the fight the clips play as synced loops on the audio thread, and layers fade in and out. Main-thread load can't make it stutter. The cost is a short render, roughly 0.1–0.3 s on a phone, while the player reads the briefing.
2. **A live note scheduler** on the main thread, like the sound effects. It needs no setup, but notes can arrive late when a phone is busy with 3D.
3. **A library (Tone.js).** Ready-made, but about 150 KB more to download, and the project's first audio dependency.

## Design

### Parts

- **Themes are pure data** (`src/ui/music/themes.ts`). Each theme has:
  - a tempo;
  - a key;
  - a loop of 8 bars, so repeats are less tiring;
  - per layer, a pattern of notes or hits.

  The layers are drums, bass, chords, lead and a final-stage extra.
- **Sequencing is a pure function** (`src/ui/music/sequence.ts`). `notesFor(theme, layer, bpm)` returns the timed notes of one loop, and `layersFor(situation)` says which layers play. Both are unit-tested without audio.
- **Rendering** (`src/ui/music/render.ts`) turns one layer into an `AudioBuffer` with an `OfflineAudioContext`. It uses simple synth voices:
  - kick, snare and hi-hat from noise and oscillators;
  - a filtered saw bass;
  - square and triangle leads;
  - soft pad chords.

  The loop length is exact to the sample, so the loop point is seamless.
- **The player** (`src/ui/music/music.ts`) is a singleton beside `sfx`, sharing its `AudioContext` and on/off state. It:
  - prepares the buffers for a machine and tempo, cached for the page's lifetime;
  - starts every layer at the same instant, looping;
  - fades layers with the fight;
  - stops with a short fade.

### Which theme, which layers

- **Theme by fight:** the lane fights play the printer theme, and arena fights play the vending theme. Once boss #3 exists, its fights play the checkout theme.
- **Layers:**

  | Situation | Layers |
  | --- | --- |
  | Warm-up | drums, bass |
  | Boss, stage 1 | + chords |
  | Boss, stage 2 | + lead |
  | Final stage | + extra, with a brighter filter |

- **Hard mode** renders the same theme at 1.08× tempo.

### When it plays

- **Rendering** starts when a fight's briefing opens, and only if sound is on. The fight never waits for it. If the clips aren't ready when the fight starts, the existing drone plays until the music fades in.
- **Playback** starts when the fight starts. It replaces the drone during fights, and the drone stays as the fallback.
- **It stops** with a 0.3 s fade on pause, win, loss, restart and leaving the fight. Resuming starts again from the top of the loop.
- **Turning sound off** stops it. Turning sound on during a fight starts it.

### Mix

- The music has its own gain under the master, set clearly below the sound effects.
- Each warning sound (`telegraph`, `toner-warn`, and the arena's warning cues) briefly dips the music by about 6 dB for about 0.4 s, so warnings always cut through.

### Testing

- **Unit tests (Vitest), on the pure parts:**
  - every note of every layer falls inside the loop;
  - loop lengths match the tempo exactly;
  - each machine has its own theme, and the themes differ;
  - `layersFor` matches the table above;
  - fights map to their theme;
  - hard mode uses 1.08× tempo.
- **Browser tests (Playwright):** with sound on and the page probe (`?probe=1`), starting a fight reports that the music plays the right theme and layers. Pausing stops it, and the boss's stage 2 adds the lead. With `?sfx=0`, nothing is rendered or played.
- **By ear, by the user:** the themes are a matter of taste, so the user listens and gives feedback before merging.

## Left to the builder

- The notes themselves, the exact tempos and keys, and the synth voice settings, within each theme's character.
- The exact gains and dip amount, by ear, within the mix rules above.
- How to share code with `audio.ts`, such as the `AudioContext`, the noise buffer and the on/off state.

## Calls I made (for the user to check)

- One 声音 toggle for both music and effects. No separate music switch, to keep the menus as they are.
- No music outside fights.
- Hard mode is 1.08× faster.
- An 8-bar loop.
- The music replaces the low drone during fights, and the drone stays as the fallback.
