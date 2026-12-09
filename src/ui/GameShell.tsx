import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { HitKind, LevelDefinition, SceneProps, SkillResult } from '../game/contracts';
import { findAction, findPhase } from '../game/engine';
import type { ArenaEvent } from '../game/arena';
import { getArenaFight } from '../game/arenaFights';
import { fightIdFor, hasHardVariant } from '../game/fightCatalog';
import type { FightEvent } from '../game/fight';
import { getFight } from '../game/fights';
import { useGame } from '../game/useGame';
import { SceneHost } from '../scenes/SceneHost';
import { ActionPanel } from './ActionPanel';
import { ArenaFight } from './ArenaFight';
import { useSoundOn } from './audio';
import { Backdrop, backdropMood, backdropMotion } from './Backdrop';
import { BossHud } from './BossHud';
import { INTENSITY_LABEL, UI, sceneCopy } from './copy';
import { describeLastTurn } from './feedback';
import { FightArena } from './FightArena';
import { IntroSequence } from './IntroSequence';
import { fightSeed, initialAssist, initialHard, practiceUnlocked, useGameShortcuts, usePrefersReducedMotion } from './hooks';
import { PatienceMeter } from './PatienceMeter';
import { ResultPanel, type RunSummary } from './ResultPanel';
import { hardUnlocked, loadRecords, markReachedBoss, recordSlot, recordWin, type RunMode } from './records';
import { addArenaFrame, addFrame, arenaTip, emptyStats, improvementTip, totalHits } from './runStats';
import { shareText as buildShareText, shareUrl } from './share';
import { SkillChallenge } from './SkillChallenge';
import { TitleScreen } from './TitleScreen';

/** Generic level layout. Everything level-specific comes from `level`. */
interface Props {
  level: LevelDefinition;
  /** Every playable level, for the title screen's picker. */
  levels?: readonly LevelDefinition[];
  /** Opens another level (or this one again) on its title screen. */
  onChooseLevel?: (levelId: string) => void;
  /** This title screen was reached by picking a level: focus starts on the picker. */
  levelSwitched?: boolean;
}

