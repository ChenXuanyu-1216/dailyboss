import type { FightDefinition } from './fight';

/**
 * Registered fights. A level phase refers to one by `fight.id`; the validator rejects unknown IDs.
 * Fights are code (like scenes), not JSON: their numbers are tuned against the bots in
 * tests/fight.test.ts, which check that each fight is winnable without a hit at human reaction
 * speed and that button-mashing, holding block, or standing still lose.
 */

/** Warm-up 1: teaches dodge and pull. */
const printerOffline: FightDefinition = {
  id: 'printer-offline',
  maxHp: 2,
  introMs: 1200,
  stageIntroMs: 0,
  abilities: ['dodge', 'pull'],
  newAbilities: ['dodge', 'pull'],
  stun: { windowMs: 2000, damage: 1 },
  stages: [
    {
      title: '假装离线',
      atHp: 2,
      gapMs: 700,
      cycle: [
        { kind: 'paper', shots: ['aimed'], intervalMs: 0, telegraphMs: 1100, travelMs: 600 },
        { kind: 'paper', shots: ['aimed'], intervalMs: 0, telegraphMs: 1100, travelMs: 600 },
        { kind: 'jam', windowMs: 2400, lane: 'away' },
      ],
    },
  ],
  copy: {
    briefing: '打印机假装离线，却在朝你扔纸。发光的通道会被砸中——躲开它。USB 线露出来时，走到那条通道把它插回去。',
    weakPoint: '松动的 USB 线',
    charge: '正在离线',
    progress: '重新连接',
  },
};

/** Warm-up 2: teaches block and reset (and the stun → pull combo). */
const printerQueue: FightDefinition = {
  id: 'printer-queue',
  maxHp: 2,
  introMs: 1200,
  stageIntroMs: 0,
  abilities: ['dodge', 'block', 'pull', 'reset'],
  newAbilities: ['block', 'reset'],
  stun: { windowMs: 2200, damage: 2 },
  stages: [
    {
      title: '99 份任务',
      atHp: 2,
      gapMs: 600,
      cycle: [
        { kind: 'toner', telegraphMs: 1100, activeMs: 800 },
        { kind: 'wait', ms: 200 },
        { kind: 'update', chargeMs: 4500, heal: 0, parallel: false },
      ],
    },
  ],
  copy: {
    briefing: '墨粉会喷满整个屏幕，躲不开，只能按住格挡。它开始「处理队列」时，按住重启打断它——被打断的打印机会露出卡住的纸，趁机拽出来。',
    weakPoint: '卡在队列里的纸',
    charge: '正在处理 99 份任务',
    progress: '清理队列',
  },
};

/** The boss: three stages that layer the four answers together. */
const printerBoss: FightDefinition = {
  id: 'printer-boss',
  maxHp: 12,
  introMs: 1500,
  stageIntroMs: 1600,
  abilities: ['dodge', 'block', 'pull', 'reset'],
  newAbilities: [],
  stun: { windowMs: 1800, damage: 2 },
  // Iteration 5 (mastery): a dodge or block in the last 220 ms opens a short counter in the
  // player's lane, and pulls can be held for +1 damage at the risk of a pinch. The warm-ups keep
  // neither, so they stay short lessons; a player who ignores both fights the boss as before.
  counter: { perfectMs: 220, windowMs: 700, damage: 1 },
  heavyPull: true,
  stages: [
    {
      title: '第一形态：盖板',
      atHp: 12,
      gapMs: 450,
      cycle: [
        { kind: 'paper', shots: ['aimed', 'aimed'], intervalMs: 650, telegraphMs: 700, travelMs: 400 },
        { kind: 'paper', shots: ['pair'], intervalMs: 0, telegraphMs: 700, travelMs: 400 },
        { kind: 'jam', windowMs: 1500, lane: 'away' },
      ],
    },
    {
      title: '第二形态：拔河',
      atHp: 8,
      gapMs: 400,
      cycle: [
        { kind: 'paper', shots: ['pair'], intervalMs: 0, telegraphMs: 620, travelMs: 350 },
        { kind: 'toner', telegraphMs: 700, activeMs: 700 },
        { kind: 'paper', shots: ['aimed', 'pair'], intervalMs: 550, telegraphMs: 600, travelMs: 350 },
        { kind: 'jam', windowMs: 1200, lane: 'away' },
      ],
    },
    {
      title: '最终形态：最后两厘米',
      atHp: 4,
      gapMs: 380,
      // Playtest #3: the old 5 s / +2 HP update out-healed most players. The charge is now slower
      // and smaller, can never heal past this stage's starting HP, and a quiet beat right after it
      // starts leaves room to channel the reset. Two jams per cycle mean a player who misses the
      // reset still makes slow progress; interrupting stays much faster.
      cycle: [
        { kind: 'update', chargeMs: 7000, heal: 1, parallel: true },
        { kind: 'wait', ms: 900 },
        { kind: 'paper', shots: ['aimed', 'aimed', 'aimed'], intervalMs: 480, telegraphMs: 560, travelMs: 340 },
        { kind: 'jam', windowMs: 1000, lane: 'away' },
        { kind: 'toner', telegraphMs: 650, activeMs: 650 },
        { kind: 'paper', shots: ['pair'], intervalMs: 0, telegraphMs: 580, travelMs: 340 },
        { kind: 'jam', windowMs: 1200, lane: 'away' },
      ],
    },
  ],
  copy: {
    briefing: '真正的打印机醒了。躲纸、挡墨、打断更新，在纸露出来的瞬间把它拽出来。',
    weakPoint: '卡纸',
    charge: '正在安装固件更新',
    progress: 'Boss 血量',
  },
};

