import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type AnimationEvent,
  type CSSProperties,
  type MouseEvent,
  type PointerEvent,
} from 'react';
import { createPortal, flushSync } from 'react-dom';
import {
  LANE_COUNT,
  canUse,
  channelProgress,
  createFight,
  fightHealth,
  gripProgress,
  stepFight,
  type AbilityId,
  type AttackKind,
  type FightCommand,
  type FightDefinition,
  type FightEvent,
  type FightState,
} from '../game/fight';
import { sfx, soundsFor } from './audio';
import { useBattleMusic } from './music/useBattleMusic';
import { UI } from './copy';
import { FightFx } from './fightEffects';
import { FightFxLayer } from './FightFxLayer';
import { FightHud, PatiencePips, PauseExtras, useFullWindow, type FullWindowProps } from './FightFullWindow';
import { effectsEnabled, usePrefersReducedMotion } from './hooks';

/** Assist mode runs fight time at this fraction of real time. */
export const ASSIST_SPEED = 0.65;
/** Longest frame delta fed to the simulation; longer gaps (tab switch, debugger) are dropped. */
const MAX_FRAME_MS = 100;
/** How long the last call-out stays emphasised. */
const CALL_MS = 900;
/** The winning blow lands, the arena celebrates, then the game moves on. */
const VICTORY_MS = 1100;

/** Screen-shake strength (px) per event; 0 = none. */
function shakeFor(e: FightEvent): number {
  switch (e.type) {
    case 'hit':
      return e.attack === 'toner' ? 11 : 9;
    case 'damage':
      return e.stun ? 9 : 5;
    case 'interrupt':
      return 6;
    case 'perfect':
      return e.opened ? 4 : 0;
    case 'stage':
      return 10;
    case 'won':
      return 8;
    default:
      return 0;
  }
}

/** Full-arena flash tone per event, if any. */
function flashFor(e: FightEvent): string | null {
  switch (e.type) {
    case 'hit':
      return e.attack === 'toner' ? 'ink' : 'hit';
    case 'damage':
      return e.stun ? 'stun' : e.heavy ? 'heavy' : 'damage';
    case 'interrupt':
      return 'stun';
    case 'perfect':
      return e.opened ? 'perfect' : null;
    case 'stage':
    case 'won':
      return e.type;
    default:
      return null;
  }
}

function shake(el: HTMLElement | null, amp: number): void {
  el?.animate?.(
    [
      { transform: 'translate(0, 0)' },
      { transform: `translate(${-amp}px, ${amp * 0.45}px) rotate(-0.4deg)` },
      { transform: `translate(${amp * 0.8}px, ${-amp * 0.5}px) rotate(0.3deg)` },
      { transform: `translate(${-amp * 0.5}px, ${amp * 0.3}px)` },
      { transform: `translate(${amp * 0.25}px, 0)` },
      { transform: 'translate(0, 0)' },
    ],
    { duration: 260 + amp * 12, easing: 'cubic-bezier(0.2, 0.7, 0.2, 1)' },
  );
}

interface Props extends FullWindowProps {
  fight: FightDefinition;
  seed: number;
  assist: boolean;
  onToggleAssist?: () => void;
  /** The boss fight shows its HP on the boss bar, so the arena hides its own progress. */
  isBoss: boolean;
  onHit: (attack: AttackKind) => void;
  onWon: () => void;
  onHealth: (health: number) => void;
  /** Every frame's events and the fight time it covered (run statistics, sound). */
  onFrame?: (events: readonly FightEvent[], dtMs: number) => void;
}

const ABILITY_LABEL: Record<AbilityId, string> = { dodge: '闪避', block: '格挡', pull: '拽出', reset: '重启' };
const ABILITY_KEYS: Record<AbilityId, string> = { dodge: '← →', block: '↓ 按住', pull: '↑', reset: 'K 按住' };
/** The boss's advanced techniques, in one briefing row so the kit still fits the arena. */
const MASTERY_NAME = '极限防御 · 重拽';
const MASTERY_HELP = '最后一刻才闪开或格挡，破绽提前露在脚下；按住 ↑ 0.7 秒重拽，伤害 +1，没拽完就缩回会夹手。';
const ABILITY_HELP: Record<AbilityId, string> = {
  dodge: '离开发光的通道，纸会砸在那里。',
  block: '墨粉喷满全屏，躲不开，只能按住格挡（格挡时不能移动）。',
  pull: '只在弱点露在你所在通道时有效；乱拽会被夹手。',
  reset: '按住约 0.7 秒，打断充能；被打断的打印机会露出大弱点。',
};

