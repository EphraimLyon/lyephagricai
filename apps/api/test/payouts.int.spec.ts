import { createHmac } from 'crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { BadRequestException, Logger, NotFoundException } from '@nestjs/common';
import { PayoutStatus, RoleCode } from '@lyeph/database';
import {
  PAYSTACK_SECRET,
  TEST_PASSWORD,
  createTestPrisma,
  ensureRoles,
  makeFarm,
  makeServices,
  makeUser,
  resetDb,
} from './helpers';

const prisma = createTestPrisma();
let svc: ReturnType<typeof makeServices>;

const KOBO = 75_000_000; // 30 bags at 25,000 naira = 750,000 naira
const ACCOUNT = { bankCode: '057', accountNumber: '0123456789', password: TEST_PASSWORD };

beforeAll(async () => {
  await ensureRoles(prisma);
});

beforeEach(async () => {
  await resetDb(prisma);
  svc = makeServices(prisma);
});

afterAll(async () => {
  await prisma.$disconnect();
});

// Keeps expected error messages out of the test output.
function silenceLogs() {
  const spies = [vi.spyOn(Logger.prototype, 'error'), vi.spyOn(Logger.prototype, 'warn')];
  spies.forEach((s) => s.mockImplementation(() => undefined));
  return () => spies.forEach((s) => s.mockRestore());
}

// A farmer, a buyer, and an order that the buyer has already paid for.
async function paidOrder() {
  const seller = await makeUser(prisma, { roles: [RoleCode.FARMER], firstName: 'Chidi' });
  const buyer = await makeUser(prisma, { roles: [RoleCode.BUYER], firstName: 'Ada' });
  const farm = await makeFarm(prisma, seller.id);
  const listing = await svc.market.createListing(seller.id, {
    cropName: 'Maize',
    unit: 'bag',
    quantity: 100,
    pricePerUnit: 25000,
    state: 'Osun',
    farmId: farm.id,
  });
  const request = await svc.market.createRequest(buyer.id, listing.id, { quantity: 30 });
  await svc.market.accept(seller.id, request.id);
  const { reference } = await svc.payments.start(buyer.id, request.id);
  svc.paystack.pay(reference, KOBO);
  await svc.payments.verifyForBuyer(buyer.id, reference);
  svc.mail.notifications.length = 0; // only look at payout emails from here on
  return { seller, buyer, request };
}

const payoutOf = (requestId: string) => prisma.payout.findUniqueOrThrow({ where: { requestId } });
const emailsTo = (address: string | null) => svc.mail.notifications.filter((n) => n.to === address);
const sign = (body: string) => createHmac('sha512', PAYSTACK_SECRET).update(body).digest('hex');
const transferEvent = (event: string, reference: string) =>
  JSON.stringify({ event, data: { reference, status: event.split('.')[1] } });

describe('the farmer bank account', () => {
  it('lists the banks, and remembers the list', async () => {
    const first = await svc.payouts.banks();
    await svc.payouts.banks();

    expect(first.map((b) => b.name)).toEqual(['Other Bank', 'Test Bank']);
    expect(svc.paystack.listBanksCalls).toBe(1);
  });

  it('saves the account with the name from the bank, and hides the number', async () => {
    const seller = await makeUser(prisma, { roles: [RoleCode.FARMER] });

    const saved = await svc.payouts.saveAccount(seller.id, ACCOUNT);

    expect(saved).toEqual({ bankName: 'Test Bank', accountName: 'TEST ACCOUNT HOLDER', accountNumber: '******6789' });
    expect(svc.paystack.recipients).toEqual([
      { name: 'TEST ACCOUNT HOLDER', accountNumber: '0123456789', bankCode: '057' },
    ]);
    const row = await prisma.payoutAccount.findUniqueOrThrow({ where: { userId: seller.id } });
    expect(row.recipientCode).toMatch(/^RCP_test_/);
    expect(await svc.payouts.getAccount(seller.id)).toEqual(saved);
  });

  it('needs the correct password', async () => {
    const seller = await makeUser(prisma, { roles: [RoleCode.FARMER] });

    await expect(svc.payouts.saveAccount(seller.id, { ...ACCOUNT, password: 'wrong-password' })).rejects.toThrow(
      /password is incorrect/,
    );
    expect(await prisma.payoutAccount.count()).toBe(0);
    expect(svc.paystack.recipients).toHaveLength(0);
  });

  it('rejects a malformed account number, or a bank that is not in the list', async () => {
    const seller = await makeUser(prisma, { roles: [RoleCode.FARMER] });

    await expect(svc.payouts.saveAccount(seller.id, { ...ACCOUNT, accountNumber: '12345' })).rejects.toThrow(
      /10-digit/,
    );
    await expect(svc.payouts.saveAccount(seller.id, { ...ACCOUNT, bankCode: '999' })).rejects.toThrow(
      /Choose your bank/,
    );
    expect(await prisma.payoutAccount.count()).toBe(0);
  });

  it('rejects an account the bank cannot find', async () => {
    const quiet = silenceLogs();
    const seller = await makeUser(prisma, { roles: [RoleCode.FARMER] });
    svc.paystack.failResolve = true;

    await expect(svc.payouts.saveAccount(seller.id, ACCOUNT)).rejects.toThrow(/could not find that account/);
    expect(await prisma.payoutAccount.count()).toBe(0);
    quiet();
  });

  it('emails the farmer when the account is replaced, but not when it is first added', async () => {
    const seller = await makeUser(prisma, { roles: [RoleCode.FARMER] });

    await svc.payouts.saveAccount(seller.id, ACCOUNT);
    expect(emailsTo(seller.email)).toHaveLength(0);

    await svc.payouts.saveAccount(seller.id, { ...ACCOUNT, bankCode: '058', accountNumber: '9876543210' });
    expect(emailsTo(seller.email).map((m) => m.subject)).toEqual(['Your payout account was changed']);
  });
});

