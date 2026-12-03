/**
 * Real-time boss fight simulation (protocol v0.3 `fight` phases).
 *
 * Pure and deterministic: `stepFight(def, state, input, dtMs)` returns the next state and the
 * events that happened during the step. No timers, no Math.random, no rendering. The presentation
 * layer owns the clock (performance.now() deltas) and the input devices; randomness comes from a
 * seeded generator carried in the state, so a seed plus an input log replays a fight exactly.
 *
 * The rules engine (engine.ts) never sees this state. It only receives the fight's consequences:
 * one HIT event per hit taken (costs patience) and FIGHT_WON when the boss's HP reaches 0.
 *
 * The player has four abilities, each the only good answer to one thing the printer does:
 * - dodge (move between 3 lanes): paper shots land in the lane that glowed;
 * - block (hold): toner spray covers every lane, it cannot be dodged;
 * - pull (press): the only way to deal damage, and only while paper sticks out of *your* lane;
 *   pulling at nothing leaves the hand stuck for a moment;
 * - reset (hold to channel): interrupts the "installing update" charge, which otherwise heals the
 *   printer; an interrupt stuns it and exposes a big weak point.
 * Blocking and channelling both root the player in place, so neither can be held "just in case".
 *
 * Mastery (iteration 5, opt-in per fight): a fight with `counter` rewards a *precise* defence -
 * stepping out of a lane in the last moment before the sheet lands, or raising the block just
 * before the toner fires - with a short counter opening in the player's own lane, so skilled play
 * speeds the fight up. A fight with `heavyPull` lets the player hold pull: let go early for the
 * safe pull, or keep holding for extra damage while rooted, and get pinched if the weak point
 * retracts first.
 */

export const LANE_COUNT = 3;

export type AbilityId = 'dodge' | 'block' | 'pull' | 'reset';
export const ABILITY_IDS: readonly AbilityId[] = ['dodge', 'block', 'pull', 'reset'];

/** What hit the player. The engine records it; the UI describes it. */
export type AttackKind = 'paper' | 'toner' | 'pinch';
export const ATTACK_KINDS: readonly AttackKind[] = ['paper', 'toner', 'pinch'];

/** Discrete inputs, applied at the start of the step in which they arrive. */
export type FightCommand = 'left' | 'right' | 'pull';

export interface FightInput {
  commands: readonly FightCommand[];
  /** Block key currently held. */
  block: boolean;
  /** Reset key currently held (channelling). */
  reset: boolean;
  /**
   * Pull key currently held. Only matters in fights with `heavyPull`: a pull lands when the key
   * is let go (or when the heavy pull completes). Omitted = released, so a bare `pull` command
   * is a quick pull.
   */
  pull?: boolean;
}

export const NO_INPUT: FightInput = { commands: [], block: false, reset: false };

/** Player-side rules shared by every fight. */
export const FIGHT_RULES = {
  /** Hold reset this long to finish the channel. */
  channelMs: 700,
  /** After a finished channel (useful or not), reset is unavailable for this long. */
  resetCooldownMs: 2500,
  /** Pulling when nothing is exposed in your lane locks pull for this long. */
  whiffLockMs: 600,
  /** After taking a hit, further hits are ignored for this long. */
  invulnerableMs: 1000,
  /** After a successful pull the printer recovers this fast at most before its next move. */
  recoverMs: 500,
  /** Internal step size; checks are evaluated at least this often regardless of frame rate. */
  substepMs: 10,
  /** Holding pull this long turns it into a heavy pull (fights with `heavyPull`). */
  heavyPullMs: 700,
  /** Extra damage of a heavy pull. */
  heavyBonus: 1,
} as const;

/** One shot of a paper move: aimed at the player's lane, or a pair (player's lane + one other). */
export type Shot = 'aimed' | 'pair';

export type MoveSpec =
  /**
   * `thenMs` (hard mode): the next move starts this long after this one does, without the stage's
   * gap, so the sheets are still in the air when it comes (dodge first, then block the toner).
   */
  | { kind: 'paper'; shots: readonly Shot[]; intervalMs: number; telegraphMs: number; travelMs: number; thenMs?: number }
  | { kind: 'toner'; telegraphMs: number; activeMs: number }
  | { kind: 'jam'; windowMs: number; lane: 'any' | 'away'; damage?: number }
  | { kind: 'update'; chargeMs: number; heal: number; parallel: boolean }
  | { kind: 'wait'; ms: number };

