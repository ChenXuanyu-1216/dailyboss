import { describe, expect, it } from 'vitest';
import {
  FIGHT_RULES,
  NO_INPUT,
  createFight,
  stepFight,
  type FightDefinition,
  type FightEvent,
  type FightInput,
  type FightState,
  type MoveSpec,
} from '../src/game/fight';
import { FIGHTS, FIGHT_IDS, getFight } from '../src/game/fights';
import {
  FRAME_MS,
  chaosPolicy,
  idlePolicy,
  mashPolicy,
  runFight,
  skilledPolicy,
  turtlePolicy,
  type Policy,
} from './fightBot';

/** A one-stage fight that repeats `cycle`, for checking single rules in isolation. */
function testFight(cycle: MoveSpec[], over: Partial<FightDefinition> = {}): FightDefinition {
  return {
    id: 'test',
    maxHp: 3,
    introMs: 100,
    stageIntroMs: 0,
    abilities: ['dodge', 'block', 'pull', 'reset'],
    newAbilities: [],
    stun: { windowMs: 1000, damage: 2 },
    stages: [{ title: 's', atHp: 3, gapMs: 100, cycle }],
    copy: { briefing: 'b', weakPoint: 'w', charge: 'c', progress: 'p' },
    ...over,
  };
}

/** Steps `ms` of fight time in 16 ms frames with a fixed input; commands go into the first frame only. */
function run(def: FightDefinition, s: FightState, ms: number, input: Partial<FightInput> = {}) {
  const events: FightEvent[] = [];
  let first = true;
  for (let t = 0; t < ms; t += FRAME_MS) {
    const r = stepFight(def, s, { ...NO_INPUT, ...input, commands: first ? (input.commands ?? []) : [] }, FRAME_MS);
    first = false;
    s = r.state;
    events.push(...r.events);
  }
  return { s, events, types: events.map((e) => e.type) };
}

const PAPER: MoveSpec = { kind: 'paper', shots: ['aimed'], intervalMs: 0, telegraphMs: 500, travelMs: 300 };
const TONER: MoveSpec = { kind: 'toner', telegraphMs: 500, activeMs: 400 };
const JAM: MoveSpec = { kind: 'jam', windowMs: 1000, lane: 'away' };
const WAIT: MoveSpec = { kind: 'wait', ms: 10_000 };

