import { describe, expect, it } from 'vitest';
import { TransactionCategory as C, TransactionType as T } from '@lyeph/database';
import { isCategoryAllowed, validateLinks } from './finance.constants';

describe('isCategoryAllowed', () => {
  it('allows expense categories for expenses', () => {
    expect(isCategoryAllowed(T.EXPENSE, C.SEEDS)).toBe(true);
    expect(isCategoryAllowed(T.EXPENSE, C.LABOUR)).toBe(true);
  });

  it('allows income categories for income', () => {
    expect(isCategoryAllowed(T.INCOME, C.CROP_SALES)).toBe(true);
  });

  it('rejects an income category on an expense', () => {
    expect(isCategoryAllowed(T.EXPENSE, C.CROP_SALES)).toBe(false);
  });

  it('rejects an expense category on income', () => {
    expect(isCategoryAllowed(T.INCOME, C.FERTILISER)).toBe(false);
  });
});

describe('validateLinks', () => {
  it('accepts no link', () => {
    expect(validateLinks()).toBeNull();
  });

  it('accepts a crop cycle only', () => {
    expect(validateLinks('crop-1')).toBeNull();
  });

  it('accepts a livestock batch only', () => {
    expect(validateLinks(undefined, 'batch-1')).toBeNull();
  });

  it('rejects both at once', () => {
    expect(validateLinks('crop-1', 'batch-1')).toMatch(/not both/);
  });
});