export interface FightStage {
  title: string;
  /** The stage starts once HP is at or below this value. The first stage uses maxHp. */
  atHp: number;
  /** Pause after every move. */
  gapMs: number;
  /** Moves, repeated in order. */
  cycle: readonly MoveSpec[];
}

export interface FightDefinition {
  id: string;
  maxHp: number;
  /** Time from the fight starting to the printer's first move. */
  introMs: number;
  /** Pause shown between stages. */
  stageIntroMs: number;
  /** Abilities this fight allows; others ignore their input and are shown as unavailable. */
  abilities: readonly AbilityId[];
  /** Abilities this fight introduces (highlighted in the briefing). */
  newAbilities: readonly AbilityId[];
  /** Weak point exposed after a reset interrupts a charge. */
  stun: { windowMs: number; damage: number };
  /**
   * Precise defence brings the next jam forward: a counter weak point opens at once in the
   * player's lane, and the next scheduled jam is skipped. At most once per attack round (one pass
   * through the stage's cycle), so the fight's damage is unchanged; only its pace speeds up. `perfectMs`: how close to the impact (dodge) or to the spray (block) counts as precise.
   * `extra` (hard mode): the counter is a bonus opening and the next jam still comes, so precise
   * defence adds damage instead of only bringing it forward.
   */
  counter?: { perfectMs: number; windowMs: number; damage: number; extra?: boolean };
  /** Pull can be held for a heavy pull (see FIGHT_RULES.heavyPullMs). */
  heavyPull?: boolean;
  stages: readonly FightStage[];
  /** Fight-specific wording for the arena. */
  copy: {
    /** One-line briefing shown before the fight starts. */
    briefing: string;
    /** What sticks out when the printer is vulnerable. */
    weakPoint: string;
    /** What the printer is charging. */
    charge: string;
    /** Label for the fight's progress (the boss bar covers HP in the boss fight). */
    progress: string;
  };
}

export interface Paper {
  id: number;
  lane: number;
  /** Lane starts glowing. */
  spawnAt: number;
  /** Sheet leaves the printer. */
  launchAt: number;
  /** Sheet reaches the player row; hits whoever is in the lane. */
  impactAt: number;
  /** Attack round that fired it (counters are granted once per round). */
  round: number;
}

interface PendingShot {
  at: number;
  round: number;
  shot: Shot;
  telegraphMs: number;
  travelMs: number;
}

export interface Toner {
  warnAt: number;
  activeAt: number;
  endAt: number;
  hit: boolean;
  round: number;
}

export interface Exposure {
  lane: number;
  from: number;
  until: number;
  damage: number;
  /** Opened by an interrupt (bigger and longer) rather than a jam move. */
  stun: boolean;
  /** Opened by a precise defence. */
  counter?: boolean;
}

/** A held pull on the weak point in the player's lane. */
export interface Grip {
  from: number;
}

export interface Charge {
  from: number;
  until: number;
  heal: number;
}

export interface FightState {
  /** Fight time in ms (already scaled by the presentation layer, e.g. for assist mode). */
  t: number;
  hp: number;
  stage: number;
  cycleIndex: number;
  nextMoveAt: number;
  /** Seed of the next random draw. */
  rng: number;
  lane: number;
  blocking: boolean;
  /** When the current reset channel started, or null. */
  channelFrom: number | null;
  resetReadyAt: number;
  pullReadyAt: number;
  invulnerableUntil: number;
  pending: PendingShot[];
  papers: Paper[];
  toner: Toner | null;
  exposure: Exposure | null;
  charge: Charge | null;
  /** A stage banner is showing until this time; the printer holds its next move. */
  stageBannerUntil: number;
  hits: number;
  won: boolean;
  nextId: number;
  /** When the player arrived in the current lane, and the lane they came from. */
  laneSince: number;
  prevLane: number;
  /** When the current block started, or null when not blocking. */
  blockFrom: number | null;
  grip: Grip | null;
  /** Attack rounds started so far: one per pass through the stage's cycle. */
  round: number;
  /** Last round that granted a counter. */
  counterRound: number;
  /** A counter already paid for the next jam: that jam is skipped (the opening came early). */
  jamCredit: number;
}