describe('confirming delivery', () => {
  it('is only allowed after the buyer has paid', async () => {
    const seller = await makeUser(prisma, { roles: [RoleCode.FARMER] });
    const buyer = await makeUser(prisma, { roles: [RoleCode.BUYER] });
    const listing = await svc.market.createListing(seller.id, {
      cropName: 'Yam',
      unit: 'kg',
      quantity: 50,
      pricePerUnit: 1000,
      state: 'Osun',
    });
    const request = await svc.market.createRequest(buyer.id, listing.id, { quantity: 10 });
    await svc.market.accept(seller.id, request.id);

    await expect(svc.payouts.confirmDelivery(buyer.id, request.id)).rejects.toThrow(/after you have paid/);
    expect(await prisma.payout.count()).toBe(0);
  });

  it('can only be done by the buyer of that order', async () => {
    const { seller, request } = await paidOrder();
    const stranger = await makeUser(prisma, { roles: [RoleCode.BUYER] });

    await expect(svc.payouts.confirmDelivery(stranger.id, request.id)).rejects.toThrow(NotFoundException);
    await expect(svc.payouts.confirmDelivery(seller.id, request.id)).rejects.toThrow(NotFoundException);
    expect(await prisma.payout.count()).toBe(0);
  });

  it('pays the farmer the full amount, to their saved account, when there is no fee', async () => {
    const { seller, buyer, request } = await paidOrder();
    await svc.payouts.saveAccount(seller.id, ACCOUNT);

    const result = await svc.payouts.confirmDelivery(buyer.id, request.id);

    expect(result).toEqual({ confirmed: true, payoutStatus: PayoutStatus.PAID });
    const payout = await payoutOf(request.id);
    expect(payout.amount.toFixed(2)).toBe('750000.00');
    expect(payout.feeAmount.toFixed(2)).toBe('0.00');
    expect(payout.paidAt).not.toBeNull();
    expect(svc.paystack.transfers).toHaveLength(1);
    expect(svc.paystack.transfers[0]).toMatchObject({
      amountKobo: KOBO,
      reference: payout.reference,
      recipientCode: 'RCP_test_1',
    });
    expect((await prisma.purchaseRequest.findUniqueOrThrow({ where: { id: request.id } })).deliveredAt).not.toBeNull();
  });

  it('emails the farmer when delivery is confirmed and again when the payout is sent', async () => {
    const { seller, buyer, request } = await paidOrder();
    await svc.payouts.saveAccount(seller.id, ACCOUNT);
    await svc.payouts.confirmDelivery(buyer.id, request.id);

    expect(emailsTo(seller.email).map((m) => m.subject)).toEqual([
      'Delivery confirmed for Maize',
      'Your payout for Maize was sent',
    ]);
  });

  it('takes the platform fee off the payout', async () => {
    svc = makeServices(prisma, { PLATFORM_FEE_PERCENT: '5' });
    const { seller, buyer, request } = await paidOrder();
    await svc.payouts.saveAccount(seller.id, ACCOUNT);

    await svc.payouts.confirmDelivery(buyer.id, request.id);

    const payout = await payoutOf(request.id);
    expect(payout.grossAmount.toFixed(2)).toBe('750000.00');
    expect(payout.feeAmount.toFixed(2)).toBe('37500.00');
    expect(payout.amount.toFixed(2)).toBe('712500.00');
    expect(svc.paystack.transfers[0].amountKobo).toBe(71_250_000);
  });

  it('cannot be confirmed twice', async () => {
    const { seller, buyer, request } = await paidOrder();
    await svc.payouts.saveAccount(seller.id, ACCOUNT);

    await svc.payouts.confirmDelivery(buyer.id, request.id);
    await expect(svc.payouts.confirmDelivery(buyer.id, request.id)).rejects.toThrow(/already confirmed/);

    expect(await prisma.payout.count()).toBe(1);
    expect(svc.paystack.transfers).toHaveLength(1);
  });

  it('creates one payout and sends one transfer when confirmed twice at the same moment', async () => {
    const { seller, buyer, request } = await paidOrder();
    await svc.payouts.saveAccount(seller.id, ACCOUNT);

    const results = await Promise.allSettled([
      svc.payouts.confirmDelivery(buyer.id, request.id),
      svc.payouts.confirmDelivery(buyer.id, request.id),
    ]);

    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(await prisma.payout.count()).toBe(1);
    expect(svc.paystack.transfers).toHaveLength(1);
  });

  it('keeps the payout waiting when the farmer has no bank account, and says so', async () => {
    const { seller, buyer, request } = await paidOrder();

    const result = await svc.payouts.confirmDelivery(buyer.id, request.id);

    expect(result.payoutStatus).toBe(PayoutStatus.PENDING);
    expect((await payoutOf(request.id)).failureReason).toMatch(/bank account/);
    expect(svc.paystack.transfers).toHaveLength(0);
    expect(emailsTo(seller.email).map((m) => m.subject)).toEqual(['Add your bank account to receive your payout']);
  });

  it('sends the waiting payout as soon as the farmer adds a bank account', async () => {
    const { seller, buyer, request } = await paidOrder();
    await svc.payouts.confirmDelivery(buyer.id, request.id);

    await svc.payouts.saveAccount(seller.id, ACCOUNT);

    expect((await payoutOf(request.id)).status).toBe(PayoutStatus.PAID);
    expect(svc.paystack.transfers).toHaveLength(1);
  });
});

