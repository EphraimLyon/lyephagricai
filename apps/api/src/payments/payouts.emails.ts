import { EmailContent } from '../marketplace/marketplace.emails';

const ngn = (v: string | number) =>
  new Intl.NumberFormat('en-NG', { style: 'currency', currency: 'NGN' }).format(Number(v));

export function deliveryConfirmedEmail(d: { buyerName: string; cropName: string; amount: string | number }): EmailContent {
  return {
    subject: `Delivery confirmed for ${d.cropName}`,
    heading: 'Your buyer confirmed delivery',
    lines: [`${d.buyerName} confirmed they received ${d.cropName}.`, `Your payout of ${ngn(d.amount)} is being sent to your bank account.`],
    ctaLabel: 'View payouts',
    ctaPath: '/payouts',
  };
}

export function payoutNeedsAccountEmail(d: { cropName: string; amount: string | number }): EmailContent {
  return {
    subject: 'Add your bank account to receive your payout',
    heading: 'Your payout is waiting for you',
    lines: [
      `Your buyer confirmed delivery of ${d.cropName}, and ${ngn(d.amount)} is ready to be paid out.`,
      'Add your bank account and we will send it straight away.',
    ],
    ctaLabel: 'Add bank account',
    ctaPath: '/payouts',
  };
}

export function payoutSentEmail(d: { cropName: string; amount: string | number; bankName: string; last4: string }): EmailContent {
  return {
    subject: `Your payout for ${d.cropName} was sent`,
    heading: 'Your payout was sent',
    lines: [
      `We sent ${ngn(d.amount)} to your ${d.bankName} account ending in ${d.last4}.`,
      'It can take a few minutes for your bank to show it.',
    ],
    ctaLabel: 'View payouts',
    ctaPath: '/payouts',
  };
}

export function bankAccountChangedEmail(d: { bankName: string; last4: string }): EmailContent {
  return {
    subject: 'Your payout account was changed',
    heading: 'Your payout account was changed',
    lines: [
      `Your payout account is now ${d.bankName}, ending in ${d.last4}.`,
      'If this was not you, change your password straight away and contact us.',
    ],
    ctaLabel: 'Review account',
    ctaPath: '/payouts',
  };
}