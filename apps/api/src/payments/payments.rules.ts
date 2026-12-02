import { createHmac, randomBytes, timingSafeEqual } from 'crypto';
import { Prisma, PurchaseRequestStatus } from '@lyeph/database';

// Pure functions: no database, no network, no framework. Easy to unit test.

// Paystack wants the smallest currency unit. 750000.00 naira = 75000000 kobo.
export const toKobo = (amount: string | number | Prisma.Decimal): number =>
  new Prisma.Decimal(amount).times(100).toDecimalPlaces(0).toNumber();

// Paystack allows letters, digits, dash, dot and equals sign in a reference.
export const makeReference = (): string => `LYE-${randomBytes(12).toString('hex')}`;

// Paystack signs the RAW body with HMAC-SHA512 (hex) using your secret key.
export function verifyWebhookSignature(
  rawBody: Buffer | string | undefined,
  signature: string | undefined,
  secret: string,
): boolean {
  if (!rawBody || !signature || !secret) return false;

  const expected = Buffer.from(createHmac('sha512', secret).update(rawBody).digest('hex'), 'utf8');
  const received = Buffer.from(signature.trim().toLowerCase(), 'utf8');

  return expected.length === received.length && timingSafeEqual(expected, received);
}

export type Verdict = 'SUCCESS' | 'FAILED' | 'PENDING' | 'MISMATCH';

// Decides what a Paystack verification result means for the payment we expect.
// MISMATCH means Paystack says "paid", but not the amount or currency we asked for.
export function evaluateVerification(
  tx: { status: string; amount: number; currency: string },
  expected: { amountKobo: number; currency: string },
): Verdict {
  switch (tx.status) {
    case 'success':
      return tx.amount === expected.amountKobo && tx.currency === expected.currency ? 'SUCCESS' : 'MISMATCH';
    case 'failed':
    case 'reversed':
      return 'FAILED';
    default:
      return 'PENDING'; // abandoned, ongoing, pending, queued: the buyer may still pay
  }
}

// Returns an error message, or null when the buyer may pay.
export function canPay(status: PurchaseRequestStatus, paidAt: Date | null): string | null {
  if (paidAt) return 'This request is already paid.';
  if (status !== PurchaseRequestStatus.ACCEPTED) return 'You can pay once the farmer accepts your request.';
  return null;
}