describe('what happens to the transfer', () => {
  it('stays in progress while Paystack queues it, then becomes paid when checked', async () => {
    const { seller, buyer, request } = await paidOrder();
    await svc.payouts.saveAccount(seller.id, ACCOUNT);
    svc.paystack.transferBehaviour = 'pending';

    await svc.payouts.confirmDelivery(buyer.id, request.id);
    const payout = await payoutOf(request.id);
    expect(payout.status).toBe(PayoutStatus.PROCESSING);
    expect(emailsTo(seller.email).some((m) => m.subject.includes('was sent'))).toBe(false);

    svc.paystack.setTransferStatus(payout.reference, 'success');
    const refreshed = await svc.payouts.refresh(seller.id, payout.id);

    expect(refreshed.status).toBe(PayoutStatus.PAID);
    expect(emailsTo(seller.email).filter((m) => m.subject.includes('was sent'))).toHaveLength(1);
  });

  it('waits when Paystack asks for approval (OTP) and never sends a second transfer', async () => {
    const quiet = silenceLogs();
    const { seller, buyer, request } = await paidOrder();
    await svc.payouts.saveAccount(seller.id, ACCOUNT);
    svc.paystack.transferBehaviour = 'otp';

    await svc.payouts.confirmDelivery(buyer.id, request.id);
    const payout = await payoutOf(request.id);

    expect(payout.status).toBe(PayoutStatus.PROCESSING);
    expect(payout.failureReason).toMatch(/approved/);
    await expect(svc.payouts.retry(seller.id, payout.id)).rejects.toThrow(BadRequestException);
    expect(svc.paystack.transfers).toHaveLength(1);
    quiet();
  });

  it('keeps the payout pending when Paystack refuses, then pays it on retry with the same reference', async () => {
    const quiet = silenceLogs();
    const { seller, buyer, request } = await paidOrder();
    await svc.payouts.saveAccount(seller.id, ACCOUNT);
    svc.paystack.transferBehaviour = 'api-error';

    await svc.payouts.confirmDelivery(buyer.id, request.id);
    const first = await payoutOf(request.id);
    expect(first.status).toBe(PayoutStatus.PENDING);
    expect(first.failureReason).toBe('Payouts are temporarily delayed. We will retry shortly.');
    expect(first.failureReason).not.toMatch(/balance/i); // our internal message is hidden

    svc.paystack.transferBehaviour = 'success';
    const retried = await svc.payouts.retry(seller.id, first.id);

    expect(retried.status).toBe(PayoutStatus.PAID);
    expect(retried.reference).toBe(first.reference); // nothing was sent the first time, so nothing changes
    quiet();
  });

  it('does not resend when the connection dropped and the outcome is unknown', async () => {
    const quiet = silenceLogs();
    const { seller, buyer, request } = await paidOrder();
    await svc.payouts.saveAccount(seller.id, ACCOUNT);
    svc.paystack.transferBehaviour = 'network-error';

    await svc.payouts.confirmDelivery(buyer.id, request.id);
    const payout = await payoutOf(request.id);
    expect(payout.status).toBe(PayoutStatus.PROCESSING);
    await expect(svc.payouts.retry(seller.id, payout.id)).rejects.toThrow(BadRequestException);

    // Paystack did receive it after all, and the transfer succeeded.
    svc.paystack.setTransferStatus(payout.reference, 'success');
    expect((await svc.payouts.refresh(seller.id, payout.id)).status).toBe(PayoutStatus.PAID);
    expect(svc.paystack.transfers).toHaveLength(1);
    quiet();
  });

  it('puts a payout back to pending when Paystack has no record of it after a while', async () => {
    const quiet = silenceLogs();
    const { seller, buyer, request } = await paidOrder();
    await svc.payouts.saveAccount(seller.id, ACCOUNT);
    svc.paystack.transferBehaviour = 'network-error';
    await svc.payouts.confirmDelivery(buyer.id, request.id);
    const payout = await payoutOf(request.id);

    // Too soon to be sure: it may still be on its way.
    await svc.payouts.refresh(seller.id, payout.id);
    expect((await payoutOf(request.id)).status).toBe(PayoutStatus.PROCESSING);

    // An hour later, Paystack still has never heard of it, so it was never sent.
    await prisma.payout.update({ where: { id: payout.id }, data: { updatedAt: new Date(Date.now() - 60 * 60 * 1000) } });
    await svc.payouts.refresh(seller.id, payout.id);
    expect((await payoutOf(request.id)).status).toBe(PayoutStatus.PENDING);

    svc.paystack.transferBehaviour = 'success';
    expect((await svc.payouts.retry(seller.id, payout.id)).status).toBe(PayoutStatus.PAID);
    quiet();
  });

  it('marks failed and reversed transfers as failed, and retries them with a new reference', async () => {
    const quiet = silenceLogs();
    const { seller, buyer, request } = await paidOrder();
    await svc.payouts.saveAccount(seller.id, ACCOUNT);
    svc.paystack.transferBehaviour = 'pending';
    await svc.payouts.confirmDelivery(buyer.id, request.id);
    const first = await payoutOf(request.id);

    svc.paystack.setTransferStatus(first.reference, 'reversed');
    expect((await svc.payouts.refresh(seller.id, first.id)).status).toBe(PayoutStatus.FAILED);

    svc.paystack.transferBehaviour = 'success';
    const retried = await svc.payouts.retry(seller.id, first.id);

    expect(retried.status).toBe(PayoutStatus.PAID);
    expect(retried.reference).not.toBe(first.reference);
    expect(svc.paystack.transfers.map((t) => t.reference)).toEqual([first.reference, retried.reference]);
    quiet();
  });

  it('lets only the owner retry or check a payout, and not a paid one', async () => {
    const { seller, buyer, request } = await paidOrder();
    await svc.payouts.saveAccount(seller.id, ACCOUNT);
    await svc.payouts.confirmDelivery(buyer.id, request.id);
    const payout = await payoutOf(request.id);
    const otherFarmer = await makeUser(prisma, { roles: [RoleCode.FARMER] });

    await expect(svc.payouts.retry(otherFarmer.id, payout.id)).rejects.toThrow(NotFoundException);
    await expect(svc.payouts.refresh(otherFarmer.id, payout.id)).rejects.toThrow(NotFoundException);
    await expect(svc.payouts.retry(seller.id, payout.id)).rejects.toThrow(/cannot be retried/);
  });
});

