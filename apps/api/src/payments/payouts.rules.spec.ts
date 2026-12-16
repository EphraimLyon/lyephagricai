import { describe, expect, it } from 'vitest';
import { PayoutStatus as P } from '@lyeph/database';
import {
  calcPayout,
  canConfirmDelivery,
  canRetry,
  friendlyTransferError,
  isValidAccountNumber,
  mapTransferStatus,
  maskAccount,
  payoutReference,
} from './payouts.rules';
import { bankAccountChangedEmail, deliveryConfirmedEmail, payoutNeedsAccountEmail, payoutSentEmail } from './payouts.emails';

describe('calcPayout', () => {
  it('pays the farmer everything when there is no fee', () => {
    const p = calcPayout('750000.00', 0);
    expect(p.fee.toFixed(2)).toBe('0.00');
    expect(p.net.toFixed(2)).toBe('750000.00');
  });

  it('takes the platform fee off the top', () => {
    const p = calcPayout('750000.00', 5);
    expect(p.fee.toFixed(2)).toBe('37500.00');
    expect(p.net.toFixed(2)).toBe('712500.00');
  });

  it('keeps fee and payout adding up to the total, even after rounding', () => {
    const p = calcPayout('333.33', 3);
    expect(p.fee.plus(p.net).toFixed(2)).toBe('333.33');
  });

  it('rejects fees that make no sense', () => {
    expect(() => calcPayout('100', -1)).toThrow(RangeError);
    expect(() => calcPayout('100', 100)).toThrow(RangeError);
    expect(() => calcPayout('100', Number.NaN)).toThrow(RangeError);
  });
});

describe('payoutReference', () => {
  it('follows the Paystack transfer reference rules', () => {
    const ref = payoutReference();
    expect(ref).toMatch(/^[a-z0-9_-]+$/);
    expect(ref.length).toBeGreaterThanOrEqual(16);
    expect(ref.length).toBeLessThanOrEqual(50);
  });

  it('is different every time', () => {
    expect(payoutReference()).not.toBe(payoutReference());
  });
});

describe('account numbers', () => {
  it('accepts exactly 10 digits', () => {
    expect(isValidAccountNumber('0123456789')).toBe(true);
  });

  it('rejects anything else', () => {
    expect(isValidAccountNumber('012345678')).toBe(false);
    expect(isValidAccountNumber('01234567890')).toBe(false);
    expect(isValidAccountNumber('01234a6789')).toBe(false);
    expect(isValidAccountNumber('')).toBe(false);
  });

  it('shows only the last four digits', () => {
    expect(maskAccount('0123456789')).toBe('******6789');
  });
});

describe('canConfirmDelivery', () => {
  it('allows a paid order that has not been confirmed', () => {
    expect(canConfirmDelivery(new Date(), null)).toBeNull();
  });

  it('refuses before payment', () => {
    expect(canConfirmDelivery(null, null)).toMatch(/after you have paid/);
  });

  it('refuses a second confirmation', () => {
    expect(canConfirmDelivery(new Date(), new Date())).toMatch(/already confirmed/);
  });
});

describe('mapTransferStatus', () => {
  it('maps success to paid', () => {
    expect(mapTransferStatus('success')).toBe('PAID');
  });

  it('maps failed and reversed to failed', () => {
    expect(mapTransferStatus('failed')).toBe('FAILED');
    expect(mapTransferStatus('reversed')).toBe('FAILED');
  });

  it('keeps everything else in progress', () => {
    for (const s of ['pending', 'otp', 'received', 'processing', 'something-new']) {
      expect(mapTransferStatus(s)).toBe('PROCESSING');
    }
  });
});

describe('canRetry', () => {
  it('allows pending and failed payouts only', () => {
    expect(canRetry(P.PENDING)).toBe(true);
    expect(canRetry(P.FAILED)).toBe(true);
    expect(canRetry(P.PROCESSING)).toBe(false);
    expect(canRetry(P.PAID)).toBe(false);
  });
});

describe('friendlyTransferError', () => {
  it('hides our balance problems from farmers', () => {
    const msg = friendlyTransferError('Your balance is not enough to fulfil this request');
    expect(msg).toBe('Payouts are temporarily delayed. We will retry shortly.');
    expect(msg).not.toMatch(/balance/i);
  });

  it('points to the bank details when the account is the problem', () => {
    expect(friendlyTransferError('Invalid recipient')).toMatch(/bank details/);
  });

  it('falls back to a generic message', () => {
    expect(friendlyTransferError(undefined)).toMatch(/retry/);
    expect(friendlyTransferError('Something odd happened')).toMatch(/retry/);
  });
});

describe('payout emails', () => {
  it('tells the farmer delivery was confirmed', () => {
    const e = deliveryConfirmedEmail({ buyerName: 'Ada Obi', cropName: 'Maize', amount: '712500.00' });
    expect(e.subject).toBe('Delivery confirmed for Maize');
    expect(e.lines.join(' ')).toContain('712,500');
    expect(e.ctaPath).toBe('/payouts');
  });

  it('asks for a bank account when there is none', () => {
    const e = payoutNeedsAccountEmail({ cropName: 'Maize', amount: '750000.00' });
    expect(e.subject).toBe('Add your bank account to receive your payout');
  });

  it('names the bank and the last four digits when the payout is sent', () => {
    const e = payoutSentEmail({ cropName: 'Maize', amount: '750000.00', bankName: 'Test Bank', last4: '6789' });
    expect(e.lines[0]).toContain('Test Bank');
    expect(e.lines[0]).toContain('6789');
  });

  it('warns the farmer when the account changes', () => {
    const e = bankAccountChangedEmail({ bankName: 'Test Bank', last4: '6789' });
    expect(e.subject).toBe('Your payout account was changed');
    expect(e.lines.join(' ')).toMatch(/not you/);
  });
});