type Held = 'block' | 'reset' | 'pull';

function tacticalCue(before: FightState, after: FightState, fight: FightDefinition): string {
  const cues: string[] = [];
  if (after.nextId > before.nextId) {
    const volleys = new Map<number, string[]>();
    for (const paper of after.papers) {
      if (paper.id < before.nextId) continue;
      const lanes = volleys.get(paper.spawnAt) ?? [];
      lanes.push(UI.fightLanes[paper.lane]!);
      volleys.set(paper.spawnAt, lanes);
    }
    for (const lanes of volleys.values()) cues.push(UI.fightPaperCue(lanes.join('、')));
  }
  if (after.toner && after.toner.warnAt !== before.toner?.warnAt) cues.push(UI.fightTonerWarn);
  if (after.toner && before.t < after.toner.activeAt && after.t >= after.toner.activeAt) {
    cues.push(UI.fightTonerActive);
  }
  if (before.toner && !after.toner) cues.push(UI.fightTonerEnd);
  if (after.charge && after.charge.from !== before.charge?.from) cues.push(UI.fightChargeCue(fight.copy.charge));
  if (after.exposure && after.exposure.from !== before.exposure?.from) {
    cues.push(
      after.exposure.counter
        ? UI.fightCounterCue(UI.fightLanes[after.exposure.lane]!)
        : UI.fightWeakCue(UI.fightLanes[after.exposure.lane]!, fight.copy.weakPoint),
    );
  }
  if (cues.length || before.lane !== after.lane) cues.push(UI.fightPosition(UI.fightLanes[after.lane]!));
  return cues.join(' ');
}

/** Keyboard map by physical key, so it works with any layout or an active IME. */
function keyAction(e: KeyboardEvent): { command?: FightCommand; held?: Held } | null {
  switch (e.code) {
    case 'ArrowLeft':
    case 'KeyA':
      return { command: 'left' };
    case 'ArrowRight':
    case 'KeyD':
      return { command: 'right' };
    case 'ArrowUp':
    case 'KeyW':
    case 'KeyJ':
      return { command: 'pull', held: 'pull' };
    case 'ArrowDown':
    case 'KeyS':
      return { held: 'block' };
    case 'KeyK':
    case 'KeyE':
      return { held: 'reset' };
    default:
      return null;
  }
}

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName);
}

function callFor(e: FightEvent, fight: FightDefinition): string | null {
  const c = UI.fightCalls;
  switch (e.type) {
    case 'hit':
      return c.hit[e.attack];
    case 'dodge':
      return c.dodge;
    case 'block':
      return c.block;
    case 'damage':
      return e.heavy ? c.heavyDamage : e.stun ? c.stunDamage : e.counter ? c.counterDamage : c.damage;
    case 'grip':
      return c.grip;
    case 'perfect':
      return !e.opened ? c.perfectNoOpening : e.defense === 'dodge' ? c.perfectDodge : c.perfectBlock;
    case 'whiff':
      return c.whiff;
    case 'interrupt':
      return c.interrupt;
    case 'reset-wasted':
      return c.resetWasted;
    case 'heal':
      return e.amount > 0 ? c.heal : c.healNone;
    case 'window-missed':
      return c.windowMissed;
    case 'stage':
      return fight.stages[e.stage]?.title ?? c.won;
    case 'won':
      return c.won;
  }
}

/** Calls worth announcing to screen readers (not every dodge). */
const ANNOUNCED = new Set<FightEvent['type']>(['hit', 'damage', 'interrupt', 'heal', 'stage', 'won', 'whiff', 'perfect']);

/**
 * One real-time fight. Owns the clock (performance.now() deltas, scaled in assist mode) and the
 * input devices; the rules live in src/game/fight.ts. Reports hits, the win and HP changes up.
 */
