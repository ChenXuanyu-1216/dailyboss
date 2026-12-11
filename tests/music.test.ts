import { describe, expect, it } from 'vitest';
import { layersFor, loopSeconds, notesFor } from '../src/ui/music/sequence';
import { isHardFight, LAYERS, tempoFor, themeFor, THEMES, type Theme } from '../src/ui/music/themes';

// Battle themes are data and the sequencer is pure, so the music's structure is tested without
// any audio (docs/superpowers/specs/2026-12-10-battle-music-design.md).

const themes = Object.values(THEMES);

describe('battle themes', () => {
  it('every note of every layer lies inside the loop', () => {
    for (const theme of themes) {
      const beats = theme.bars * theme.beatsPerBar;
      for (const layer of LAYERS) {
        for (const n of theme.layers[layer]) {
          expect(n.at, `${theme.id}/${layer}`).toBeGreaterThanOrEqual(0);
          expect(n.dur, `${theme.id}/${layer}`).toBeGreaterThan(0);
          expect(n.at + n.dur, `${theme.id}/${layer}`).toBeLessThanOrEqual(beats);
        }
      }
    }
  });

  it('every layer has notes and the themes differ', () => {
    for (const theme of themes) {
      expect(theme.bars).toBe(8);
      for (const layer of LAYERS) expect(theme.layers[layer].length, `${theme.id}/${layer}`).toBeGreaterThan(0);
    }
    expect(THEMES.printer.layers.drums).not.toEqual(THEMES.vending.layers.drums);
    expect(THEMES.printer.layers.lead).not.toEqual(THEMES.vending.layers.lead);
    expect(THEMES.printer.bpm).not.toBe(THEMES.vending.bpm);
  });

  it('tempos stay between 120 and 160 bpm', () => {
    for (const theme of themes) {
      expect(theme.bpm).toBeGreaterThanOrEqual(120);
      expect(theme.bpm).toBeLessThanOrEqual(160);
    }
  });

  it('layersFor follows the fight', () => {
    expect(layersFor({ boss: false, stage: 0, finalStage: false })).toEqual(['drums', 'bass']);
    expect(layersFor({ boss: true, stage: 0, finalStage: false })).toEqual(['drums', 'bass', 'chords']);
    expect(layersFor({ boss: true, stage: 1, finalStage: false })).toEqual(['drums', 'bass', 'chords', 'lead']);
    expect(layersFor({ boss: true, stage: 2, finalStage: true })).toEqual(['drums', 'bass', 'chords', 'lead', 'extra']);
  });

  it('fights map to their theme', () => {
    expect(themeFor('printer-offline')).toBe('printer');
    expect(themeFor('printer-boss-hard')).toBe('printer');
    expect(themeFor('vending-pay')).toBe('vending');
    expect(themeFor('vending-boss-hard')).toBe('vending');
  });

  it('hard fights are 1.08× faster', () => {
    expect(isHardFight('vending-boss-hard')).toBe(true);
    expect(isHardFight('printer-boss-hard')).toBe(true);
    expect(isHardFight('vending-boss')).toBe(false);
    const t: Theme = THEMES.printer;
    expect(tempoFor(t, true)).toBeCloseTo(t.bpm * 1.08, 10);
    expect(tempoFor(t, false)).toBe(t.bpm);
  });

  it('notesFor converts beats to seconds at the given tempo', () => {
    expect(loopSeconds(120)).toBe(16);
    const theme: Theme = {
      ...THEMES.printer,
      layers: { ...THEMES.printer.layers, bass: [{ at: 4, dur: 1, voice: 'bass', pitch: 69, vel: 0.5 }] },
    };
    const [n] = notesFor(theme, 'bass', 120);
    expect(n!.time).toBe(2);
    expect(n!.dur).toBe(0.5);
    expect(n!.freq).toBeCloseTo(440, 6);
    const all = notesFor(THEMES.vending, 'drums', THEMES.vending.bpm);
    expect(all.map((x) => x.time)).toEqual([...all.map((x) => x.time)].sort((a, b) => a - b));
  });
});