describe('transfer webhooks', () => {
  it('marks a payout paid when a correctly signed transfer.success arrives', async () => {
    const { seller, buyer, request } = await paidOrder();
    await svc.payouts.saveAccount(seller.id, ACCOUNT);
    svc.paystack.transferBehaviour = 'pending';
    await svc.payouts.confirmDelivery(buyer.id, request.id);
    const payout = await payoutOf(request.id);

    svc.paystack.setTransferStatus(payout.reference, 'success');
    const body = transferEvent('transfer.success', payout.reference);
    await svc.payments.handleWebhook(Buffer.from(body), sign(body));

    expect((await payoutOf(request.id)).status).toBe(PayoutStatus.PAID);
  });

  it('marks a payout failed when transfer.failed arrives', async () => {
    const { seller, buyer, request } = await paidOrder();
    await svc.payouts.saveAccount(seller.id, ACCOUNT);
    svc.paystack.transferBehaviour = 'pending';
    await svc.payouts.confirmDelivery(buyer.id, request.id);
    const payout = await payoutOf(request.id);

    svc.paystack.setTransferStatus(payout.reference, 'failed');
    const body = transferEvent('transfer.failed', payout.reference);
    await svc.payments.handleWebhook(Buffer.from(body), sign(body));

    expect((await payoutOf(request.id)).status).toBe(PayoutStatus.FAILED);
  });

  it('trusts Paystack, not the webhook body', async () => {
    const { seller, buyer, request } = await paidOrder();
    await svc.payouts.saveAccount(seller.id, ACCOUNT);
    svc.paystack.transferBehaviour = 'pending';
    await svc.payouts.confirmDelivery(buyer.id, request.id);
    const payout = await payoutOf(request.id);

    // The signed body claims success, but Paystack still says pending.
    const body = transferEvent('transfer.success', payout.reference);
    await svc.payments.handleWebhook(Buffer.from(body), sign(body));

    expect((await payoutOf(request.id)).status).toBe(PayoutStatus.PROCESSING);
  });

  it('ignores a transfer that is not ours', async () => {
    const body = transferEvent('transfer.success', 'lyeph-payout-does-not-exist');
    await expect(svc.payments.handleWebhook(Buffer.from(body), sign(body))).resolves.toEqual({ received: true });
    expect(svc.paystack.transferVerifyCalls).toBe(0);
  });

  it('is harmless when the same webhook is delivered twice', async () => {
    const { seller, buyer, request } = await paidOrder();
    await svc.payouts.saveAccount(seller.id, ACCOUNT);
    svc.paystack.transferBehaviour = 'pending';
    await svc.payouts.confirmDelivery(buyer.id, request.id);
    const payout = await payoutOf(request.id);
    svc.paystack.setTransferStatus(payout.reference, 'success');

    const body = transferEvent('transfer.success', payout.reference);
    await svc.payments.handleWebhook(Buffer.from(body), sign(body));
    await svc.payments.handleWebhook(Buffer.from(body), sign(body));

    expect(emailsTo(seller.email).filter((m) => m.subject.includes('was sent'))).toHaveLength(1);
  });
});

describe('the farmer payouts summary', () => {
  it('adds up what has been paid and what is still on its way', async () => {
    const { seller, buyer, request } = await paidOrder();
    await svc.payouts.saveAccount(seller.id, ACCOUNT);
    await svc.payouts.confirmDelivery(buyer.id, request.id);

    const summary = await svc.payouts.mine(seller.id);

    expect(summary.totals).toEqual({ paid: '750000.00', onTheWay: '0.00' });
    expect(summary.items).toHaveLength(1);
    expect(summary.account?.accountNumber).toBe('******6789');
  });

  it('shows a waiting payout as on its way', async () => {
    const { seller, buyer, request } = await paidOrder();
    await svc.payouts.confirmDelivery(buyer.id, request.id);

    const summary = await svc.payouts.mine(seller.id);

    expect(summary.totals).toEqual({ paid: '0.00', onTheWay: '750000.00' });
    expect(summary.account).toBeNull();
  });
});