import { describe, expect, it } from 'vitest';
import { Prisma, TransactionType as T } from '@lyeph/database';
import { buildTrend, lastMonths, sumByType } from './dashboard.calc';

const D = (v: string) => new Prisma.Decimal(v);

describe('lastMonths', () => {
  it('returns the last 3 months ending with the current one', () => {
    expect(lastMonths(3, new Date('2026-11-30T12:00:00Z'))).toEqual(['2026-09', '2026-10', '2026-11']);
  });

  it('wraps back across the new year', () => {
    expect(lastMonths(3, new Date('2026-01-15T00:00:00Z'))).toEqual(['2025-11', '2025-12', '2026-01']);
  });
});

describe('buildTrend', () => {
  const months = ['2026-09', '2026-10', '2026-11'];

  it('fills months with no activity with zero', () => {
    const t = buildTrend([], months);
    expect(t).toHaveLength(3);
    expect(t[0]).toEqual({ month: '2026-09', income: '0.00', expenses: '0.00' });
  });

  it('puts each row in the right month and type', () => {
    const t = buildTrend(
      [
        { month: new Date('2026-10-01T00:00:00Z'), type: 'INCOME', total: D('500') },
        { month: new Date('2026-10-01T00:00:00Z'), type: 'EXPENSE', total: D('200') },
        { month: new Date('2026-11-01T00:00:00Z'), type: 'EXPENSE', total: '75.50' },
      ],
      months,
    );
    expect(t[1]).toEqual({ month: '2026-10', income: '500.00', expenses: '200.00' });
    expect(t[2]).toEqual({ month: '2026-11', income: '0.00', expenses: '75.50' });
  });
});

describe('sumByType', () => {
  it('adds up only the requested type', () => {
    const rows = [
      { type: T.INCOME, total: D('100') },
      { type: T.INCOME, total: D('50') },
      { type: T.EXPENSE, total: D('30') },
    ];
    expect(sumByType(rows, T.INCOME).toFixed(2)).toBe('150.00');
    expect(sumByType(rows, T.EXPENSE).toFixed(2)).toBe('30.00');
  });

  it('returns zero when there are no rows', () => {
    expect(sumByType([], T.INCOME).toFixed(2)).toBe('0.00');
  });
});