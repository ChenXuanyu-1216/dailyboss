import { describe, expect, it } from 'vitest';
import { levelSceneCopy, sceneCopy } from '../src/ui/copy';

const VENDING_STATUS = { perfect: '出货完成', normal: '出货完成（有点凹）', failure: '待机' };

describe('sceneCopy', () => {
  it("no labels gives the scene's wording", () => {
    expect(sceneCopy('printer')).toEqual({
      device: '打印机状态',
      fallback: '打印机示意',
      status: { perfect: '打印完成', normal: '打印完成（有损）', failure: '待机' },
      delivered: '打印成功',
    });
  });

  it('labels replace device, delivered and status', () => {
    const copy = sceneCopy('printer', {
      device: '复印机状态',
      delivered: '复印成功',
      status: { perfect: 'A', normal: 'B', failure: 'C' },
    });
    expect(copy).toEqual({
      device: '复印机状态',
      fallback: '打印机示意',
      status: { perfect: 'A', normal: 'B', failure: 'C' },
      delivered: '复印成功',
    });
  });

  it('falls back field by field', () => {
    const delivered = sceneCopy('vending', { delivered: '取到了' });
    expect(delivered.delivered).toBe('取到了');
    expect(delivered.device).toBe('售货机状态');
    expect(delivered.status).toEqual(VENDING_STATUS);

    const normal = sceneCopy('vending', { status: { normal: 'X' } });
    expect(normal.status).toEqual({ ...VENDING_STATUS, normal: 'X' });
  });
});

describe('levelSceneCopy (review #6)', () => {
  it("passes a level's labels through to the scene wording", () => {
    const copy = levelSceneCopy({ sceneId: 'vending', labels: { device: '冷饮机状态' } });
    expect(copy.device).toBe('冷饮机状态');
    expect(copy.delivered).toBe('出货成功');
  });

  it('a level without labels gets the scene wording', () => {
    expect(levelSceneCopy({ sceneId: 'printer' })).toEqual(sceneCopy('printer'));
  });
});