describe('fight rules', () => {
  it('is pure and deterministic: same seed and inputs give the same state', () => {
    const def = FIGHTS['printer-boss']!;
    const a = runFight(def, 42, skilledPolicy());
    const b = runFight(def, 42, skilledPolicy());
    expect(a).toEqual(b);
    const s = createFight(def, 1);
    const copy = structuredClone(s);
    stepFight(def, s, { commands: ['left', 'pull'], block: true, reset: false }, 500);
    expect(s).toEqual(copy);
  });

  it('a paper shot hits whoever stands in its lane at impact, and only them', () => {
    const def = testFight([PAPER, WAIT]);
    const stay = run(def, createFight(def, 1), 1000);
    expect(stay.types).toContain('hit');
    expect(stay.s.hits).toBe(1);

    let s = run(def, createFight(def, 1), 300).s; // telegraph showing in the player's lane
    expect(s.papers.map((p) => p.lane)).toEqual([1]);
    const moved = run(def, s, 700, { commands: ['left'] });
    expect(moved.s.lane).toBe(0);
    expect(moved.types).toEqual(['dodge']);
  });

  it('reports one outcome for the first boss pair (seed 1)', () => {
    const def = FIGHTS['printer-boss']!;
    let s = createFight(def, 1);
    while (s.t < 4790) s = stepFight(def, s, NO_INPUT, 10).state;
    expect(s.papers).toHaveLength(2);
    const occupied = s.papers.map((paper) => paper.lane);
    const safeLane = [0, 1, 2].find((lane) => !occupied.includes(lane))!;
    for (const lane of occupied) {
      expect(stepFight(def, { ...s, lane }, NO_INPUT, 10).events).toEqual([{ type: 'hit', attack: 'paper' }]);
    }
    expect(stepFight(def, { ...s, lane: safeLane }, NO_INPUT, 10).events).toEqual([{ type: 'dodge' }]);
  });

  it('toner cannot be dodged, only blocked for the whole spray', () => {
    const def = testFight([TONER, WAIT]);
    const s0 = run(def, createFight(def, 1), 200).s;
    expect(run(def, s0, 1000, { commands: ['left'] }).types).toContain('hit');
    expect(run(def, s0, 1000, { block: true }).types).toEqual(['block']);

    // Letting go halfway through the spray is a hit.
    const half = run(def, s0, 600, { block: true }).s;
    expect(run(def, half, 400).types).toContain('hit');
  });

  it('blocking roots the player in place', () => {
    const def = testFight([WAIT]);
    const { s } = run(def, createFight(def, 1), 100, { block: true, commands: ['left'] });
    expect(s.lane).toBe(1);
    expect(s.blocking).toBe(true);
  });

  it('pull damages only while the weak point is out in your lane; a whiff locks pull', () => {
    const def = testFight([JAM, WAIT]);
    let s = run(def, createFight(def, 1), 150).s;
    const exposed = s.exposure!;
    expect(exposed.lane).not.toBe(s.lane); // 'away' never opens under the player

    // Wrong lane: whiff, then pull is locked even in the right lane.
    const whiff = run(def, s, 32, { commands: ['pull'] });
    expect(whiff.types).toEqual(['whiff']);
    const toLane = exposed.lane < s.lane ? 'left' : 'right';
    const locked = run(def, whiff.s, 32, { commands: [toLane] });
    const stillLocked = run(def, locked.s, 32, { commands: ['pull'] });
    expect(stillLocked.s.hp).toBe(3);

    // After the lock, in the right lane: damage.
    s = run(def, stillLocked.s, FIGHT_RULES.whiffLockMs).s;
    const hit = run(def, s, 32, { commands: ['pull'] });
    expect(hit.events).toContainEqual({ type: 'damage', amount: 1, stun: false });
    expect(hit.s.hp).toBe(2);
    expect(hit.s.exposure).toBeNull();
  });

  it('the weak point retracts if nobody pulls it', () => {
    const def = testFight([JAM, WAIT]);
    expect(run(def, createFight(def, 1), 1300).types).toContain('window-missed');
  });

  it('a finished charge heals; a reset channel interrupts it and exposes a stun weak point', () => {
    const UPDATE: MoveSpec = { kind: 'update', chargeMs: 2000, heal: 2, parallel: false };
    const def = testFight([UPDATE, WAIT]);
    const hurt = { ...createFight(def, 1), hp: 1 };

    expect(run(def, hurt, 2300).s.hp).toBe(3);

    const charging = run(def, hurt, 300).s;
    expect(charging.charge).not.toBeNull();
    const reset = run(def, charging, FIGHT_RULES.channelMs + 50, { reset: true });
    expect(reset.types).toContain('interrupt');
    expect(reset.s.charge).toBeNull();
    expect(reset.s.exposure).toMatchObject({ stun: true, damage: 2 });
    expect(reset.s.resetReadyAt).toBeGreaterThan(reset.s.t);
  });

  it("a charge never heals past the current stage's starting HP", () => {
    const UPDATE: MoveSpec = { kind: 'update', chargeMs: 1000, heal: 3, parallel: false };
    const def = testFight([UPDATE, WAIT], {
      maxHp: 6,
      stages: [
        { title: 'a', atHp: 6, gapMs: 100, cycle: [WAIT] },
        { title: 'b', atHp: 3, gapMs: 100, cycle: [UPDATE, WAIT] },
      ],
    });
    const s = { ...createFight(def, 1), hp: 2, stage: 1 };
    const r = run(def, s, 1400);
    expect(r.events).toContainEqual({ type: 'heal', amount: 1 });
    expect(r.s.hp).toBe(3);
    expect(run(def, { ...s, hp: 3 }, 1400).events).toContainEqual({ type: 'heal', amount: 0 });
  });

  it('letting go of reset early cancels the channel; a hit interrupts it too', () => {
    const UPDATE: MoveSpec = { kind: 'update', chargeMs: 5000, heal: 0, parallel: true };
    const def = testFight([UPDATE, PAPER, WAIT]);
    const s = run(def, createFight(def, 1), 150).s;
    const partial = run(def, s, FIGHT_RULES.channelMs / 2, { reset: true }).s;
    expect(partial.channelFrom).not.toBeNull();
    expect(run(def, partial, 32).s.channelFrom).toBeNull();

    // Channel started while a sheet is already falling into this lane: the hit lands first,
    // cancels the channel, and the charge goes on. (Paper spawns at 200 ms, lands at 1000 ms.)
    const late = run(def, s, 250).s;
    expect(late.papers).toHaveLength(1);
    const hit = run(def, late, 800, { reset: true });
    expect(hit.types).toContain('hit');
    expect(hit.types).not.toContain('interrupt');
  });

  it('a reset with nothing to interrupt is wasted and goes on cooldown', () => {
    const def = testFight([WAIT]);
    const r = run(def, createFight(def, 1), FIGHT_RULES.channelMs + 50, { reset: true });
    expect(r.types).toEqual(['reset-wasted']);
    expect(r.s.resetReadyAt).toBeGreaterThan(r.s.t);
  });

  it('a hit grants a short invulnerability', () => {
    const def = testFight([{ kind: 'paper', shots: ['aimed', 'aimed'], intervalMs: 200, telegraphMs: 400, travelMs: 200 }, WAIT]);
    const r = run(def, createFight(def, 1), 1500);
    expect(r.s.hits).toBe(1);
  });

  it('abilities a fight does not allow ignore their input', () => {
    const def = testFight([TONER, WAIT], { abilities: ['dodge', 'pull'] });
    const r = run(def, run(def, createFight(def, 1), 200).s, 1000, { block: true });
    expect(r.types).toContain('hit');
  });

  it('stages advance with HP and never go back', () => {
    const def = FIGHTS['printer-boss']!;
    const s = { ...createFight(def, 1), hp: 9, exposure: { lane: 1, from: 0, until: 5000, damage: 1, stun: false } };
    const r = run(def, s, 32, { commands: ['pull'] });
    expect(r.events).toContainEqual({ type: 'stage', stage: 1 });
    expect(r.s.stageBannerUntil).toBeGreaterThan(r.s.t);
  });

  it('reaching 0 HP wins and clears the arena; a won fight ignores further steps', () => {
    const def = testFight([JAM, WAIT], { maxHp: 1, stages: [{ title: 's', atHp: 1, gapMs: 100, cycle: [JAM, WAIT] }] });
    const s = { ...createFight(def, 1), exposure: { lane: 1, from: 0, until: 5000, damage: 1, stun: false } };
    const r = run(def, s, 32, { commands: ['pull'] });
    expect(r.types).toContain('won');
    expect(r.s.won).toBe(true);
    expect(stepFight(def, r.s, { commands: ['pull'], block: false, reset: false }, 1000).events).toEqual([]);
  });
});

