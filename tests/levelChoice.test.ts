import { readdirSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LEVEL_STORAGE_KEY, initialLevelId, rememberLevel, searchWithLevel } from '../src/app/levelChoice';
import { DEFAULT_LEVEL_ID, LEVEL_SOURCES, listLevels, listedLevelIds, loadLevel, parseLevelSource, pickerLevels } from '../src/app/levels';
import { validateLevel } from '../src/game/validateLevel';
import { SCENE_CATALOG } from '../src/scenes/catalog';
import unlistedJson from './fixtures/unlisted-v0.5.json';

const KNOWN = ['printer-from-hell', 'vending-machine'];

describe('initialLevelId', () => {
  it('opens the default level on a first visit', () => {
    expect(initialLevelId('', null, KNOWN, 'printer-from-hell')).toBe('printer-from-hell');
  });

  it('reopens the level picked last time', () => {
    expect(initialLevelId('?fx=0', 'vending-machine', KNOWN, 'printer-from-hell')).toBe('vending-machine');
  });

  it('lets a ?level link win over the remembered level', () => {
    expect(initialLevelId('?level=printer-from-hell', 'vending-machine', KNOWN, 'printer-from-hell')).toBe(
      'printer-from-hell',
    );
  });

  it('passes an unknown ?level through, so the configuration error still shows', () => {
    expect(initialLevelId('?level=missing-level', null, KNOWN, 'printer-from-hell')).toBe('missing-level');
  });

  it('ignores a remembered level that no longer exists', () => {
    expect(initialLevelId('', 'retired-level', KNOWN, 'printer-from-hell')).toBe('printer-from-hell');
  });
});

describe('searchWithLevel', () => {
  it('adds the level to an empty query', () => {
    expect(searchWithLevel('', 'vending-machine')).toBe('?level=vending-machine');
  });

  it('replaces the level and keeps the other parameters in order', () => {
    expect(searchWithLevel('?seed=7&level=printer-from-hell&fx=0', 'vending-machine')).toBe(
      '?seed=7&level=vending-machine&fx=0',
    );
  });
});

function unlistedFixture() {
  const r = validateLevel(structuredClone(unlistedJson), SCENE_CATALOG);
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return r.value;
}

describe('level discovery', () => {
  const files = readdirSync('content/levels')
    .filter((n) => n.endsWith('.json'))
    .map((n) => n.slice(0, -'.json'.length));

  it('discovers every file in content/levels, default first, the rest sorted', () => {
    const rest = files.filter((id) => id !== DEFAULT_LEVEL_ID).sort();
    expect(Object.keys(LEVEL_SOURCES)).toEqual([DEFAULT_LEVEL_ID, ...rest]);
  });

  it.each(files)('%s passes the checker and is named after its id', (id) => {
    const r = loadLevel(id);
    expect(r.ok ? 'ok' : r.errors).toBe('ok');
  });
});

describe('listLevels', () => {
  it('shows listed levels only, default first, printer then vending machine', () => {
    const levels = listLevels();
    expect(levels.map((l) => l.id)).toEqual(listedLevelIds());
    expect(levels[0]?.id).toBe(DEFAULT_LEVEL_ID);
    expect(levels.slice(0, 2).map((l) => l.title)).toEqual(['地狱打印机', '吞币售货机']);
    expect(levels.every((l) => l.listed !== false)).toBe(true);
  });

  it('ignores an id that fails to load', () => {
    expect(listLevels('does-not-exist').map((l) => l.id)).toEqual(listLevels().map((l) => l.id));
  });

  it('pickerLevels appends an open unlisted level', () => {
    const listed = listLevels();
    const open = unlistedFixture();
    expect(pickerLevels(listed, open)).toEqual([...listed, open]);
    expect(pickerLevels(listed, listed[1]!)).toEqual(listed);
  });

  it('initialLevelId ignores a stored unlisted level', () => {
    expect(initialLevelId('', 'unlisted-v0.5', listedLevelIds(), DEFAULT_LEVEL_ID)).toBe(DEFAULT_LEVEL_ID);
  });
});

describe('a level file that is not valid JSON (review #1)', () => {
  it('fails on its own, naming its file, instead of breaking every level', () => {
    const r = parseLevelSource('half-written', '{ "id": ');
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.errors[0]!.message).toContain('content/levels/half-written.json');
      expect(r.errors[0]!.path).toBe('');
    }
  });

  it('parses a valid source like loadLevel does', () => {
    const r = parseLevelSource('unlisted-v0.5', JSON.stringify(unlistedJson));
    expect(r.ok).toBe(true);
  });
});

describe('rememberLevel (review #2)', () => {
  function fakeWindow() {
    const store = new Map<string, string>();
    const replaced: string[] = [];
    vi.stubGlobal('window', {
      localStorage: { setItem: (k: string, v: string) => store.set(k, v), getItem: (k: string) => store.get(k) ?? null },
      location: { href: 'http://localhost/?render=simple' },
      history: { state: null, replaceState: (_s: unknown, _t: string, url: URL) => replaced.push(String(url)) },
    });
    return { store, replaced };
  }
  afterEach(() => vi.unstubAllGlobals());

  it('stores a listed level and puts it in the address bar', () => {
    const { store, replaced } = fakeWindow();
    rememberLevel('vending-machine', true);
    expect(store.get(LEVEL_STORAGE_KEY)).toBe('vending-machine');
    expect(replaced.at(-1)).toContain('level=vending-machine');
  });

  it('keeps the last listed pick when an unlisted level is chosen, but still updates the address', () => {
    const { store, replaced } = fakeWindow();
    rememberLevel('vending-machine', true);
    rememberLevel('morning-coffee', false);
    expect(store.get(LEVEL_STORAGE_KEY)).toBe('vending-machine');
    expect(replaced.at(-1)).toContain('level=morning-coffee');
  });
});
