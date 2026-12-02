import { describe, expect, it } from 'vitest';
import { LivestockRecordType as R } from '@lyeph/database';
import { buildEggStats, usesCount, validateRecord } from './livestock.rules';

const day = (iso: string) => new Date(`${iso}T00:00:00Z`);
const now = new Date('2026-12-03T12:00:00Z');

describe('buildEggStats', () => {
  it('reports zeros and no laying rate when nothing was recorded', () => {
    expect(buildEggStats([], 500, now)).toEqual({ total: 0, recordedDays: 0, perDay: 0, layingRate: null });
  });

  it('adds up the week and works out the laying rate', () => {
    const stats = buildEggStats(
      [
        { date: day('2026-12-01'), count: 400 },
        { date: day('2026-12-02'), count: 410 },
        { date: day('2026-12-03'), count: 390 },
      ],
      500,
      now,
    );
    expect(stats.total).toBe(1200);
    expect(stats.recordedDays).toBe(3);
    expect(stats.perDay).toBe(400);
    expect(stats.layingRate).toBe(80);
  });

  it('ignores records older than the window and records dated in the future', () => {
    const stats = buildEggStats(
      [
        { date: day('2026-11-20'), count: 999 },
        { date: day('2026-12-02'), count: 100 },
        { date: day('2026-12-04'), count: 999 },
      ],
      100,
      now,
    );
    expect(stats.total).toBe(100);
    expect(stats.recordedDays).toBe(1);
  });

  it('counts two collections on the same day as one day', () => {
    const stats = buildEggStats(
      [
        { date: day('2026-12-02'), count: 150 },
        { date: day('2026-12-02'), count: 150 },
      ],
      300,
      now,
    );
    expect(stats.total).toBe(300);
    expect(stats.recordedDays).toBe(1);
    expect(stats.layingRate).toBe(100);
  });

  it('has no laying rate when there are no birds left', () => {
    const stats = buildEggStats([{ date: day('2026-12-02'), count: 50 }], 0, now);
    expect(stats.total).toBe(50);
    expect(stats.layingRate).toBeNull();
  });

  it('ignores records without a number', () => {
    expect(buildEggStats([{ date: day('2026-12-02'), count: null }], 100, now).total).toBe(0);
  });
});

describe('egg collection records', () => {
  it('needs the number of eggs', () => {
    expect(validateRecord(R.EGG_COLLECTION)).toMatch(/number of eggs/);
    expect(validateRecord(R.EGG_COLLECTION, 0)).toMatch(/number of eggs/);
    expect(validateRecord(R.EGG_COLLECTION, 380)).toBeNull();
  });

  it('stores a number, like animals removed', () => {
    expect(usesCount(R.EGG_COLLECTION)).toBe(true);
    expect(usesCount(R.MORTALITY)).toBe(true);
    expect(usesCount(R.SALE)).toBe(true);
    expect(usesCount(R.FEEDING)).toBe(false);
  });
});