/**
 * Hard mode's boss (iteration 7): the same printer, built to be beaten with every technique.
 * Warnings are shorter, toner joins from the first stage, and some toner warnings start while a
 * sheet is still in the air (`thenMs`: dodge, then block). The update charges in parallel from
 * the second stage and heals 3 in the last, so a player who never resets stalls there. A precise
 * defence (within 160 ms) is an extra opening (`counter.extra`) rather than an early one, so
 * precise defence and heavy pulls carry the damage. Tuned against the same scripted players
 * (tests/fight.test.ts).
 */
const printerBossHard: FightDefinition = {
  ...printerBoss,
  id: 'printer-boss-hard',
  maxHp: 20,
  counter: { perfectMs: 160, windowMs: 700, damage: 1, extra: true },
  stages: [
    {
      title: '第一形态：盖板',
      atHp: 20,
      gapMs: 400,
      cycle: [
        { kind: 'paper', shots: ['aimed', 'aimed'], intervalMs: 520, telegraphMs: 460, travelMs: 300 },
        { kind: 'paper', shots: ['aimed'], intervalMs: 0, telegraphMs: 460, travelMs: 300, thenMs: 300 },
        { kind: 'toner', telegraphMs: 700, activeMs: 650 },
        { kind: 'paper', shots: ['pair'], intervalMs: 0, telegraphMs: 460, travelMs: 300 },
        { kind: 'jam', windowMs: 1200, lane: 'away' },
      ],
    },
    {
      title: '第二形态：拔河',
      atHp: 13,
      gapMs: 360,
      cycle: [
        { kind: 'update', chargeMs: 6500, heal: 1, parallel: true },
        { kind: 'paper', shots: ['pair'], intervalMs: 0, telegraphMs: 420, travelMs: 280, thenMs: 250 },
        { kind: 'toner', telegraphMs: 680, activeMs: 650 },
        { kind: 'paper', shots: ['aimed', 'pair'], intervalMs: 480, telegraphMs: 420, travelMs: 280 },
        { kind: 'jam', windowMs: 1000, lane: 'away' },
      ],
    },
    {
      title: '最终形态：最后两厘米',
      atHp: 7,
      gapMs: 340,
      cycle: [
        { kind: 'update', chargeMs: 6000, heal: 3, parallel: true },
        { kind: 'wait', ms: 700 },
        { kind: 'paper', shots: ['aimed', 'aimed', 'aimed'], intervalMs: 420, telegraphMs: 380, travelMs: 260 },
        { kind: 'jam', windowMs: 900, lane: 'away' },
        { kind: 'paper', shots: ['aimed'], intervalMs: 0, telegraphMs: 380, travelMs: 260, thenMs: 220 },
        { kind: 'toner', telegraphMs: 660, activeMs: 600 },
        { kind: 'paper', shots: ['pair', 'aimed'], intervalMs: 440, telegraphMs: 380, travelMs: 260 },
        { kind: 'jam', windowMs: 1000, lane: 'away' },
      ],
    },
  ],
  copy: {
    ...printerBoss.copy,
    briefing:
      '困难模式：预警更短，墨粉从第一形态就来，更新从第二形态起一边打一边装、回血更多——必须打断。极限防御在这里是额外的破绽，重拽和极限防御才是主要输出。',
  },
};

export const FIGHTS: Readonly<Record<string, FightDefinition>> = {
  [printerOffline.id]: printerOffline,
  [printerQueue.id]: printerQueue,
  [printerBoss.id]: printerBoss,
  [printerBossHard.id]: printerBossHard,
};

export const FIGHT_IDS: readonly string[] = Object.keys(FIGHTS);

export function getFight(id: string): FightDefinition | undefined {
  return Object.hasOwn(FIGHTS, id) ? FIGHTS[id] : undefined;
}
