import { describe, expect, it } from 'vitest';
import { LivestockRecordType as R } from '@lyeph/database';
import { buildStats, validateRecord } from './livestock.rules';

describe('buildStats', () => {
  it('subtracts mortality and sales from the starting count', () => {
    const s = buildStats(500, [
      { type: R.MORTALITY, total: 12 },
      { type: R.SALE, total: 100 },
    ]);
    expect(s.current).toBe(388);
    expect(s.mortality).toBe(12);
    expect(s.sold).toBe(100);
    expect(s.mortalityRate).toBe(2.4);
  });

  it('keeps the full count when nothing has been removed', () => {
    expect(buildStats(200, []).current).toBe(200);
  });

  it('treats null totals as zero', () => {
    expect(buildStats(50, [{ type: R.MORTALITY, total: null }]).current).toBe(50);
  });

  it('never goes below zero', () => {
    expect(buildStats(10, [{ type: R.SALE, total: 15 }]).current).toBe(0);
  });

  it('does not divide by zero', () => {
    expect(buildStats(0, []).mortalityRate).toBe(0);
  });
});

describe('validateRecord', () => {
  it('requires a count for mortality', () => {
    expect(validateRecord(R.MORTALITY)).toMatch(/required/);
  });

  it('requires a count for sales', () => {
    expect(validateRecord(R.SALE, 0)).toMatch(/required/);
  });

  it('accepts mortality with a count', () => {
    expect(validateRecord(R.MORTALITY, 5)).toBeNull();
  });

  it('does not need a count for feeding or vaccination', () => {
    expect(validateRecord(R.FEEDING)).toBeNull();
    expect(validateRecord(R.VACCINATION)).toBeNull();
  });
});