export function GameShell({ level, levels = [], onChooseLevel, levelSwitched = false }: Props) {
  const game = useGame(level);
  const { state, phase, actions, intensity, progress, lastTurn, act, hit, winFight, restart: restartGame } = game;
  const reducedMotion = usePrefersReducedMotion();
  const [soundOn, toggleSound] = useSoundOn();
  const bgMotion = useMemo(() => backdropMotion(reducedMotion), [reducedMotion]);
  const consoleRef = useRef<HTMLElement>(null);
  const windowRef = useRef<HTMLDivElement>(null);
  const [assist, setAssist] = useState(initialAssist);
  // Follows the scene host: the arena fight draws in 3D only while the scene does.
  const [render3D, setRender3D] = useState(false);
  /** The app root: a started arena fight is drawn into it over the whole window. */
  const [appEl, setAppEl] = useState<HTMLDivElement | null>(null);
  /** An arena fight fills the window: the page behind it is hidden and its 3D portrait paused. */
  /** The fight (by fightKey) that reported it fills the window. */
  const [fullKey, setFullKey] = useState<string | null>(null);
  /** Title screen, then the opening story (if the level has one), then the game. Restarts skip both. */
  const [screen, setScreen] = useState<'title' | 'intro' | 'play'>('title');
  const playing = screen === 'play';
  const startGame = useCallback(() => setScreen(level.intro ? 'intro' : 'play'), [level.intro]);
  const endIntro = useCallback(() => setScreen('play'), []);
  const toggleAssist = useCallback(() => setAssist((v) => !v), []);
  /** Action whose skill check is open, if any. */
  const [challengeId, setChallengeId] = useState<string | null>(null);
  const challengeAction = challengeId ? actions.find((a) => a.id === challengeId) : undefined;
  const challenge = challengeAction?.skill ? { ...challengeAction, skill: challengeAction.skill } : null;

  /** Bumped on every restart so a fight in the initial phase starts over too. */
  const [run, setRun] = useState(0);
  /** Full run, or boss practice (starts in the boss phase). */
  const [mode, setMode] = useState<RunMode>('full');
  const bossPhaseId = useMemo(
    () => level.phases.find((p) => p.fight && p.intensity === 'critical')?.id ?? null,
    [level],
  );
  const [records, setRecords] = useState(() => loadRecords(level.id));
  const canPractice = bossPhaseId !== null && (records.reachedBoss || practiceUnlocked());
  /** The level's boss fight as the level names it (its normal version). */
  const bossFightId = bossPhaseId === null ? '' : (findPhase(level, bossPhaseId)?.fight?.id ?? '');
  /**
   * Hard mode (iteration 7): the boss phase runs its fight's hard version. Unlocked by beating the
   * boss on normal (or `?hard=1`); it changes only between runs (title screen, results), never
   * during one, so a run is all of one difficulty.
   */
  const [hard, setHard] = useState(() => initialHard() && hasHardVariant(bossFightId));
  const canHard = hasHardVariant(bossFightId) && (hardUnlocked(records) || initialHard());
  const toggleHard = useCallback(() => setHard((v) => !v), []);
  /** Run statistics, tallied from the fights' events (presentation only). */
  const stats = useRef(emptyStats());
  /**
   * Assist was on at some point while this run was being played. Toggling it on the title screen
   * (before the run starts) does not count: only the setting in play does.
   */
  const assistUsed = useRef(false);
  if (assist && playing) assistUsed.current = true;
  const [summary, setSummary] = useState<RunSummary | null>(null);
  /**
   * The phase's fight: a lane fight (the printer) or an open-arena fight (the vending machine).
   * In hard mode the boss phase runs the hard version.
   */
  const fightId = phase.fight
    ? state.phaseId === bossPhaseId
      ? fightIdFor(phase.fight.id, hard ? 'hard' : 'normal')
      : phase.fight.id
    : undefined;
  const fight = fightId ? getFight(fightId) : undefined;
  const arenaFight = fightId ? getArenaFight(fightId) : undefined;
  /** Live HP of the current fight, reported by the arena (presentation only). */
  const [fightHp, setFightHp] = useState<{ key: string; health: number } | null>(null);
  const fightKey = `${run}:${state.phaseId}:${fightId ?? ''}`;
  /**
   * A started fight covers the window. Tied to the fight that said so, the page comes back in the
   * same render that ends it (won, lost, restarted): the result panel and the next briefing focus
   * their buttons as they mount, which a hidden, inert page would refuse.
   */
  const fightFull = fullKey === fightKey && !state.outcome;
  const onFullChange = useCallback(
    (full: boolean) => setFullKey((k) => (full ? fightKey : k === fightKey ? null : k)),
    [fightKey],
  );
  const isBossFight = (fight !== undefined || arenaFight !== undefined) && intensity === 'critical';
  const bossHealth = !phase.fight
    ? game.bossHealth
    : !isBossFight
      ? null
      : state.outcome === 'perfect' || state.outcome === 'normal'
        ? 0
        : fightHp?.key === fightKey
          ? fightHp.health
          : 1;

  const startRun = useCallback(
    (next: RunMode, nextHard: boolean = hard) => {
      setChallengeId(null);
      setSummary(null);
      stats.current = emptyStats();
      assistUsed.current = assist;
      setMode(next);
      setHard(nextHard);
      setRun((n) => n + 1);
      restartGame(next === 'boss' && bossPhaseId !== null ? bossPhaseId : undefined);
    },
    [restartGame, bossPhaseId, assist, hard],
  );
  const restart = useCallback(() => startRun(mode), [startRun, mode]);
  const switchMode = useCallback(() => startRun(mode === 'boss' ? 'full' : 'boss'), [startRun, mode]);
  const switchDifficulty = useCallback(() => startRun(mode, !hard), [startRun, mode, hard]);
  const startPractice = useCallback(() => {
    setScreen('play');
    startRun('boss');
  }, [startRun]);

  // Reaching the boss unlocks practice on the title screen.
  useEffect(() => {
    if (bossPhaseId !== null && state.phaseId === bossPhaseId && mode === 'full') {
      setRecords((r) => markReachedBoss(level.id, r));
    }
  }, [state.phaseId, bossPhaseId, mode, level.id]);

  // The run ended: sum it up, record a win.
  const hasFights = level.phases.some((p) => p.fight);
  useEffect(() => {
    if (!state.outcome || !hasFights) return;
    const st = stats.current;
    const hits = totalHits(st);
    const assisted = assistUsed.current;
    const won = state.outcome !== 'failure';
    const slot = recordSlot(mode, hard);
    let previous = records[slot];
    let newTime = false;
    let newHits = false;
    if (won && !assisted) {
      const r = recordWin(level.id, records, slot, st.fightMs, hits);
      previous = r.previous;
      newTime = r.newTime;
      newHits = r.newHits;
      setRecords(r.records);
    }
    const runBossId = fightIdFor(bossFightId, hard ? 'hard' : 'normal');
    const mastery = Boolean(getFight(runBossId)?.counter);
    const tip = getArenaFight(runBossId) ? arenaTip(st, state.outcome) : improvementTip(st, state.outcome, mastery);
    setSummary({
      mode,
      timeMs: st.fightMs,
      hits,
      previous,
      newTime,
      newHits,
      assist: assisted,
      hard,
      perfects: st.perfects,
      heavyPulls: st.heavyPulls,
      interrupts: st.interrupts,
      unplugs: st.unplugs,
      tip,
    });
    // Only when the outcome appears; records/mode/hard are read as they were at that moment.
  }, [state.outcome]);

  const onFightHit = useCallback((attack: HitKind) => hit(attack), [hit]);
  const onFightHealth = useCallback((health: number) => setFightHp({ key: fightKey, health }), [fightKey]);
  const onFightFrame = useCallback((events: readonly FightEvent[], dtMs: number) => {
    addFrame(stats.current, events, dtMs);
  }, []);
  const onArenaFrame = useCallback((events: readonly ArenaEvent[], dtMs: number) => {
    addArenaFrame(stats.current, events, dtMs);
  }, []);
  const onFightWon = useCallback(() => {
    setFightHp(null);
    winFight();
  }, [winFight]);

  const choose = useCallback(
    (actionId: string) => {
      const action = actions.find((a) => a.id === actionId);
      if (!action) return;
      if (!action.skill) act(actionId);
      else if (assist) act(actionId, 'success');
      else setChallengeId(actionId);
    },
    [actions, act, assist],
  );

  const resolveChallenge = useCallback(
    (result: SkillResult) => {
      if (challengeId) act(challengeId, result);
      setChallengeId(null);
    },
    [act, challengeId],
  );
  const cancelChallenge = useCallback(() => setChallengeId(null), []);

  const actionIds = useMemo(() => actions.map((a) => a.id), [actions]);
  useGameShortcuts(actionIds, choose, restart, challenge === null && playing);

  // Entering the game: hand focus to its first control (the window was inert until now).
  useEffect(() => {
    if (playing) windowRef.current?.querySelector<HTMLElement>('.fight__start, .btn--action')?.focus();
  }, [playing]);

  // When the focused button disappears (phase change, restart, closed check), keep focus in the console.
  useEffect(() => {
    // ResultPanel, SkillChallenge and FightArena focus their own buttons.
    if (state.outcome || challengeId || phase.fight) return;
    const active = document.activeElement;
    if (!active || active === document.body) {
      consoleRef.current?.querySelector<HTMLButtonElement>('.btn--action')?.focus();
    }
  }, [state.phaseId, state.outcome, state.turns.length, challengeId, phase.fight]);

  // The boss hits back: shake the window on every turn that cost patience.
  const turnCount = state.turns.length;
  const lastCost = lastTurn?.patienceCost ?? 0;
  useEffect(() => {
    // (Not while an arena fight covers the window: the floor flashes red there instead.)
    if (turnCount === 0 || lastCost === 0 || reducedMotion || fightFull) return;
    windowRef.current?.animate?.(
      [
        { transform: 'translate(0, 0)' },
        { transform: 'translate(-6px, 2px)' },
        { transform: 'translate(5px, -3px)' },
        { transform: 'translate(-3px, 1px)' },
        { transform: 'translate(0, 0)' },
      ],
      { duration: 320, easing: 'ease-out' },
    );
  }, [turnCount, lastCost, reducedMotion, fightFull]);

  const feedback = describeLastTurn(level, state);
  const scene = sceneCopy(level.sceneId, level.labels);
  const statusText = state.outcome ? scene.status[state.outcome] : phase.title;
  const sceneProps: SceneProps = {
    cue: phase.cue,
    outcome: state.outcome,
    intensity,
    patience: state.patience,
    initialPatience: level.initialPatience,
    turnCount,
    lastTurnHurt: lastCost > 0,
    bossHealth,
    reducedMotion,
  };

  return (
    <div
      ref={setAppEl}
      className="app"
      data-fight-full={fightFull || undefined}
      data-intensity={intensity}
      data-outcome={state.outcome ?? undefined}
      data-low-patience={state.patience === 1 || undefined}
      data-boss={bossHealth !== null || undefined}
      data-fight={((fight || arenaFight) && !state.outcome) || undefined}
      data-arena={(arenaFight && !state.outcome) || undefined}
      data-screen={screen}
      data-mode={mode}
      data-difficulty={hard ? 'hard' : 'normal'}
    >
      <Backdrop mood={backdropMood(intensity, state.outcome)} motion={bgMotion} />
      <div className="window" ref={windowRef} inert={!playing || fightFull}>
        <header className="titlebar">
          <span className="titlebar__icon" aria-hidden="true" />
          <h1 className="titlebar__title">
            <span className="titlebar__app">{UI.appName}</span>
            <span className="titlebar__sep" aria-hidden="true">
              ·
            </span>
            <span className="titlebar__level">{level.title}</span>
          </h1>
          <span className="titlebar__tag" data-intensity={intensity}>
            {state.outcome ? '已结束' : INTENSITY_LABEL[intensity]}
          </span>
          <button
            type="button"
            className="btn btn--ghost btn--small titlebar__sound"
            aria-pressed={soundOn}
            onClick={toggleSound}
            data-testid="sound-toggle"
          >
            {soundOn ? UI.soundOn : UI.soundOff}
          </button>
          <button
            type="button"
            className="btn btn--ghost btn--small titlebar__restart"
            onClick={restart}
            aria-keyshortcuts="R"
          >
            {UI.restartShort}
          </button>
        </header>

        <div className="layout">
          <section className="device" aria-label={scene.device}>
            <BossHud title={level.title} health={bossHealth} turnCount={turnCount} lastCost={lastCost} />
            <SceneHost
              sceneId={level.sceneId}
              sceneProps={sceneProps}
              statusText={statusText}
              onRender3DChange={setRender3D}
              paused={fightFull}
            />
            <dl className="statusbar">
              <div className="statusbar__item statusbar__item--status">
                <dt>{UI.status}</dt>
                <dd>
                  <span className="status-dot" aria-hidden="true" />
                  {statusText}
                </dd>
              </div>
              <div className="statusbar__item">
                <dt>{UI.phase}</dt>
                <dd>
                  {progress.index} / {progress.total}
                </dd>
              </div>
              <div className="statusbar__item">
                <dt>{UI.patience}</dt>
                <dd>
                  {state.patience} / {level.initialPatience}
                </dd>
              </div>
            </dl>
          </section>

          <main className="console" ref={consoleRef}>
            <div className="panel objective">
              <p className="objective__row">
                <span className="panel__label">{UI.objective}</span>
                <span className="objective__text">{level.objective}</span>
              </p>
              <PatienceMeter patience={state.patience} max={level.initialPatience} />
            </div>

            <section className="panel phase" aria-labelledby="phase-title" key={state.phaseId}>
              <p className="phase__kicker">
                <span>
                  {UI.phase} {progress.index}/{progress.total}
                </span>
                <span className="phase__intensity">{state.outcome ? '已结束' : INTENSITY_LABEL[intensity]}</span>
              </p>
              <h2 id="phase-title" className="phase__title">
                {phase.title}
              </h2>
              <p className="phase__desc">{phase.description}</p>
            </section>

            {state.outcome ? (
              <ResultPanel
                outcome={state.outcome}
                ending={level.endings[state.outcome]}
                patienceSpent={state.patienceSpent}
                steps={state.turns.length}
                printed={level.objective}
                delivered={scene.delivered}
                run={summary ?? undefined}
                onRestart={restart}
                onSwitchMode={canPractice ? switchMode : undefined}
                onSwitchDifficulty={canHard ? switchDifficulty : undefined}
                onChangeLevel={onChooseLevel && levels.length > 1 ? () => onChooseLevel(level.id) : undefined}
                shareTitle={`${UI.shareHead} · ${level.title}`}
                shareText={buildShareText({
                  levelTitle: level.title,
                  outcome: state.outcome,
                  endingTitle: level.endings[state.outcome].title,
                  run: summary
                    ? {
                        mode: summary.mode,
                        timeMs: summary.timeMs,
                        hits: summary.hits,
                        assist: summary.assist,
                        hard: summary.hard,
                      }
                    : undefined,
                  patienceSpent: state.patienceSpent,
                  url: shareUrl(window.location, level.id),
                })}
              />
            ) : arenaFight ? (
              <ArenaFight
                key={fightKey}
                fight={arenaFight}
                seed={fightSeed()}
                assist={assist}
                render3D={render3D}
                isBoss={isBossFight}
                onHit={onFightHit}
                onWon={onFightWon}
                onHealth={onFightHealth}
                onFrame={onArenaFrame}
                patience={state.patience}
                maxPatience={level.initialPatience}
                enemyName={hard && isBossFight ? UI.enemyHard(level.title) : level.title}
                fullTarget={appEl}
                onFullChange={onFullChange}
                soundOn={soundOn}
                onToggleSound={toggleSound}
                onRestart={restart}
              />
            ) : fight ? (
              <FightArena
                key={fightKey}
                fight={fight}
                seed={fightSeed()}
                assist={assist}
                onToggleAssist={toggleAssist}
                isBoss={isBossFight}
                onHit={onFightHit}
                onWon={onFightWon}
                onHealth={onFightHealth}
                onFrame={onFightFrame}
                patience={state.patience}
                maxPatience={level.initialPatience}
                enemyName={hard && isBossFight ? UI.enemyHard(level.title) : level.title}
                fullTarget={appEl}
                onFullChange={onFullChange}
                soundOn={soundOn}
                onToggleSound={toggleSound}
                onRestart={restart}
              />
            ) : challenge ? (
              <SkillChallenge
                key={`${state.turns.length}:${challenge.id}`}
                action={challenge}
                reducedMotion={reducedMotion}
                onResolve={resolveChallenge}
                onCancel={cancelChallenge}
              />
            ) : (
              <ActionPanel actions={actions} onAct={choose} />
            )}

            <p className="feedback" data-tone={feedback?.tone ?? 'idle'} role="status" aria-live="polite">
              {feedback?.text ?? (phase.fight ? UI.feedbackIdleFight : UI.feedbackIdle)}
            </p>

            <section className="panel log" aria-labelledby="log-heading">
              <h2 id="log-heading" className="panel__label">
                {UI.log}
              </h2>
              {state.turns.length === 0 ? (
                <p className="log__empty">{UI.logEmpty}</p>
              ) : (
                <ol className="log__list">
                  {state.turns.map((turn, i) => {
                    const p = findPhase(level, turn.phaseId);
                    const a = p && findAction(p, turn.actionId);
                    const label =
                      turn.fight === 'hit'
                        ? UI.hitLog[turn.actionId as HitKind] ?? turn.actionId
                        : turn.fight === 'won'
                          ? UI.fightWonLog(p?.title ?? turn.phaseId)
                          : a?.label ?? turn.actionId;
                    return (
                      <li
                        key={i}
                        className="log__item"
                        data-hurt={turn.patienceCost > 0 || undefined}
                        data-fight={turn.fight}
                      >
                        <span className="log__index">{String(i + 1).padStart(2, '0')}</span>
                        <span className="log__label">
                          {label}
                          {turn.skill && (
                            <span className="log__skill" data-skill-result={turn.skill}>
                              {turn.skill === 'success' ? UI.logSkillSuccess : UI.logSkillFail}
                            </span>
                          )}
                        </span>
                        <span className="log__cost">
                          {turn.patienceCost > 0 ? `耐心 −${turn.patienceCost}` : '—'}
                        </span>
                      </li>
                    );
                  })}
                </ol>
              )}
            </section>

            <div className="console__footer">
              <p className="hint">{arenaFight ? UI.arenaKeyboardHint : phase.fight ? UI.fightKeyboardHint : UI.keyboardHint}</p>
              <button
                type="button"
                className="btn btn--ghost btn--small assist-toggle"
                aria-pressed={assist}
                onClick={toggleAssist}
                title={UI.assistHint}
              >
                {UI.assist}
              </button>
            </div>
          </main>
        </div>
      </div>

      {screen === 'title' && (
        <TitleScreen
          level={level}
          assist={assist}
          onToggleAssist={toggleAssist}
          onStart={startGame}
          onPractice={canPractice ? startPractice : undefined}
          bestMs={records[hard ? 'hardFull' : 'full'].timeMs}
          hard={hard}
          onToggleHard={canHard ? toggleHard : undefined}
          levels={levels}
          onChooseLevel={onChooseLevel}
          focusPicker={levelSwitched}
          soundOn={soundOn}
          onToggleSound={toggleSound}
        />
      )}
      {screen === 'intro' && level.intro && (
        <IntroSequence intro={level.intro} reducedMotion={reducedMotion} onDone={endIntro} />
      )}
    </div>
  );
}
