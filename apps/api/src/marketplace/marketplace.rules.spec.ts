import { describe, expect, it } from 'vitest';
import { PurchaseRequestStatus as S } from '@lyeph/database';
import { calcTotal, canTransition, checkQuantity, contactVisible } from './marketplace.rules';

describe('canTransition', () => {
  it('lets the seller accept or decline a pending request', () => {
    expect(canTransition(S.PENDING, S.ACCEPTED, 'SELLER')).toBe(true);
    expect(canTransition(S.PENDING, S.DECLINED, 'SELLER')).toBe(true);
  });

  it('lets the buyer cancel a pending request', () => {
    expect(canTransition(S.PENDING, S.CANCELLED, 'BUYER')).toBe(true);
  });

  it('stops the buyer from accepting and the seller from cancelling', () => {
    expect(canTransition(S.PENDING, S.ACCEPTED, 'BUYER')).toBe(false);
    expect(canTransition(S.PENDING, S.CANCELLED, 'SELLER')).toBe(false);
  });

  it('does not allow changes once a request is settled', () => {
    expect(canTransition(S.ACCEPTED, S.CANCELLED, 'BUYER')).toBe(false);
    expect(canTransition(S.DECLINED, S.ACCEPTED, 'SELLER')).toBe(false);
    expect(canTransition(S.CANCELLED, S.ACCEPTED, 'SELLER')).toBe(false);
  });
});

describe('calcTotal', () => {
  it('multiplies price by quantity', () => {
    expect(calcTotal('1500.50', '10').toFixed(2)).toBe('15005.00');
  });

  it('is exact, with no floating point errors', () => {
    expect(calcTotal('0.10', '3').toFixed(2)).toBe('0.30');
  });

  it('rounds to 2 decimal places', () => {
    expect(calcTotal('0.333', '3').toFixed(2)).toBe('1.00');
  });
});

describe('checkQuantity', () => {
  it('accepts a quantity that is available', () => {
    expect(checkQuantity('10', '25.5')).toBeNull();
    expect(checkQuantity('25.5', '25.5')).toBeNull();
  });

  it('rejects more than is available', () => {
    expect(checkQuantity('30', '20')).toMatch(/Only 20 available/);
  });

  it('rejects zero or negative quantities', () => {
    expect(checkQuantity('0', '20')).toMatch(/greater than zero/);
    expect(checkQuantity('-5', '20')).toMatch(/greater than zero/);
  });
});

describe('contactVisible', () => {
  it('only shows contact details after acceptance', () => {
    expect(contactVisible(S.ACCEPTED)).toBe(true);
    expect(contactVisible(S.PENDING)).toBe(false);
    expect(contactVisible(S.DECLINED)).toBe(false);
    expect(contactVisible(S.CANCELLED)).toBe(false);
  });
});