describe('mastery: precise defence and heavy pulls (iteration 5)', () => {
  const COUNTER = { perfectMs: 220, windowMs: 700, damage: 1 };
  // Paper: spawns at 200 (intro 100 + first step), launches at 700, lands at 1000.
  const mastery = (cycle: MoveSpec[], over: Partial<FightDefinition> = {}) =>
    testFight(cycle, { counter: COUNTER, heavyPull: true, ...over });

  it('a last-moment dodge opens a counter in your lane; an early dodge does not', () => {
    const def = mastery([PAPER, WAIT]);
    const atSpawn = run(def, createFight(def, 1), 300).s;
    const impactAt = atSpawn.papers[0]!.impactAt;

    const early = run(def, atSpawn, impactAt - atSpawn.t + 50, { commands: ['left'] });
    expect(early.types).toEqual(['dodge']);
    expect(early.s.exposure).toBeNull();

    const waited = run(def, atSpawn, impactAt - atSpawn.t - 120).s;
    const late = run(def, waited, 200, { commands: ['left'] });
    expect(late.types).toEqual(['dodge', 'perfect']);
    expect(late.events).toContainEqual({ type: 'perfect', defense: 'dodge', opened: true });
    expect(late.s.exposure).toMatchObject({ lane: 0, counter: true, damage: 1 });
    expect(run(def, late.s, 32, { commands: ['pull'] }).events).toContainEqual({
      type: 'damage',
      amount: 1,
      stun: false,
      counter: true,
    });
  });

  it('a last-moment block opens a counter; holding block from the warning does not', () => {
    const def = mastery([TONER, WAIT]);
    const s0 = run(def, createFight(def, 1), 200).s; // warning since ~100, sprays at ~600
    const early = run(def, s0, 1000, { block: true });
    expect(early.types).toEqual(['block']);

    const waited = run(def, s0, s0.toner!.activeAt - s0.t - 150).s;
    const late = run(def, waited, 900, { block: true });
    expect(late.events).toContainEqual({ type: 'perfect', defense: 'block', opened: true });
    expect(late.s.exposure).toMatchObject({ counter: true, lane: late.s.lane });
  });

  it('a counter brings the next jam forward: that jam is skipped, so total openings stay the same', () => {
    const def = mastery([PAPER, JAM, WAIT]);
    const atSpawn = run(def, createFight(def, 1), 300).s;
    const waited = run(def, atSpawn, atSpawn.papers[0]!.impactAt - atSpawn.t - 100).s;
    const countered = run(def, waited, 1500, { commands: ['left'] });
    expect(countered.types).toContain('perfect');
    // The counter retracts unpulled after 700 ms, and no jam opens in its place.
    expect(countered.types.filter((t) => t === 'window-missed')).toHaveLength(1);
    expect(countered.s.exposure).toBeNull();
    expect(countered.s.jamCredit).toBe(0);
  });

  it('only one counter per attack round', () => {
    const TWO: MoveSpec = { kind: 'paper', shots: ['aimed', 'aimed'], intervalMs: 900, telegraphMs: 500, travelMs: 300 };
    const def = mastery([TWO, WAIT]);
    let s = createFight(def, 1);
    const perfects: FightEvent[] = [];
    // Dodge each sheet ~100 ms before it lands.
    while (s.t < 3000) {
      const mine = s.papers.find((p) => p.lane === s.lane && p.impactAt - s.t <= 100);
      const input: FightInput = mine ? { ...NO_INPUT, commands: [s.lane === 0 ? 'right' : 'left'] } : NO_INPUT;
      const r = stepFight(def, s, input, FRAME_MS);
      perfects.push(...r.events.filter((e) => e.type === 'perfect'));
      s = r.state;
    }
    expect(perfects.map((e) => e.type === 'perfect' && e.opened)).toEqual([true, false]);
  });

  it('pull lands on release: a quick tap deals normal damage, holding 700 ms deals +1', () => {
    const def = mastery([JAM, WAIT]);
    const s = run(def, createFight(def, 1), 150).s;
    const lane = s.exposure!.lane;
    const there = { ...s, lane };

    const quick = run(def, there, 32, { commands: ['pull'], pull: false });
    expect(quick.events).toContainEqual({ type: 'damage', amount: 1, stun: false });

    const gripping = run(def, there, 300, { commands: ['pull'], pull: true });
    expect(gripping.types).toEqual(['grip']);
    expect(gripping.s.hp).toBe(3);
    expect(run(def, gripping.s, 32, { commands: ['left'], pull: true }).s.lane).toBe(lane); // rooted
    const heavy = run(def, gripping.s, FIGHT_RULES.heavyPullMs, { pull: true });
    expect(heavy.events).toContainEqual({ type: 'damage', amount: 2, stun: false, heavy: true });
  });

  it('holding on when the weak point retracts pinches the hand: a hit', () => {
    const def = mastery([{ kind: 'jam', windowMs: 400, lane: 'away' }, WAIT]);
    const s = run(def, createFight(def, 1), 150).s;
    const r = run(def, { ...s, lane: s.exposure!.lane }, 800, { commands: ['pull'], pull: true });
    expect(r.events).toContainEqual({ type: 'hit', attack: 'pinch' });
    expect(r.s.hp).toBe(3);
    expect(r.s.grip).toBeNull();
  });

  it.each([
    { remainingMs: 695, heavy: false },
    { remainingMs: 699, heavy: false },
    { remainingMs: 700, heavy: false },
    { remainingMs: 701, heavy: true },
  ])('resolves a heavy pull against expiry with $remainingMs ms left', ({ remainingMs, heavy }) => {
    const def = mastery([WAIT]);
    const s: FightState = {
      ...createFight(def, 1),
      t: 305,
      nextMoveAt: 10_000,
      exposure: { lane: 1, from: 0, until: 305 + remainingMs, damage: 1, stun: false },
    };
    const result = stepFight(def, s, { ...NO_INPUT, commands: ['pull'], pull: true }, 710);
    expect(result.state.hp).toBe(heavy ? 1 : 3);
    expect(result.state.hits).toBe(heavy ? 0 : 1);
    expect(result.events).toContainEqual(
      heavy ? { type: 'damage', amount: 2, stun: false, heavy: true } : { type: 'hit', attack: 'pinch' },
    );
    expect(result.state.grip).toBeNull();
  });

  it('raising block while gripping lands the pull as a quick pull', () => {
    const def = mastery([JAM, WAIT]);
    const s = run(def, createFight(def, 1), 150).s;
    const there = { ...s, lane: s.exposure!.lane };
    const gripping = run(def, there, 50, { commands: ['pull'], pull: true }).s;
    expect(gripping.grip).not.toBeNull();
    const blocked = run(def, gripping, 32, { pull: true, block: true });
    expect(blocked.events).toContainEqual({ type: 'damage', amount: 1, stun: false });
    expect(blocked.s.blocking).toBe(true);
  });

  it('an extra counter (hard mode) leaves the next jam in place: one more opening per round', () => {
    const def = mastery([PAPER, JAM, WAIT], { counter: { ...COUNTER, extra: true } });
    const atSpawn = run(def, createFight(def, 1), 300).s;
    const waited = run(def, atSpawn, atSpawn.papers[0]!.impactAt - atSpawn.t - 100).s;
    const countered = run(def, waited, 3000, { commands: ['left'] });
    expect(countered.types).toContain('perfect');
    // The counter and then the jam both open (and retract, unpulled): the jam waits for the
    // counter to close rather than replacing it.
    expect(countered.types.filter((t) => t === 'window-missed')).toHaveLength(2);
    expect(countered.s.jamCredit).toBe(0);
  });

  it('a paper move with thenMs lets the next move start while its sheets are in the air', () => {
    const def = testFight([{ ...PAPER, thenMs: 200 }, { ...TONER, telegraphMs: 800 }, WAIT]);
    const s = run(def, createFight(def, 1), 450).s;
    expect(s.papers).toHaveLength(1);
    expect(s.toner).not.toBeNull();
    // The toner warning starts before the sheet lands, and sprays after it.
    expect(s.toner!.warnAt).toBeLessThan(s.papers[0]!.impactAt);
    expect(s.toner!.activeAt).toBeGreaterThan(s.papers[0]!.impactAt);
    const plain = testFight([PAPER, { ...TONER, telegraphMs: 800 }, WAIT]);
    expect(run(plain, createFight(plain, 1), 450).s.toner).toBeNull();
  });

  it('fights without the mastery options keep instant pulls and give no counters', () => {
    const def = testFight([PAPER, JAM, WAIT]);
    const atSpawn = run(def, createFight(def, 1), 300).s;
    const waited = run(def, atSpawn, atSpawn.papers[0]!.impactAt - atSpawn.t - 100).s;
    expect(run(def, waited, 200, { commands: ['left'] }).types).toEqual(['dodge']);
    for (const id of ['printer-offline', 'printer-queue']) {
      expect(FIGHTS[id]!.counter).toBeUndefined();
      expect(FIGHTS[id]!.heavyPull).toBeFalsy();
    }
  });
});

