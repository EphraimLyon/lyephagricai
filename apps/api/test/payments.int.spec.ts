import { createHmac } from 'crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { BadRequestException, Logger, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { PaymentStatus, RoleCode } from '@lyeph/database';
import {
  PAYSTACK_SECRET,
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

// A farmer, a buyer, and a request the farmer has already accepted.
async function acceptedOrder() {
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
  svc.mail.notifications.length = 0; // only look at payment emails from here on
  return { seller, buyer, request };
}

const requestOf = (id: string) => prisma.purchaseRequest.findUniqueOrThrow({ where: { id } });
const paymentOf = (reference: string) => prisma.payment.findUniqueOrThrow({ where: { reference } });
const paymentEmails = () => svc.mail.notifications.filter((n) => n.subject.startsWith('Payment'));

const sign = (body: string) => createHmac('sha512', PAYSTACK_SECRET).update(body).digest('hex');
const chargeSuccess = (reference: string) =>
  JSON.stringify({ event: 'charge.success', data: { reference, amount: KOBO, currency: 'NGN', status: 'success' } });

describe('starting a payment', () => {
  it('creates a pending payment for the exact total and returns the checkout link', async () => {
    const { buyer, request } = await acceptedOrder();

    const result = await svc.payments.start(buyer.id, request.id);

    expect(result.authorizationUrl).toContain(result.reference);
    expect(svc.paystack.initialized).toHaveLength(1);
    expect(svc.paystack.initialized[0].amountKobo).toBe(KOBO);
    expect(svc.paystack.initialized[0].email).toBe(buyer.email);
    expect(svc.paystack.initialized[0].callbackUrl).toBe('http://localhost:3000/payment/callback');

    const payment = await paymentOf(result.reference);
    expect(payment.status).toBe(PaymentStatus.PENDING);
    expect(payment.amount.toFixed(2)).toBe('750000.00');
    expect(payment.buyerId).toBe(buyer.id);
  });

  it('refuses before the farmer accepts', async () => {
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

    await expect(svc.payments.start(buyer.id, request.id)).rejects.toThrow(/once the farmer accepts/);
    expect(svc.paystack.initialized).toHaveLength(0);
  });

  it('refuses a declined request', async () => {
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
    await svc.market.decline(seller.id, request.id);

    await expect(svc.payments.start(buyer.id, request.id)).rejects.toThrow(BadRequestException);
  });

  it("does not let someone else pay for a buyer's request", async () => {
    const { seller, request } = await acceptedOrder();
    const stranger = await makeUser(prisma, { roles: [RoleCode.BUYER] });

    await expect(svc.payments.start(stranger.id, request.id)).rejects.toThrow(NotFoundException);
    await expect(svc.payments.start(seller.id, request.id)).rejects.toThrow(NotFoundException);
  });

  it('reuses the open payment when Pay is clicked twice', async () => {
    const { buyer, request } = await acceptedOrder();

    const first = await svc.payments.start(buyer.id, request.id);
    const second = await svc.payments.start(buyer.id, request.id);

    expect(second.reference).toBe(first.reference);
    expect(svc.paystack.initialized).toHaveLength(1);
    expect(await prisma.payment.count()).toBe(1);
  });

  it('starts a fresh payment after the previous attempt failed', async () => {
    const { buyer, request } = await acceptedOrder();
    const first = await svc.payments.start(buyer.id, request.id);
    svc.paystack.fail(first.reference);

    const second = await svc.payments.start(buyer.id, request.id);

    expect(second.reference).not.toBe(first.reference);
    expect((await paymentOf(first.reference)).status).toBe(PaymentStatus.FAILED);
    expect(await prisma.payment.count()).toBe(2);
  });

  it('refuses once the request is paid', async () => {
    const { buyer, request } = await acceptedOrder();
    const { reference } = await svc.payments.start(buyer.id, request.id);
    svc.paystack.pay(reference, KOBO);
    await svc.payments.verifyForBuyer(buyer.id, reference);

    await expect(svc.payments.start(buyer.id, request.id)).rejects.toThrow(/already paid/);
  });
});

describe('confirming a payment', () => {
  it('marks the payment and the request as paid once Paystack says success', async () => {
    const { buyer, request } = await acceptedOrder();
    const { reference } = await svc.payments.start(buyer.id, request.id);
    svc.paystack.pay(reference, KOBO);

    const result = await svc.payments.verifyForBuyer(buyer.id, reference);

    expect(result.status).toBe(PaymentStatus.SUCCESS);
    expect((await paymentOf(reference)).paidAt).not.toBeNull();
    expect((await requestOf(request.id)).paidAt).not.toBeNull();
  });

  it('stays pending while the buyer has not paid', async () => {
    const { buyer, request } = await acceptedOrder();
    const { reference } = await svc.payments.start(buyer.id, request.id);

    const result = await svc.payments.verifyForBuyer(buyer.id, reference);

    expect(result.status).toBe(PaymentStatus.PENDING);
    expect((await requestOf(request.id)).paidAt).toBeNull();
  });

  it('marks a declined card as failed and leaves the request unpaid', async () => {
    const { buyer, request } = await acceptedOrder();
    const { reference } = await svc.payments.start(buyer.id, request.id);
    svc.paystack.fail(reference);

    const result = await svc.payments.verifyForBuyer(buyer.id, reference);

    expect(result.status).toBe(PaymentStatus.FAILED);
    expect((await requestOf(request.id)).paidAt).toBeNull();
  });

  it('rejects a payment for the wrong amount', async () => {
    const quiet = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const { buyer, request } = await acceptedOrder();
    const { reference } = await svc.payments.start(buyer.id, request.id);
    svc.paystack.pay(reference, 7_500_000); // 75,000 naira instead of 750,000

    const result = await svc.payments.verifyForBuyer(buyer.id, reference);

    expect(result.status).toBe(PaymentStatus.FAILED);
    expect((await paymentOf(reference)).gatewayResponse).toMatch(/did not match/);
    expect((await requestOf(request.id)).paidAt).toBeNull();
    expect(paymentEmails()).toHaveLength(0);
    quiet.mockRestore();
  });

  it('rejects a payment in the wrong currency', async () => {
    const quiet = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const { buyer, request } = await acceptedOrder();
    const { reference } = await svc.payments.start(buyer.id, request.id);
    svc.paystack.pay(reference, KOBO, 'USD');

    const result = await svc.payments.verifyForBuyer(buyer.id, reference);

    expect(result.status).toBe(PaymentStatus.FAILED);
    expect((await requestOf(request.id)).paidAt).toBeNull();
    quiet.mockRestore();
  });

  it("does not reveal or settle another buyer's payment", async () => {
    const { buyer, request } = await acceptedOrder();
    const stranger = await makeUser(prisma, { roles: [RoleCode.BUYER] });
    const { reference } = await svc.payments.start(buyer.id, request.id);
    svc.paystack.pay(reference, KOBO);

    await expect(svc.payments.verifyForBuyer(stranger.id, reference)).rejects.toThrow(NotFoundException);
    expect((await requestOf(request.id)).paidAt).toBeNull();
  });

  it('emails the farmer, and gives the buyer a receipt', async () => {
    const { seller, buyer, request } = await acceptedOrder();
    const { reference } = await svc.payments.start(buyer.id, request.id);
    svc.paystack.pay(reference, KOBO);
    await svc.payments.verifyForBuyer(buyer.id, reference);

    const toSeller = paymentEmails().find((m) => m.to === seller.email);
    const toBuyer = paymentEmails().find((m) => m.to === buyer.email);
    expect(toSeller?.subject).toBe('Payment received for Maize');
    expect(toBuyer?.subject).toBe('Payment receipt for Maize');
    expect(toBuyer?.lines.join(' ')).toContain(reference);
  });

  it('is safe to confirm twice: one paid time, one set of emails', async () => {
    const { buyer, request } = await acceptedOrder();
    const { reference } = await svc.payments.start(buyer.id, request.id);
    svc.paystack.pay(reference, KOBO);

    await svc.payments.verifyForBuyer(buyer.id, reference);
    const paidAt = (await requestOf(request.id)).paidAt!.getTime();
    await svc.payments.verifyForBuyer(buyer.id, reference);

    expect((await requestOf(request.id)).paidAt!.getTime()).toBe(paidAt);
    expect(paymentEmails()).toHaveLength(2); // one to the farmer, one to the buyer
  });

  it('sends the emails only once when two confirmations arrive at the same moment', async () => {
    const { buyer, request } = await acceptedOrder();
    const { reference } = await svc.payments.start(buyer.id, request.id);
    svc.paystack.pay(reference, KOBO);

    await Promise.all([
      svc.payments.verifyForBuyer(buyer.id, reference),
      svc.payments.verifyForBuyer(buyer.id, reference),
    ]);

    expect(paymentEmails()).toHaveLength(2);
    expect(await prisma.payment.count({ where: { status: PaymentStatus.SUCCESS } })).toBe(1);
  });

  it('does not change the paid time when a second payment also succeeds', async () => {
    const quiet = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const { buyer, request } = await acceptedOrder();
    const first = await svc.payments.start(buyer.id, request.id);

    // A second open payment for the same request (for example two browser tabs).
    await prisma.payment.create({
      data: { requestId: request.id, buyerId: buyer.id, reference: 'LYE-second-payment', amount: 750000 },
    });
    svc.paystack.pay(first.reference, KOBO);
    svc.paystack.pay('LYE-second-payment', KOBO);

    await svc.payments.verifyForBuyer(buyer.id, first.reference);
    const paidAt = (await requestOf(request.id)).paidAt!.getTime();
    await svc.payments.verifyForBuyer(buyer.id, 'LYE-second-payment');

    expect((await requestOf(request.id)).paidAt!.getTime()).toBe(paidAt);
    expect(await prisma.payment.count({ where: { status: PaymentStatus.SUCCESS } })).toBe(2);
    expect(paymentEmails()).toHaveLength(2); // the duplicate sent no extra emails
    quiet.mockRestore();
  });
});

describe('webhooks', () => {
  it('confirms a payment when a correctly signed charge.success arrives', async () => {
    const { buyer, request } = await acceptedOrder();
    const { reference } = await svc.payments.start(buyer.id, request.id);
    svc.paystack.pay(reference, KOBO);

    const body = chargeSuccess(reference);
    const result = await svc.payments.handleWebhook(Buffer.from(body), sign(body));

    expect(result).toEqual({ received: true });
    expect((await requestOf(request.id)).paidAt).not.toBeNull();
  });

  it('rejects a wrong signature and changes nothing', async () => {
    const { buyer, request } = await acceptedOrder();
    const { reference } = await svc.payments.start(buyer.id, request.id);
    svc.paystack.pay(reference, KOBO);

    const body = chargeSuccess(reference);
    await expect(svc.payments.handleWebhook(Buffer.from(body), 'not-a-real-signature')).rejects.toThrow(
      UnauthorizedException,
    );

    expect((await requestOf(request.id)).paidAt).toBeNull();
    expect(svc.paystack.verifyCalls).toBe(0); // it was rejected before doing any work
  });

  it('rejects a missing signature', async () => {
    const body = chargeSuccess('LYE-anything');
    await expect(svc.payments.handleWebhook(Buffer.from(body), undefined)).rejects.toThrow(UnauthorizedException);
  });

  it('trusts Paystack, not the webhook body', async () => {
    const { buyer, request } = await acceptedOrder();
    const { reference } = await svc.payments.start(buyer.id, request.id);
    // Paystack has NOT recorded a payment, but the signed body claims success.

    const body = chargeSuccess(reference);
    await svc.payments.handleWebhook(Buffer.from(body), sign(body));

    expect((await paymentOf(reference)).status).toBe(PaymentStatus.PENDING);
    expect((await requestOf(request.id)).paidAt).toBeNull();
  });

  it('ignores a reference that is not ours', async () => {
    const body = chargeSuccess('LYE-does-not-exist');
    await expect(svc.payments.handleWebhook(Buffer.from(body), sign(body))).resolves.toEqual({ received: true });
    expect(svc.paystack.verifyCalls).toBe(0);
  });

  it('ignores other event types', async () => {
    const body = JSON.stringify({ event: 'transfer.success', data: { reference: 'LYE-abc' } });
    await expect(svc.payments.handleWebhook(Buffer.from(body), sign(body))).resolves.toEqual({ received: true });
    expect(svc.paystack.verifyCalls).toBe(0);
  });

  it('is harmless when the same webhook is delivered twice', async () => {
    const { buyer, request } = await acceptedOrder();
    const { reference } = await svc.payments.start(buyer.id, request.id);
    svc.paystack.pay(reference, KOBO);

    const body = chargeSuccess(reference);
    await svc.payments.handleWebhook(Buffer.from(body), sign(body));
    const paidAt = (await requestOf(request.id)).paidAt!.getTime();
    await svc.payments.handleWebhook(Buffer.from(body), sign(body));

    expect((await requestOf(request.id)).paidAt!.getTime()).toBe(paidAt);
    expect(paymentEmails()).toHaveLength(2);
  });

  it('rejects a signed body that is not valid JSON', async () => {
    const body = 'this is not json';
    await expect(svc.payments.handleWebhook(Buffer.from(body), sign(body))).rejects.toThrow(BadRequestException);
  });
});