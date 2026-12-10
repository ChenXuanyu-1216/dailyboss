import { useEffect } from 'react';
import { sfx, useSoundOn } from '../audio';
import { music } from './music';
import type { Situation } from './sequence';
import { isHardFight, themeFor } from './themes';

interface Args {
  fightId: string;
  isBoss: boolean;
  /** The fight's current stage (0-based). */
  stage: number;
  stageCount: number;
  /** Started, not paused, not won. */
  running: boolean;
}

/**
 * A fight's battle theme: rendered while the briefing is up, played while the fight runs, layered
 * by stage, stopped on pause, win, restart and leaving. The machine's drone keeps running
 * underneath as the fallback and goes quiet once the music plays (audio.ts).
 */
export function useBattleMusic({ fightId, isBoss, stage, stageCount, running }: Args): void {
  const [soundOn] = useSoundOn();
  const theme = themeFor(fightId);
  const hard = isHardFight(fightId);
  const finalStage = isBoss && stage >= stageCount - 1;

  // Render during the briefing, so the loops are usually ready when the fight starts.
  useEffect(() => {
    if (soundOn) music.prepare(theme, hard);
  }, [theme, hard, soundOn]);

  // Play while running (again when sound is turned back on); stop on pause, win and unmount.
  useEffect(() => {
    if (!running || !soundOn) return;
    sfx.setHum(isBoss ? 2 : 1);
    music.play(theme, hard, situationOf(isBoss, stage, finalStage));
    return () => {
      music.stop();
      sfx.setHum(0);
    };
    // The stage is left out on purpose: the effect below applies it without restarting the loops.
  }, [running, soundOn, theme, hard, isBoss]);

  useEffect(() => {
    if (running) music.setSituation(situationOf(isBoss, stage, finalStage));
  }, [running, isBoss, stage, finalStage]);
}

function situationOf(boss: boolean, stage: number, finalStage: boolean): Situation {
  return { boss, stage, finalStage };
}
