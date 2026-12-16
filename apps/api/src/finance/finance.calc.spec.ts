import { describe, expect, it } from 'vitest';
import { Prisma, TransactionCategory as C, TransactionType as T } from '@lyeph/database';
import { buildSummary } from './finance.calc';

const D = (v: string) => new Prisma.Decimal(v);

describe('buildSummary', () => {
  it('calculates the maize example: 650,000 earned, 380,000 spent', () => {
    const s = buildSummary(
      [
        { type: T.INCOME, total: D('650000') },
        { type: T.EXPENSE, total: D('380000') },
      ],
      [
        { type: T.EXPENSE, category: C.SEEDS, total: D('80000') },
        { type: T.EXPENSE, category: C.LABOUR, total: D('300000') },
        { type: T.INCOME, category: C.CROP_SALES, total: D('650000') },
      ],
    );

    expect(s.income).toBe('650000.00');
    expect(s.expenses).toBe('380000.00');
    expect(s.profit).toBe('270000.00');
    expect(s.marginPercent).toBe('41.5');
  });

  it('sorts expense categories from biggest to smallest', () => {
    const s = buildSummary(
      [{ type: T.EXPENSE, total: D('380000') }],
      [
        { type: T.EXPENSE, category: C.SEEDS, total: D('80000') },
        { type: T.EXPENSE, category: C.LABOUR, total: D('300000') },
      ],
    );
    expect(s.expensesByCategory.map((c) => c.category)).toEqual([C.LABOUR, C.SEEDS]);
  });

  it('shows a loss as a negative profit', () => {
    const s = buildSummary(
      [
        { type: T.INCOME, total: D('100') },
        { type: T.EXPENSE, total: D('250') },
      ],
      [],
    );
    expect(s.profit).toBe('-150.00');
  });

  it('has no margin when there is no income', () => {
    const s = buildSummary([{ type: T.EXPENSE, total: D('500') }], []);
    expect(s.marginPercent).toBeNull();
  });

  it('handles an empty farm', () => {
    const s = buildSummary([], []);
    expect(s.income).toBe('0.00');
    expect(s.expenses).toBe('0.00');
    expect(s.profit).toBe('0.00');
  });

  it('adds money exactly, with no floating point errors', () => {
    const s = buildSummary(
      [{ type: T.INCOME, total: D('0.1').plus(D('0.2')) }],
      [],
    );
    expect(s.income).toBe('0.30');
  });
});