describe('registered fights', () => {
  it('every fight is registered under its own id and getFight ignores prototype keys', () => {
    for (const id of FIGHT_IDS) expect(getFight(id)?.id).toBe(id);
    expect(getFight('toString')).toBeUndefined();
  });

  it('stages are ordered by HP threshold and the first starts at max HP', () => {
    for (const def of Object.values(FIGHTS)) {
      expect(def.stages[0]!.atHp).toBe(def.maxHp);
      for (let i = 1; i < def.stages.length; i++) expect(def.stages[i]!.atHp).toBeLessThan(def.stages[i - 1]!.atHp);
    }
  });
});

/**
 * Balance: the answer to "it doesn't take skill". Every fight must be winnable without a single
 * hit at human reaction speed, and every no-skill strategy must lose all 5 patience first.
 */
describe('balance (scripted players, 20 seeds each)', () => {
  const seeds = Array.from({ length: 20 }, (_, i) => i + 1);
  const PATIENCE = 5;

  for (const def of Object.values(FIGHTS)) {
    describe(def.id, () => {
      it('a careful player (350 ms reactions) wins without being hit', () => {
        for (const seed of seeds) {
          const r = runFight(def, seed, skilledPolicy(350));
          expect(r, `seed ${seed}`).toMatchObject({ won: true, hits: 0 });
        }
      });

      it('standing still loses all patience', () => {
        for (const seed of seeds) {
          const r = runFight(def, seed, idlePolicy, { maxHits: PATIENCE });
          expect(r, `seed ${seed}`).toMatchObject({ won: false, hits: PATIENCE });
        }
      });

      it('mashing pull without dodging loses all patience', () => {
        for (const seed of seeds) {
          const r = runFight(def, seed, mashPolicy, { maxHits: PATIENCE });
          expect(r.won, `seed ${seed}`).toBe(false);
        }
      });
    });
  }

  it('holding block and mashing pull never wins the queue fight or the boss', () => {
    for (const id of ['printer-queue', 'printer-boss', 'printer-boss-hard']) {
      for (const seed of seeds) {
        const r = runFight(FIGHTS[id]!, seed, turtlePolicy, { maxMs: 180_000, maxHits: PATIENCE });
        expect(r.won, `${id} seed ${seed}`).toBe(false);
      }
    }
  });

  it('mashing every key at once loses the boss fight', () => {
    for (const seed of seeds) {
      const r = runFight(FIGHTS['printer-boss']!, seed, chaosPolicy(), { maxHits: PATIENCE });
      expect(r.won, `seed ${seed}`).toBe(false);
    }
  });

  it('the boss punishes slow reactions: 900 ms reactions lose all patience', () => {
    for (const seed of seeds) {
      const r = runFight(FIGHTS['printer-boss']!, seed, skilledPolicy(900), { maxHits: PATIENCE });
      expect(r.won, `seed ${seed}`).toBe(false);
    }
  });

  it('the final form never out-heals a player who misses every reset; resetting is still faster', () => {
    // Playtest #3: the update used to heal faster than jams could deal damage, so a player who
    // could not land the reset was stuck forever. Now they win slowly, and HP never climbs back
    // above the final form's threshold.
    const def = FIGHTS['printer-boss']!;
    const finalIndex = def.stages.length - 1;
    const final = def.stages[finalIndex]!;
    const neverReset = (): Policy => {
      const base = skilledPolicy(350);
      return (s, mem) => ({ ...base(s, mem), reset: false });
    };
    for (const seed of seeds) {
      let s = { ...createFight(def, seed), hp: final.atHp, stage: finalIndex };
      const policy = neverReset();
      const mem: Record<string, number> = {};
      let peak = s.hp;
      while (!s.won && s.t < 90_000) {
        s = stepFight(def, s, policy(s, mem), FRAME_MS).state;
        peak = Math.max(peak, s.hp);
      }
      expect(peak, `seed ${seed}`).toBeLessThanOrEqual(final.atHp);
      expect(s.won, `seed ${seed}`).toBe(true);

      const withReset = runFight(def, seed, skilledPolicy(350), { maxMs: 240_000 });
      expect(withReset.won).toBe(true);
    }
    expect(runFight(def, 1, neverReset()).t).toBeGreaterThan(runFight(def, 1, skilledPolicy(350)).t);
  });

  it('mastery pays off: precise defence and heavy pulls clear the boss much faster, still without hits', () => {
    // Iteration 5 review: skilled play should change the pace. Averages over the 20 seeds.
    const def = FIGHTS['printer-boss']!;
    const avg = (policy: () => Policy) => {
      let t = 0;
      for (const seed of seeds) {
        const r = runFight(def, seed, policy());
        expect(r, `seed ${seed}`).toMatchObject({ won: true, hits: 0 });
        t += r.t;
      }
      return t / seeds.length;
    };
    const base = avg(() => skilledPolicy(350));
    const precise = avg(() => skilledPolicy(350, 110, { preciseMs: 150 }));
    const heavy = avg(() => skilledPolicy(350, 110, { heavy: true }));
    const master = avg(() => skilledPolicy(350, 110, { preciseMs: 150, heavy: true }));
    expect(precise).toBeLessThan(base * 0.8);
    expect(heavy).toBeLessThan(base * 0.9);
    expect(master).toBeLessThan(base * 0.75);
    // ...but not so much that the fight collapses.
    expect(master).toBeGreaterThan(base * 0.5);
  });

  it('heavy pulls are a gamble: holding every pull regardless gets the player hit', () => {
    const def = FIGHTS['printer-boss']!;
    let hits = 0;
    for (const seed of seeds) hits += runFight(def, seed, skilledPolicy(350, 110, { greedy: true })).hits;
    expect(hits / seeds.length).toBeGreaterThanOrEqual(1.5);
  });

  it('a flawless boss fight takes about a minute of fight time', () => {
    const r = runFight(FIGHTS['printer-boss']!, 1, skilledPolicy(250));
    expect(r.t).toBeGreaterThan(45_000);
    expect(r.t).toBeLessThan(90_000);
  });
});