export type FightEvent =
  | { type: 'hit'; attack: AttackKind }
  | { type: 'dodge' }
  | { type: 'block' }
  | { type: 'damage'; amount: number; stun: boolean; heavy?: true; counter?: true }
  | { type: 'grip' }
  | { type: 'perfect'; defense: 'dodge' | 'block'; opened: boolean }
  | { type: 'whiff' }
  | { type: 'interrupt' }
  | { type: 'reset-wasted' }
  | { type: 'heal'; amount: number }
  | { type: 'window-missed' }
  | { type: 'stage'; stage: number }
  | { type: 'won' };

// ---------------------------------------------------------------------------
// Seeded randomness (mulberry32)
// ---------------------------------------------------------------------------

function draw(s: FightState): number {
  const a = (s.rng + 0x6d2b79f5) | 0;
  s.rng = a;
  let t = Math.imul(a ^ (a >>> 15), 1 | a);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

function randomLane(s: FightState, exclude?: number): number {
  if (exclude === undefined) return Math.floor(draw(s) * LANE_COUNT);
  const pick = Math.floor(draw(s) * (LANE_COUNT - 1));
  return pick >= exclude ? pick + 1 : pick;
}

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

export function createFight(def: FightDefinition, seed: number): FightState {
  return {
    t: 0,
    hp: def.maxHp,
    stage: 0,
    cycleIndex: 0,
    nextMoveAt: def.introMs,
    rng: seed | 0,
    lane: Math.floor(LANE_COUNT / 2),
    blocking: false,
    channelFrom: null,
    resetReadyAt: 0,
    pullReadyAt: 0,
    invulnerableUntil: 0,
    pending: [],
    papers: [],
    toner: null,
    exposure: null,
    charge: null,
    stageBannerUntil: 0,
    hits: 0,
    won: false,
    nextId: 1,
    laneSince: 0,
    prevLane: Math.floor(LANE_COUNT / 2),
    blockFrom: null,
    grip: null,
    round: 0,
    counterRound: 0,
    jamCredit: 0,
  };
}

function clone(s: FightState): FightState {
  return {
    ...s,
    pending: s.pending.slice(),
    papers: s.papers.slice(),
    toner: s.toner && { ...s.toner },
    exposure: s.exposure && { ...s.exposure },
    charge: s.charge && { ...s.charge },
    grip: s.grip && { ...s.grip },
  };
}

export function canUse(def: FightDefinition, ability: AbilityId): boolean {
  return def.abilities.includes(ability);
}

/** HP as a fraction of max, in [0, 1]. */
export function fightHealth(def: FightDefinition, s: FightState): number {
  return Math.min(1, Math.max(0, s.hp / def.maxHp));
}

/** Heavy-pull progress in [0, 1], or null when not gripping. */
export function gripProgress(s: FightState): number | null {
  if (s.grip === null) return null;
  return Math.min(1, (s.t - s.grip.from) / FIGHT_RULES.heavyPullMs);
}

/** Channel progress in [0, 1], or null when not channelling. */
export function channelProgress(s: FightState): number | null {
  if (s.channelFrom === null) return null;
  return Math.min(1, (s.t - s.channelFrom) / FIGHT_RULES.channelMs);
}

// ---------------------------------------------------------------------------
// Step
// ---------------------------------------------------------------------------

export function stepFight(
  def: FightDefinition,
  prev: FightState,
  input: FightInput,
  dtMs: number,
): { state: FightState; events: FightEvent[] } {
  const s = clone(prev);
  const events: FightEvent[] = [];
  if (s.won) return { state: s, events };

  applyHeld(def, s, input, events);
  for (const cmd of input.commands) applyCommand(def, s, cmd, events);

  let remaining = Math.max(0, dtMs);
  while (remaining > 0 && !s.won) {
    const dt = Math.min(FIGHT_RULES.substepMs, remaining);
    remaining -= dt;
    applyHeld(def, s, input, events);
    if (s.won) break;
    substep(def, s, dt, events);
  }
  return { state: s, events };
}

function applyHeld(def: FightDefinition, s: FightState, input: FightInput, events: FightEvent[]): void {
  if (s.won) return;
  // A grip lands as a quick pull when the key is let go, or when block is raised instead.
  if (s.grip && (!input.pull || (input.block && canUse(def, 'block')))) {
    releaseGrip(def, s, false, events);
    if (s.won) return;
  }
  const blocking = canUse(def, 'block') && input.block;
  if (blocking && !s.blocking) s.blockFrom = s.t;
  if (!blocking) s.blockFrom = null;
  s.blocking = blocking;
  if (s.blocking || s.grip || !input.reset || !canUse(def, 'reset')) {
    s.channelFrom = null;
  } else if (s.channelFrom === null && s.t >= s.resetReadyAt) {
    s.channelFrom = s.t;
  }
}

function rooted(s: FightState): boolean {
  return s.blocking || s.channelFrom !== null || s.grip !== null;
}

function exposedHere(s: FightState): Exposure | null {
  const e = s.exposure;
  return e && s.t >= e.from && s.t < e.until && e.lane === s.lane ? e : null;
}

/** Lands the pull on the exposed weak point (quick or heavy). */
function landPull(def: FightDefinition, s: FightState, e: Exposure, heavy: boolean, events: FightEvent[]): void {
  const amount = e.damage + (heavy ? FIGHT_RULES.heavyBonus : 0);
  s.exposure = null;
  s.grip = null;
  s.hp = Math.max(0, s.hp - amount);
  s.nextMoveAt = Math.min(s.nextMoveAt, s.t + FIGHT_RULES.recoverMs);
  events.push({
    type: 'damage',
    amount,
    stun: e.stun,
    ...(heavy ? { heavy: true as const } : {}),
    ...(e.counter ? { counter: true as const } : {}),
  });
  afterDamage(def, s, events);
}

function releaseGrip(def: FightDefinition, s: FightState, heavy: boolean, events: FightEvent[]): void {
  const e = exposedHere(s);
  s.grip = null;
  if (e) landPull(def, s, e, heavy, events);
}

function applyCommand(def: FightDefinition, s: FightState, cmd: FightCommand, events: FightEvent[]): void {
  if (cmd === 'left' || cmd === 'right') {
    if (!canUse(def, 'dodge') || rooted(s)) return;
    const lane = Math.min(LANE_COUNT - 1, Math.max(0, s.lane + (cmd === 'left' ? -1 : 1)));
    if (lane !== s.lane) {
      s.prevLane = s.lane;
      s.laneSince = s.t;
      s.lane = lane;
    }
    return;
  }
  // pull
  if (!canUse(def, 'pull') || rooted(s) || s.t < s.pullReadyAt) return;
  const e = exposedHere(s);
  if (e) {
    if (def.heavyPull) {
      // Held: lands on release (quick) or after heavyPullMs (heavy); see applyHeld and substep.
      s.grip = { from: s.t };
      events.push({ type: 'grip' });
    } else {
      landPull(def, s, e, false, events);
    }
  } else {
    s.pullReadyAt = s.t + FIGHT_RULES.whiffLockMs;
    events.push({ type: 'whiff' });
  }
}

function afterDamage(def: FightDefinition, s: FightState, events: FightEvent[]): void {
  if (s.hp <= 0) {
    s.won = true;
    s.pending = [];
    s.papers = [];
    s.toner = null;
    s.exposure = null;
    s.charge = null;
    s.channelFrom = null;
    s.blocking = false;
    s.blockFrom = null;
    s.grip = null;
    events.push({ type: 'won' });
    return;
  }
  let stage = s.stage;
  def.stages.forEach((st, i) => {
    if (i > stage && s.hp <= st.atHp) stage = i;
  });
  if (stage > s.stage) {
    s.stage = stage;
    s.cycleIndex = 0;
    s.stageBannerUntil = s.t + def.stageIntroMs;
    s.nextMoveAt = Math.max(s.nextMoveAt, s.stageBannerUntil);
    events.push({ type: 'stage', stage });
  }
}

function takeHit(s: FightState, attack: AttackKind, at: number, events: FightEvent[]): boolean {
  if (at < s.invulnerableUntil) return false;
  s.invulnerableUntil = at + FIGHT_RULES.invulnerableMs;
  s.channelFrom = null;
  // A hit knocks the hand off the weak point (which stays out).
  s.grip = null;
  s.hits += 1;
  events.push({ type: 'hit', attack });
  return true;
}

/** A precise defence: opens a counter weak point in the player's lane, once per attack round. */
function precise(
  def: FightDefinition,
  s: FightState,
  defense: 'dodge' | 'block',
  round: number,
  at: number,
  events: FightEvent[],
): void {
  const c = def.counter;
  if (!c) return;
  const opened = s.counterRound !== round && s.exposure === null;
  if (opened) {
    s.counterRound = round;
    if (!c.extra) s.jamCredit = 1;
    s.exposure = { lane: s.lane, from: at, until: at + c.windowMs, damage: c.damage, stun: false, counter: true };
  }
  events.push({ type: 'perfect', defense, opened });
}

function substep(def: FightDefinition, s: FightState, dt: number, events: FightEvent[]): void {
  const t0 = s.t;
  const t1 = t0 + dt;

  // 1. Shots due: lanes are chosen now, from where the player is standing.
  if (s.pending.length > 0) {
    const due = s.pending.filter((p) => p.at <= t1);
    s.pending = s.pending.filter((p) => p.at > t1);
    for (const p of due) {
      const lanes = p.shot === 'aimed' ? [s.lane] : [s.lane, randomLane(s, s.lane)];
      for (const lane of lanes) {
        const launchAt = p.at + p.telegraphMs;
        s.papers.push({ id: s.nextId++, lane, spawnAt: p.at, launchAt, impactAt: launchAt + p.travelMs, round: p.round });
      }
    }
  }

  // 2. Reset channel completes.
  if (s.channelFrom !== null && t1 - s.channelFrom >= FIGHT_RULES.channelMs) {
    s.channelFrom = null;
    s.resetReadyAt = t1 + FIGHT_RULES.resetCooldownMs;
    if (s.charge) {
      s.charge = null;
      // Stunned: the printer drops what it was winding up and exposes a big weak point.
      s.pending = [];
      if (s.toner && t1 < s.toner.activeAt) s.toner = null;
      s.exposure = {
        lane: randomLane(s),
        from: t1,
        until: t1 + def.stun.windowMs,
        damage: def.stun.damage,
        stun: true,
      };
      s.nextMoveAt = Math.max(s.nextMoveAt, s.exposure.until + currentStage(def, s).gapMs);
      events.push({ type: 'interrupt' });
    } else {
      events.push({ type: 'reset-wasted' });
    }
  }

  // 3. Paper impacts.
  if (s.papers.length > 0) {
    const landing = s.papers.filter((p) => p.impactAt <= t1);
    if (landing.length > 0) {
      s.papers = s.papers.filter((p) => p.impactAt > t1);
      // Both sheets of a paired shot land together and have one outcome.
      for (const impactAt of new Set(landing.map((paper) => paper.impactAt))) {
        const group = landing.filter((paper) => paper.impactAt === impactAt);
        if (group.some((paper) => paper.lane === s.lane)) {
          takeHit(s, 'paper', impactAt, events);
          continue;
        }
        events.push({ type: 'dodge' });
        // Precise: the player left a struck lane in the last moment before the sheet landed.
        const c = def.counter;
        if (c && s.laneSince >= impactAt - c.perfectMs && group.some((paper) => paper.lane === s.prevLane)) {
          precise(def, s, 'dodge', group[0]!.round, impactAt, events);
        }
      }
    }
  }

  // 4. Toner spray: must be blocking for the whole active window.
  if (s.toner && t1 > s.toner.activeAt) {
    const tn = s.toner;
    if (t0 < tn.endAt && !s.blocking && !tn.hit) {
      // One hit per spray at most; a player still invulnerable from an earlier hit is spared.
      takeHit(s, 'toner', Math.max(t0, tn.activeAt), events);
      tn.hit = true;
    }
    if (t1 >= tn.endAt) {
      s.toner = null;
      if (!tn.hit) {
        events.push({ type: 'block' });
        // Precise: the block went up in the last moment before the spray.
        const c = def.counter;
        if (c && s.blockFrom !== null && s.blockFrom >= tn.activeAt - c.perfectMs) {
          precise(def, s, 'block', tn.round, t1, events);
        }
      }
    }
  }

  // 5. A heavy pull completes; or the weak point retracts, pinching a hand still gripping it.
  if (
    s.grip &&
    s.exposure &&
    t1 - s.grip.from >= FIGHT_RULES.heavyPullMs &&
    // Completion and retraction can share a substep. The opening ends exclusively, so
    // an equal or earlier retraction must pinch instead of granting a late heavy pull.
    s.grip.from + FIGHT_RULES.heavyPullMs < s.exposure.until
  ) {
    releaseGrip(def, s, true, events);
    if (s.won) {
      s.t = t1;
      return;
    }
  }
  if (s.exposure && t1 >= s.exposure.until) {
    s.exposure = null;
    if (s.grip) {
      s.grip = null;
      s.pullReadyAt = t1 + FIGHT_RULES.whiffLockMs;
      takeHit(s, 'pinch', t1, events);
    } else {
      events.push({ type: 'window-missed' });
    }
  }

  // 6. A charge that completes heals the printer, but never past the current stage's starting HP:
  // an update can stall the fight, not undo a stage the player already broke through.
  if (s.charge && t1 >= s.charge.until) {
    const cap = Math.min(def.maxHp, currentStage(def, s).atHp);
    const amount = Math.max(0, Math.min(cap - s.hp, s.charge.heal));
    s.hp += amount;
    s.charge = null;
    events.push({ type: 'heal', amount });
  }

  s.t = t1;

  // 7. The printer's next move.
  if (t1 >= s.nextMoveAt && t1 >= s.stageBannerUntil) startMove(def, s);
}

function currentStage(def: FightDefinition, s: FightState): FightStage {
  return def.stages[s.stage] ?? def.stages[def.stages.length - 1]!;
}

function startMove(def: FightDefinition, s: FightState): void {
  const stage = currentStage(def, s);
  const next = stage.cycle[s.cycleIndex % stage.cycle.length]!;
  // With extra counters, a jam waits for an open weak point to close instead of replacing it.
  if (next.kind === 'jam' && def.counter?.extra && s.exposure) {
    s.nextMoveAt = s.exposure.until;
    return;
  }
  if (s.cycleIndex === 0) s.round += 1;
  const move = next;
  s.cycleIndex = (s.cycleIndex + 1) % stage.cycle.length;
  const round = s.round;
  const t = s.t;
  let duration = 0;
  switch (move.kind) {
    case 'paper':
      move.shots.forEach((shot, i) => {
        s.pending.push({ at: t + i * move.intervalMs, round, shot, telegraphMs: move.telegraphMs, travelMs: move.travelMs });
      });
      duration = (move.shots.length - 1) * move.intervalMs + move.telegraphMs + move.travelMs;
      break;
    case 'toner':
      s.toner = { warnAt: t, activeAt: t + move.telegraphMs, endAt: t + move.telegraphMs + move.activeMs, hit: false, round };
      duration = move.telegraphMs + move.activeMs;
      break;
    case 'jam': {
      if (s.jamCredit > 0) {
        // Already opened early by a counter: move straight on.
        s.jamCredit -= 1;
        s.nextMoveAt = t;
        return;
      }
      const lane = move.lane === 'away' ? randomLane(s, s.lane) : randomLane(s);
      s.exposure = { lane, from: t, until: t + move.windowMs, damage: move.damage ?? 1, stun: false };
      duration = move.windowMs;
      break;
    }
    case 'update':
      if (!s.charge) {
        s.charge = { from: t, until: t + move.chargeMs, heal: move.heal };
        duration = move.parallel ? 0 : move.chargeMs;
      }
      break;
    case 'wait':
      duration = move.ms;
      break;
  }
  s.nextMoveAt = move.kind === 'paper' && move.thenMs !== undefined ? t + move.thenMs : t + duration + stage.gapMs;
}
