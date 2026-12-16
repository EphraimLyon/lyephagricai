import { randomBytes } from 'crypto';
import { PayoutStatus, Prisma } from '@lyeph/database';

// Pure functions: no database, no network, no framework. Easy to unit test.

type Num = string | number | Prisma.Decimal;

export const NO_ACCOUNT_NOTE = 'Add your bank account to receive this payout.';

// Splits what the buyer paid into the platform fee and what the farmer receives.
export function calcPayout(gross: Num, feePercent: number) {
  if (!Number.isFinite(feePercent) || feePercent < 0 || feePercent >= 100) {
    throw new RangeError('Fee percent must be at least 0 and below 100');
  }
  const total = new Prisma.Decimal(gross).toDecimalPlaces(2);
  const fee = total.times(feePercent).div(100).toDecimalPlaces(2);
  return { gross: total, fee, net: total.minus(fee) };
}

// Paystack transfer references: lowercase letters, digits, "_" and "-", 16 to 50 characters.
export const payoutReference = (): string => `lyeph-payout-${randomBytes(12).toString('hex')}`;

// Nigerian bank account numbers (NUBAN) are exactly 10 digits.
export const isValidAccountNumber = (value: string): boolean => /^\d{10}$/.test(value);

export const maskAccount = (accountNumber: string): string => `******${accountNumber.slice(-4)}`;

// Returns an error message, or null when the buyer may confirm delivery.
export function canConfirmDelivery(paidAt: Date | null, deliveredAt: Date | null): string | null {
  if (deliveredAt) return 'You have already confirmed this delivery.';
  if (!paidAt) return 'You can confirm delivery after you have paid.';
  return null;
}

export const canRetry = (status: PayoutStatus): boolean =>
  status === PayoutStatus.PENDING || status === PayoutStatus.FAILED;

// What a Paystack transfer status means for us.
//   success            -> paid
//   failed / reversed  -> failed (a reversal returns the money to our Paystack balance)
//   anything else      -> still in progress (pending, otp, received, processing...)
export function mapTransferStatus(status: string): 'PAID' | 'FAILED' | 'PROCESSING' {
  if (status === 'success') return 'PAID';
  if (status === 'failed' || status === 'reversed') return 'FAILED';
  return 'PROCESSING';
}

// Farmers should never see our internal Paystack messages (for example, our balance).
export function friendlyTransferError(detail?: string): string {
  if (detail && /balance/i.test(detail)) return 'Payouts are temporarily delayed. We will retry shortly.';
  if (detail && /recipient|account/i.test(detail)) return 'Your bank details could not be used. Please enter them again.';
  return 'The bank transfer could not be started. You can retry in a moment.';
}