/**
 * Hard mode (iteration 7): the boss's hard version is built to be beaten with every technique.
 * The generic checks above already cover it (a careful 350 ms player wins without a hit; standing
 * still, mashing and turtling lose); these pin down what makes it hard.
 */
describe('hard mode: printer-boss-hard (scripted players, 20 seeds each)', () => {
  const seeds = Array.from({ length: 20 }, (_, i) => i + 1);
  const PATIENCE = 5;
  const normal = FIGHTS['printer-boss']!;
  const hard = FIGHTS['printer-boss-hard']!;
  const runs = (def: FightDefinition, policy: () => Policy, opts: { maxMs?: number; maxHits?: number } = {}) =>
    seeds.map((seed) => runFight(def, seed, policy(), { maxHits: PATIENCE, ...opts }));
  const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
  const master = (rt = 350) => () => skilledPolicy(rt, 110, { preciseMs: 120, heavy: true });

  it('is registered as a hard variant of the boss and keeps its techniques, with extra counters', () => {
    expect(hard.counter).toMatchObject({ extra: true });
    expect(hard.heavyPull).toBe(true);
    expect(hard.maxHp).toBeGreaterThan(normal.maxHp);
  });

  it('the techniques carry it: precise defence and heavy pulls clear it far faster, still without hits', () => {
    const base = runs(hard, () => skilledPolicy(350));
    const skilled = runs(hard, master());
    for (const r of [...base, ...skilled]) expect(r).toMatchObject({ won: true, hits: 0 });
    expect(avg(skilled.map((r) => r.t))).toBeLessThan(avg(base.map((r) => r.t)) * 0.7);
    // A flawless, skilled hard fight still lasts about as long as the normal boss.
    expect(avg(skilled.map((r) => r.t))).toBeGreaterThan(30_000);
    expect(avg(skilled.map((r) => r.t))).toBeLessThan(60_000);
  });

  it('the update must be interrupted: a player who never resets stalls in the final form', () => {
    const final = hard.stages[hard.stages.length - 1]!;
    for (const policy of [() => skilledPolicy(350), master()]) {
      for (const seed of seeds.slice(0, 8)) {
        const base = policy();
        let s = createFight(hard, seed);
        const mem: Record<string, number> = {};
        while (!s.won && s.t < 150_000) s = stepFight(hard, s, { ...base(s, mem), reset: false }, FRAME_MS).state;
        expect(s.won, `seed ${seed}`).toBe(false);
        expect(s.stage).toBe(hard.stages.length - 1);
        expect(s.hp).toBeLessThanOrEqual(final.atHp);
      }
    }
  });

  it('it is harder than the normal boss at the same reactions', () => {
    for (const rt of [450, 550]) {
      const n = avg(runs(normal, () => skilledPolicy(rt)).map((r) => r.hits));
      const h = avg(runs(hard, () => skilledPolicy(rt)).map((r) => r.hits));
      expect(h, `${rt} ms`).toBeGreaterThan(n);
    }
    // The normal boss forgives 650 ms reactions; the hard one mostly does not.
    expect(runs(normal, () => skilledPolicy(650)).every((r) => r.won)).toBe(true);
    expect(runs(hard, () => skilledPolicy(650)).filter((r) => r.won).length).toBeLessThanOrEqual(12);
    for (const r of runs(hard, () => skilledPolicy(750))) expect(r.won).toBe(false);
  });

  it('mashing every key at once loses', () => {
    for (const r of runs(hard, () => chaosPolicy())) expect(r.won).toBe(false);
  });
});