export function FightArena({
  fight,
  seed,
  assist,
  onToggleAssist,
  isBoss,
  onHit,
  onWon,
  onHealth,
  onFrame,
  patience,
  maxPatience,
  enemyName,
  fullTarget,
  onFullChange,
  soundOn,
  onToggleSound,
  onRestart,
}: Props) {
  const [view, setView] = useState<FightState>(() => createFight(fight, seed));
  const [started, setStarted] = useState(false);
  const [paused, setPaused] = useState(false);
  const [cue, setCue] = useState({ text: '', sequence: 0 });
  const [call, setCall] = useState<{ text: string; tone: string; at: number; announce: boolean } | null>(null);
  const [flash, setFlash] = useState<{ tone: string; n: number } | null>(null);
  const reducedMotion = usePrefersReducedMotion();
  const reducedRef = useRef(reducedMotion);
  reducedRef.current = reducedMotion;
  // The particle layer; shakes and flashes only follow reduced motion.
  const [particles] = useState(effectsEnabled);
  const fxOn = particles && !reducedMotion;
  const fxOnRef = useRef(fxOn);
  fxOnRef.current = fxOn;
  const [fx] = useState(() => new FightFx());
  const arenaRef = useRef<HTMLDivElement>(null);
  const avatarRef = useRef<HTMLSpanElement>(null);
  const winTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(winTimer.current), []);

  const stateRef = useRef(view);
  const commands = useRef<FightCommand[]>([]);
  const held = useRef<Record<Held, Set<string>>>({ block: new Set(), reset: new Set(), pull: new Set() });
  const lastFrame = useRef<number | null>(null);
  const reported = useRef(false);
  const rootRef = useRef<HTMLElement>(null);
  const startRef = useRef<HTMLButtonElement>(null);
  const resumeRef = useRef<HTMLButtonElement>(null);
  const assistRef = useRef(assist);
  assistRef.current = assist;
  const callbacks = useRef({ onHit, onWon, onHealth, onFrame });
  callbacks.current = { onHit, onWon, onHealth, onFrame };

  const running = started && !paused && !view.won;
  /** Once started, the fight fills the browser window (until it ends and the page moves on). */
  const full = useFullWindow(started, fullTarget, onFullChange, rootRef);

  const releaseAll = useCallback(() => {
    held.current.block.clear();
    held.current.reset.clear();
    held.current.pull.clear();
    commands.current = [];
  }, []);

  const start = useCallback(() => {
    setCue({ text: UI.fightPosition(UI.fightLanes[stateRef.current.lane]!), sequence: 1 });
    setStarted(true);
    setPaused(false);
    lastFrame.current = null;
    // In its panel, bring the lanes into view (the full-window view needs no scrolling).
    if (!fullTarget) rootRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [fullTarget]);

  const pause = useCallback(() => {
    releaseAll();
    setPaused(true);
  }, [releaseAll]);

  const resume = useCallback(() => {
    lastFrame.current = null;
    setPaused(false);
    if (full) rootRef.current?.focus({ preventScroll: true });
  }, [full]);

  useEffect(() => {
    if (!started) startRef.current?.focus();
  }, [started]);
  useEffect(() => {
    if (paused) resumeRef.current?.focus();
  }, [paused]);

  // The battle theme (and the machine's drone under it) runs with the fight; pausing, winning or
  // leaving silences it.
  useBattleMusic({ fightId: fight.id, isBoss, stage: view.stage, stageCount: fight.stages.length, running });

  // The frame loop.
  useEffect(() => {
    if (!running) return;
    let raf = 0;
    const frame = (now: number) => {
      const prev = lastFrame.current;
      lastFrame.current = now;
      if (prev !== null) {
        const dt = Math.min(MAX_FRAME_MS, Math.max(0, now - prev)) * (assistRef.current ? ASSIST_SPEED : 1);
        const input = {
          commands: commands.current,
          block: held.current.block.size > 0,
          reset: held.current.reset.size > 0,
          pull: held.current.pull.size > 0,
        };
        commands.current = [];
        const before = stateRef.current;
        const { state, events } = stepFight(fight, before, input, dt);
        stateRef.current = state;
        sfx.playAll(soundsFor(before, state, events));
        const motion = !reducedRef.current;
        if (motion) {
          if (fxOnRef.current) fx.sync(before, state, events);
          const amp = Math.max(0, ...events.map(shakeFor));
          if (amp > 0) shake(arenaRef.current, amp);
          if (state.lane !== before.lane) {
            const dir = Math.sign(state.lane - before.lane);
            avatarRef.current?.animate?.(
              [
                { transform: `translateX(${-dir * 10}px) scale(1.22, 0.8)` },
                { transform: `translateX(${dir * 3}px) scale(0.92, 1.08)`, offset: 0.55 },
                { transform: 'none' },
              ],
              { duration: 170, easing: 'ease-out' },
            );
          }
        }
        const flashTone = motion ? events.map(flashFor).find((tone) => tone !== null) : undefined;
        flushSync(() => {
          if (flashTone) setFlash((prev) => ({ tone: flashTone, n: (prev?.n ?? 0) + 1 }));
          setView(state);
          const text = tacticalCue(before, state, fight);
          if (text) setCue((prev) => ({ text, sequence: prev.sequence + 1 }));
          const last = [...events].reverse().find((e) => callFor(e, fight) !== null);
          if (last) {
            setCall({
              text: callFor(last, fight)!,
              tone: last.type,
              at: state.t,
              announce: ANNOUNCED.has(last.type),
            });
          }
        });
        callbacks.current.onFrame?.(events, state.t - before.t);
        if (state.hp !== before.hp) callbacks.current.onHealth(fightHealth(fight, state));
        for (const e of events) {
          if (e.type === 'hit') callbacks.current.onHit(e.attack);
        }
        if (state.won && !reported.current) {
          reported.current = true;
          // Hold on the winning blow for a moment before the game moves on.
          winTimer.current = window.setTimeout(() => callbacks.current.onWon(), VICTORY_MS);
          return;
        }
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [running, fight, fx]);

  // Keyboard.
  useEffect(() => {
    if (!started || view.won) return;
    const onDown = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey || isTypingTarget(e.target)) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        if (!e.repeat) (paused ? resume : pause)();
        return;
      }
      const a = keyAction(e);
      if (!a) return;
      e.preventDefault();
      if (paused || e.repeat) return;
      if (a.command) commands.current.push(a.command);
      if (a.held) held.current[a.held].add(`key:${e.code}`);
    };
    const onUp = (e: KeyboardEvent) => {
      const a = keyAction(e);
      if (a?.held) held.current[a.held].delete(`key:${e.code}`);
    };
    const onHidden = () => {
      if (document.visibilityState === 'hidden') pause();
    };
    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    window.addEventListener('blur', pause);
    document.addEventListener('visibilitychange', onHidden);
    return () => {
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
      window.removeEventListener('blur', pause);
      document.removeEventListener('visibilitychange', onHidden);
    };
  }, [started, paused, view.won, pause, resume]);

  // Touch / mouse controls. Pointer presses act immediately; a keyboard "click" (detail 0) on a
  // focused control also works, so the buttons stay operable without a pointer.
  const tap = (command: FightCommand) => ({
    onPointerDown: (e: PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      if (running) commands.current.push(command);
    },
    onClick: (e: MouseEvent<HTMLButtonElement>) => {
      if (e.detail === 0 && running) commands.current.push(command);
    },
  });
  const hold = (which: Held, command?: FightCommand) => {
    const release = (e: PointerEvent<HTMLButtonElement>) => held.current[which].delete(`ptr:${e.pointerId}`);
    return {
      onPointerDown: (e: PointerEvent<HTMLButtonElement>) => {
        e.preventDefault();
        e.currentTarget.setPointerCapture?.(e.pointerId);
        if (!running) return;
        held.current[which].add(`ptr:${e.pointerId}`);
        if (command) commands.current.push(command);
      },
      ...(command && {
        onClick: (e: MouseEvent<HTMLButtonElement>) => {
          if (e.detail === 0 && running) commands.current.push(command);
        },
      }),
      onPointerUp: release,
      onPointerCancel: release,
      onLostPointerCapture: release,
    };
  };

  const s = view;
  const health = fightHealth(fight, s);
  const t = s.t;
  const stage = fight.stages[s.stage];
  const channel = channelProgress(s);
  const grip = gripProgress(s);
  const toner = s.toner ? (t >= s.toner.activeAt ? 'active' : 'warn') : undefined;
  const warnLanes = new Set(s.papers.filter((p) => t < p.launchAt).map((p) => p.lane));
  const dangerLanes = new Set(s.papers.map((p) => p.lane));
  const resetReady = t >= s.resetReadyAt;
  const pullReady = t >= s.pullReadyAt;
  const hurt = t < s.invulnerableUntil && s.hits > 0;
  const bannerOn = t < s.stageBannerUntil;
  const callFresh = call !== null && t - call.at < CALL_MS;
  const abilities = (['dodge', 'block', 'pull', 'reset'] as const).filter((a) => canUse(fight, a));
  const fresh = abilities.filter((a) => fight.newAbilities.includes(a));
  const known = abilities.filter((a) => !fight.newAbilities.includes(a));

  const pauseButton = started && !s.won && (
    <button
      type="button"
      className="btn btn--ghost btn--small fight__pause"
      onClick={paused ? resume : pause}
      aria-keyshortcuts="Escape"
    >
      {paused ? UI.fightResume : UI.fightPause}
    </button>
  );

  const section = (
    <section
      ref={rootRef}
      tabIndex={-1}
      className={full ? 'panel fight fight--full' : 'panel fight'}
      data-full={full || undefined}
      data-kind="lanes"
      aria-labelledby="fight-heading"
      data-fight-id={fight.id}
      data-started={started || undefined}
      data-paused={paused || undefined}
      data-player-lane={s.lane}
      data-blocking={s.blocking || undefined}
      data-channeling={channel !== null || undefined}
      data-gripping={grip !== null || undefined}
      data-toner={toner}
      data-exposed-lane={s.exposure?.lane}
      data-charging={s.charge ? 'true' : undefined}
      data-reset-ready={resetReady || undefined}
      data-pull-ready={pullReady || undefined}
      data-hurt={hurt || undefined}
      data-hits={s.hits}
      data-hp={s.hp}
      data-fx={fxOn || undefined}
      data-won={s.won || undefined}
    >
      {full ? (
        <FightHud
          enemyName={enemyName}
          stageTitle={stage?.title ?? UI.fightArena}
          label={fight.copy.progress}
          showLabel={!isBoss}
          value={isBoss ? health : 1 - health}
          patience={patience}
          maxPatience={maxPatience}
        >
          {pauseButton}
        </FightHud>
      ) : (
        <header className="fight__head">
          <h2 id="fight-heading" className="panel__label">
            {stage?.title ?? UI.fightArena}
          </h2>
          {!isBoss && (
            <span className="fight__progress">
              {fight.copy.progress}
              <span className="fight__pips" aria-hidden="true">
                {Array.from({ length: fight.maxHp }, (_, i) => (
                  <span key={i} className="fight__pip" data-done={i < fight.maxHp - s.hp || undefined} />
                ))}
              </span>
              <span className="visually-hidden">
                {fight.maxHp - s.hp} / {fight.maxHp}
              </span>
            </span>
          )}
          {isBoss && (
            // Narrow screens scroll the boss bar away during the fight; this mirrors it (CSS shows it there only).
            <span className="fight__hp" aria-hidden="true">
              <span className="fight__hp-fill" style={{ transform: `scaleX(${health})` }} />
            </span>
          )}
          {pauseButton}
        </header>
      )}

      <div className="fight__arena" ref={arenaRef} role="group" aria-label={UI.fightArena}>
        {s.charge && (
          <div className="fight__charge">
            <span className="fight__charge-label">{fight.copy.charge}</span>
            <div
              className="fight__charge-track"
              role="progressbar"
              aria-label={UI.fightCharge}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(((t - s.charge.from) / (s.charge.until - s.charge.from)) * 100)}
            >
              <span
                className="fight__charge-fill"
                style={{ transform: `scaleX(${Math.min(1, (t - s.charge.from) / (s.charge.until - s.charge.from))})` }}
              />
            </div>
          </div>
        )}

        <div className="fight__lanes">
          {Array.from({ length: LANE_COUNT }, (_, lane) => {
            const weak = s.exposure?.lane === lane ? s.exposure : null;
            return (
              <div
                key={lane}
                className="fight__lane"
                data-lane={lane}
                data-warn={warnLanes.has(lane) || undefined}
                data-weak={weak ? (weak.stun ? 'stun' : weak.counter ? 'counter' : 'jam') : undefined}
              >
                <span className="fight__slot" aria-hidden="true" />
                {weak && (
                  <span className="fight__weak" data-testid="weak-point">
                    <span className="fight__weak-label">{weak.counter ? UI.fightCounter : fight.copy.weakPoint}</span>
                    <span
                      className="fight__weak-timer"
                      style={{ transform: `scaleX(${Math.max(0, (weak.until - t) / (weak.until - weak.from))})` }}
                    />
                  </span>
                )}
                {warnLanes.has(lane) && (
                  <span className="fight__warn" aria-hidden="true">
                    {UI.fightIncoming}
                  </span>
                )}
                {dangerLanes.has(lane) && <span className="fight__target" aria-hidden="true" />}
                {s.papers
                  .filter((p) => p.lane === lane)
                  .map((p) => {
                    const flight = t < p.launchAt ? 0 : (t - p.launchAt) / (p.impactAt - p.launchAt);
                    return (
                      <span
                        key={p.id}
                        className="fight__paper"
                        data-testid="paper"
                        data-lane={lane}
                        data-impact-ms={Math.max(0, Math.round(p.impactAt - t))}
                        data-flying={t >= p.launchAt || undefined}
                        style={{ '--flight': Math.min(1, flight) } as CSSProperties}
                      />
                    );
                  })}
              </div>
            );
          })}
          <div
            className="fight__player"
            style={{ '--lane': s.lane } as CSSProperties}
            data-blocking={s.blocking || undefined}
            data-channeling={channel !== null || undefined}
            data-hurt={hurt || undefined}
            data-locked={!pullReady || undefined}
          >
            <span className="fight__floor" aria-hidden="true" />
            {s.blocking && <span className="fight__shield" aria-hidden="true" />}
            {patience !== undefined && maxPatience !== undefined && maxPatience > 0 && (
              <PatiencePips patience={patience} max={maxPatience} />
            )}
            <span className="fight__avatar" ref={avatarRef}>
              {UI.fightYou}
            </span>
            {channel !== null && (
              <span className="fight__channel" style={{ '--channel': channel } as CSSProperties} />
            )}
            {grip !== null && (
              <span
                className="fight__grip"
                data-full={grip >= 1 || undefined}
                style={{ '--grip': grip } as CSSProperties}
                aria-hidden="true"
              />
            )}
          </div>
        </div>

        {fxOn && <FightFxLayer fx={fx} paused={paused} />}

        {flash && (
          <span
            key={flash.n}
            className="fight__flash"
            data-tone={flash.tone}
            aria-hidden="true"
            onAnimationEnd={(e: AnimationEvent<HTMLSpanElement>) => {
              if (e.target === e.currentTarget) setFlash(null);
            }}
          />
        )}

        {toner && (
          <div className="fight__toner" data-phase={toner} aria-hidden="true">
            <span>{toner === 'warn' ? UI.fightTonerWarn : UI.fightTonerActive}</span>
          </div>
        )}

        {bannerOn && stage && (
          <div className="fight__banner" aria-hidden="true">
            <span className="fight__banner-kicker">{UI.fightStageCleared}</span>
            <span className="fight__banner-title">{stage.title}</span>
          </div>
        )}

        {s.won && (
          <div className="fight__victory" aria-hidden="true">
            <span className="fight__victory-title">{isBoss ? UI.fightVictoryBoss : UI.fightVictory}</span>
          </div>
        )}

        {!started && (
          <div className="fight__overlay fight__brief">
            <p className="fight__briefing">{fight.copy.briefing}</p>
            <ul className="fight__kit">
              {/* Abilities learned in an earlier fight: one line of key reminders. */}
              {known.length > 0 && (
                <li className="fight__kit-known" data-testid="kit-known">
                  {known.map((a) => (
                    <span key={a}>
                      <kbd className="fight__kbd">{ABILITY_KEYS[a]}</kbd> {ABILITY_LABEL[a]}
                    </span>
                  ))}
                </li>
              )}
              {fresh.map((a) => (
                <li key={a} className="fight__kit-item" data-new>
                  <kbd className="fight__kbd">{ABILITY_KEYS[a]}</kbd>
                  <span className="fight__kit-name">
                    {ABILITY_LABEL[a]}
                    <span className="fight__new">{UI.fightNewAbility}</span>
                  </span>
                  <span className="fight__kit-help">{ABILITY_HELP[a]}</span>
                </li>
              ))}
              {(fight.counter || fight.heavyPull) && (
                <li className="fight__kit-item" data-new data-testid="kit-mastery">
                  <kbd className="fight__kbd">{UI.fightAdvanced}</kbd>
                  <span className="fight__kit-name">{MASTERY_NAME}</span>
                  <span className="fight__kit-help">{MASTERY_HELP}</span>
                </li>
              )}
            </ul>
            <button ref={startRef} type="button" className="btn btn--primary fight__start" onClick={start}>
              {UI.fightStart}
            </button>
          </div>
        )}

        {started && paused && !s.won && (
          <div className="fight__overlay fight__paused">
            <p className="fight__paused-title">{UI.fightPaused}</p>
            <button ref={resumeRef} type="button" className="btn btn--primary" onClick={resume}>
              {UI.fightResume}
              <kbd className="btn__key btn__key--inline" aria-hidden="true">
                Esc
              </kbd>
            </button>
            {full && (
              <PauseExtras soundOn={soundOn} onToggleSound={onToggleSound} onRestart={onRestart}>
                {onToggleAssist && (
                  <button
                    type="button"
                    className="btn btn--ghost btn--small assist-toggle"
                    aria-pressed={assist}
                    onClick={onToggleAssist}
                    title={UI.assistHint}
                  >
                    {UI.assist}
                  </button>
                )}
              </PauseExtras>
            )}
          </div>
        )}
      </div>

      <div className="fight__controls" role="group" aria-label="技能">
        {canUse(fight, 'dodge') && (
          <button type="button" className="btn fight__ctl" data-ability="left" aria-keyshortcuts="ArrowLeft" {...tap('left')}>
            <span className="fight__ctl-icon" aria-hidden="true">
              ◀
            </span>
            <span className="fight__ctl-name">左闪</span>
          </button>
        )}
        {canUse(fight, 'block') && (
          <button
            type="button"
            className="btn fight__ctl"
            data-ability="block"
            data-active={s.blocking || undefined}
            aria-keyshortcuts="ArrowDown"
            {...hold('block')}
          >
            <span className="fight__ctl-icon" aria-hidden="true">
              ▼
            </span>
            <span className="fight__ctl-name">{s.blocking ? UI.fightBlocking : '格挡'}</span>
          </button>
        )}
        {canUse(fight, 'pull') && (
          <button
            type="button"
            className="btn fight__ctl fight__ctl--pull"
            data-ability="pull"
            data-ready={pullReady || undefined}
            data-active={grip !== null || undefined}
            aria-keyshortcuts="ArrowUp"
            {...(fight.heavyPull ? hold('pull', 'pull') : tap('pull'))}
          >
            <span className="fight__ctl-icon" aria-hidden="true">
              ▲
            </span>
            <span className="fight__ctl-name">
              {grip !== null ? UI.fightGripping : pullReady ? '拽出' : UI.fightLocked}
            </span>
          </button>
        )}
        {canUse(fight, 'reset') && (
          <button
            type="button"
            className="btn fight__ctl"
            data-ability="reset"
            data-active={channel !== null || undefined}
            data-ready={resetReady || undefined}
            aria-keyshortcuts="K"
            {...hold('reset')}
          >
            <span className="fight__ctl-icon" aria-hidden="true">
              ⟳
            </span>
            <span className="fight__ctl-name">
              {channel !== null ? UI.fightChanneling : resetReady ? '重启' : UI.fightCooldown}
            </span>
          </button>
        )}
        {canUse(fight, 'dodge') && (
          <button type="button" className="btn fight__ctl" data-ability="right" aria-keyshortcuts="ArrowRight" {...tap('right')}>
            <span className="fight__ctl-icon" aria-hidden="true">
              ▶
            </span>
            <span className="fight__ctl-name">右闪</span>
          </button>
        )}
      </div>

      <p className="fight__call" data-tone={callFresh ? call?.tone : undefined} data-testid="fight-call">
        <span key={call?.at ?? 0} className="fight__call-text">
          {call?.text ?? ' '}
        </span>
      </p>
      <p className="visually-hidden" role="status" aria-live="polite">
        {call?.announce ? call.text : ''}
      </p>
      <p className="visually-hidden" role="alert" aria-atomic="true">
        <span key={cue.sequence}>{cue.text}</span>
      </p>
    </section>
  );

  return full && fullTarget ? createPortal(section, fullTarget) : section;
}
