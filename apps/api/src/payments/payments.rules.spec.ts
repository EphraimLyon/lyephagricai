import { createHmac } from 'crypto';
import { describe, expect, it } from 'vitest';
import { PurchaseRequestStatus as S } from '@lyeph/database';
import { paymentReceiptEmail, paymentReceivedEmail } from './payments.emails';
import { canPay, evaluateVerification, makeReference, toKobo, verifyWebhookSignature } from './payments.rules';

describe('toKobo', () => {
  it('converts naira to kobo exactly', () => {
    expect(toKobo('750000.00')).toBe(75_000_000);
    expect(toKobo('25000.50')).toBe(2_500_050);
    expect(toKobo('0.10')).toBe(10);
  });

  it('is not fooled by floating point numbers', () => {
    expect(toKobo(0.1 + 0.2)).toBe(30);
  });

  it('returns a whole number', () => {
    expect(Number.isInteger(toKobo('1234.56'))).toBe(true);
  });
});

describe('makeReference', () => {
  it('uses only characters Paystack allows', () => {
    expect(makeReference()).toMatch(/^LYE-[a-f0-9]{24}$/);
  });

  it('is different every time', () => {
    expect(makeReference()).not.toBe(makeReference());
  });
});

describe('verifyWebhookSignature', () => {
  const secret = 'sk_test_secret';
  const body = JSON.stringify({ event: 'charge.success', data: { reference: 'LYE-abc' } });
  const sign = (text: string, key = secret) => createHmac('sha512', key).update(text).digest('hex');

  it('accepts a correct signature', () => {
    expect(verifyWebhookSignature(body, sign(body), secret)).toBe(true);
  });

  it('works with a Buffer as well as a string', () => {
    expect(verifyWebhookSignature(Buffer.from(body), sign(body), secret)).toBe(true);
  });

  it('accepts an upper-case signature', () => {
    expect(verifyWebhookSignature(body, sign(body).toUpperCase(), secret)).toBe(true);
  });

  it('rejects a signature made with another key', () => {
    expect(verifyWebhookSignature(body, sign(body, 'another-secret'), secret)).toBe(false);
  });

  it('rejects a body that was changed after signing', () => {
    expect(verifyWebhookSignature(body.replace('abc', 'xyz'), sign(body), secret)).toBe(false);
  });

  it('rejects missing pieces', () => {
    expect(verifyWebhookSignature(body, undefined, secret)).toBe(false);
    expect(verifyWebhookSignature(undefined, sign(body), secret)).toBe(false);
    expect(verifyWebhookSignature(body, sign(body), '')).toBe(false);
  });

  it('rejects a signature of the wrong length', () => {
    expect(verifyWebhookSignature(body, 'abc123', secret)).toBe(false);
  });
});

describe('evaluateVerification', () => {
  const expected = { amountKobo: 75_000_000, currency: 'NGN' };

  it('accepts a successful payment of the right amount', () => {
    expect(evaluateVerification({ status: 'success', amount: 75_000_000, currency: 'NGN' }, expected)).toBe('SUCCESS');
  });

  it('flags a successful payment of the wrong amount', () => {
    expect(evaluateVerification({ status: 'success', amount: 7_500_000, currency: 'NGN' }, expected)).toBe('MISMATCH');
  });

  it('flags a successful payment in the wrong currency', () => {
    expect(evaluateVerification({ status: 'success', amount: 75_000_000, currency: 'USD' }, expected)).toBe('MISMATCH');
  });

  it('treats failed and reversed payments as failed', () => {
    expect(evaluateVerification({ status: 'failed', amount: 0, currency: 'NGN' }, expected)).toBe('FAILED');
    expect(evaluateVerification({ status: 'reversed', amount: 0, currency: 'NGN' }, expected)).toBe('FAILED');
  });

  it('keeps abandoned and in-progress payments pending', () => {
    for (const status of ['abandoned', 'ongoing', 'pending', 'queued']) {
      expect(evaluateVerification({ status, amount: 0, currency: 'NGN' }, expected)).toBe('PENDING');
    }
  });
});

describe('canPay', () => {
  it('allows an accepted, unpaid request', () => {
    expect(canPay(S.ACCEPTED, null)).toBeNull();
  });

  it('refuses a request the farmer has not accepted yet', () => {
    expect(canPay(S.PENDING, null)).toMatch(/once the farmer accepts/);
    expect(canPay(S.DECLINED, null)).toMatch(/once the farmer accepts/);
    expect(canPay(S.CANCELLED, null)).toMatch(/once the farmer accepts/);
  });

  it('refuses a request that is already paid', () => {
    expect(canPay(S.ACCEPTED, new Date())).toMatch(/already paid/);
  });
});

describe('payment emails', () => {
  const deal = { cropName: 'Maize', quantity: '30.00', unit: 'bag', total: '750000.00' };

  it('tells the farmer who paid how much', () => {
    const e = paymentReceivedEmail({ ...deal, buyerName: 'Ada Obi' });
    expect(e.subject).toBe('Payment received for Maize');
    expect(e.lines[0]).toContain('Ada Obi paid');
    expect(e.lines[0]).toContain('750,000');
  });

  it('gives the buyer a receipt with the reference', () => {
    const e = paymentReceiptEmail({ ...deal, sellerName: 'Chidi Eze', reference: 'LYE-abc' });
    expect(e.subject).toBe('Payment receipt for Maize');
    expect(e.lines.join(' ')).toContain('LYE-abc');
  });
});