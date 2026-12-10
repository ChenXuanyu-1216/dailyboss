import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { UI } from '../src/ui/copy';
import { MASH } from '../src/ui/skills';
import { describe, expect, it } from 'vitest';
import { getArenaFight } from '../src/game/arenaFights';
import { INTRO_ARTS, SKILL_TYPES, SUPPORTED_SCHEMA_VERSIONS } from '../src/game/contracts';
import { ALL_FIGHT_IDS, HARD_VARIANTS } from '../src/game/fightCatalog';
import { getFight } from '../src/game/fights';
import { SCENE_CATALOG } from '../src/scenes/catalog';
import { getPhaseIntensity } from '../src/game/engine';
import { validateLevel } from '../src/game/validateLevel';

// docs/LEVELS.md is what an outside author works from (the format test showed the code is not
// theirs to read). It must name everything a level file can refer to, and each fight's fixed text.

const GUIDE = 'docs/LEVELS.md';
const NORMAL_FIGHTS = ALL_FIGHT_IDS.filter((id) => !Object.values(HARD_VARIANTS).includes(id));

describe('the author guide', () => {
  it('lists everything a level can name', () => {
    const text = existsSync(GUIDE) ? readFileSync(GUIDE, 'utf8') : '';
    const names = [
      ...NORMAL_FIGHTS,
      ...Object.keys(SCENE_CATALOG),
      ...Object.values(SCENE_CATALOG).flatMap((s) => s.cues),
      ...INTRO_ARTS,
      ...SKILL_TYPES,
      SUPPORTED_SCHEMA_VERSIONS.at(-1)!,
      'npm run check-level',
    ];
    expect(names.filter((n) => !text.includes(`\`${n}\``))).toEqual([]);
  });

  it("quotes each fight's fixed on-screen text", () => {
    const text = existsSync(GUIDE) ? readFileSync(GUIDE, 'utf8') : '';
    const missing = NORMAL_FIGHTS.flatMap((id) => {
      const f = getFight(id) ?? getArenaFight(id);
      return [f!.copy.briefing, f!.copy.progress, ...f!.stages.map((s) => s.title)]
        .filter((s) => !text.includes(s))
        .map((s) => `${id}: ${s}`);
    });
    expect(missing).toEqual([]);
  });
});

describe('round 2 findings', () => {
  const text = () => readFileSync(GUIDE, 'utf8');

  it('says the level title is the name the opponent is shown with', () => {
    expect(text()).toContain('关卡的 `title` 就是对手的名字');
  });

  it("quotes the skill panels' fixed text", () => {
    const fixed = [
      UI.skillTimingTitle,
      UI.skillTimingHint,
      UI.skillTimingButton,
      UI.skillMashTitle,
      UI.skillMashHint(MASH.taps, MASH.windowMs / 1000),
      UI.skillMashButton,
      UI.skillMashProgress,
      UI.skillCancel,
      UI.skillSuccess,
      UI.skillFail,
    ];
    expect(fixed.filter((s) => !text().includes(s))).toEqual([]);
  });

  it('links only the live address that works', () => {
    const docs = ['README.md', ...readdirSync('docs').filter((f) => f.endsWith('.md')).map((f) => `docs/${f}`)];
    expect(docs.filter((f) => readFileSync(f, 'utf8').includes('chenxuanyuf1.github.io'))).toEqual([]);
  });
});

describe("the guide's minimal example (review #3)", () => {
  it('is a valid level that opens calm, not as a boss round', () => {
    const text = readFileSync(GUIDE, 'utf8');
    const json = text.match(/## 2\.[\s\S]*?```json\r?\n([\s\S]*?)```/)![1]!;
    const r = validateLevel(JSON.parse(json), SCENE_CATALOG);
    if (!r.ok) throw new Error(JSON.stringify(r.errors));
    expect(getPhaseIntensity(r.value, r.value.initialPhaseId)).toBe('calm');
  });
});
