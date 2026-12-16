
import { createHmac } from 'crypto';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import {
  BadRequestException,
  Logger,
  NotFoundException,
} from '@nestjs/common';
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

const KOBO = 75_000_000;
const ACCOUNT = {
  bankCode: '057',
  accountNumber: '0123456789',
  password: TEST_PASSWORD,
};

const INSPECTION_HOURS = 48;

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

function silenceLogs() {
  const spies = [
    vi.spyOn(Logger.prototype, 'error'),
    vi.spyOn(Logger.prototype, 'warn'),
  ];

  spies.forEach((spy) => spy.mockImplementation(() => undefined));

  return () => spies.forEach((spy) => spy.mockRestore());
}

async function paidOrder() {
  const seller = await makeUser(prisma, {
    roles: [RoleCode.FARMER],
    firstName: 'Chidi',
  });

  const buyer = await makeUser(prisma, {
    roles: [RoleCode.BUYER],
    firstName: 'Ada',
  });

  const farm = await makeFarm(prisma, seller.id);

  const listing = await svc.market.createListing(seller.id, {
    cropName: 'Maize',
    unit: 'bag',
    quantity: 100,
    pricePerUnit: 25000,
    state: 'Osun',
    farmId: farm.id,
  });

  const request = await svc.market.createRequest(
    buyer.id,
    listing.id,
    { quantity: 30 },
  );

  await svc.market.accept(seller.id, request.id);

  const { reference } = await svc.payments.start(
    buyer.id,
    request.id,
  );

  svc.paystack.pay(reference, KOBO);

  await svc.payments.verifyForBuyer(buyer.id, reference);

  svc.mail.notifications.length = 0;

  return { seller, buyer, request };
}

const payoutOf = (requestId: string) =>
  prisma.payout.findUniqueOrThrow({
    where: { requestId },
  });

const emailsTo = (address: string | null) =>
  svc.mail.notifications.filter((notification) => notification.to === address);

const sign = (body: string) =>
  createHmac('sha512', PAYSTACK_SECRET)
    .update(body)
    .digest('hex');

const transferEvent = (event: string, reference: string) =>
  JSON.stringify({
    event,
    data: {
      reference,
      status: event.split('.')[1],
    },
  });

/**
 * Moves a payout's release time into the past.
 *
 * This is a test-only shortcut. It allows us to test the scheduled
 * release process without waiting for the real 48-hour inspection period.
 */
async function makePayoutDue(requestId: string) {
  const payout = await payoutOf(requestId);

  return prisma.payout.update({
    where: { id: payout.id },
    data: {
      releaseAt: new Date(Date.now() - 60_000),
    },
  });
}

/**
 * Makes a payout eligible and invokes the same processing method
 * used by the scheduled payout processor.
 */
async function processPayout(requestId: string) {
  await makePayoutDue(requestId);
  return svc.payouts.processDuePayouts();
}

// ---------------------------------------------------------
// BANK ACCOUNT
// ---------------------------------------------------------

describe('the farmer bank account', () => {
  it('lists the banks, and remembers the list', async () => {
    const first = await svc.payouts.banks();

    await svc.payouts.banks();

    expect(first.map((bank) => bank.name)).toEqual([
      'Other Bank',
      'Test Bank',
    ]);

    expect(svc.paystack.listBanksCalls).toBe(1);
  });

  it('saves the account with the name from the bank, and hides the number', async () => {
    const seller = await makeUser(prisma, {
      roles: [RoleCode.FARMER],
    });

    const saved = await svc.payouts.saveAccount(
      seller.id,
      ACCOUNT,
    );

    expect(saved).toEqual({
      bankName: 'Test Bank',
      accountName: 'TEST ACCOUNT HOLDER',
      accountNumber: '******6789',
    });

    expect(svc.paystack.recipients).toEqual([
      {
        name: 'TEST ACCOUNT HOLDER',
        accountNumber: '0123456789',
        bankCode: '057',
      },
    ]);

    const row = await prisma.payoutAccount.findUniqueOrThrow({
      where: { userId: seller.id },
    });

    expect(row.recipientCode).toMatch(/^RCP_test_/);
    expect(await svc.payouts.getAccount(seller.id)).toEqual(saved);
  });

  it('needs the correct password', async () => {
    const seller = await makeUser(prisma, {
      roles: [RoleCode.FARMER],
    });

    await expect(
      svc.payouts.saveAccount(seller.id, {
        ...ACCOUNT,
        password: 'wrong-password',
      }),
    ).rejects.toThrow(/password is incorrect/);

    expect(await prisma.payoutAccount.count()).toBe(0);
    expect(svc.paystack.recipients).toHaveLength(0);
  });

  it('rejects a malformed account number, or a bank that is not in the list', async () => {
    const seller = await makeUser(prisma, {
      roles: [RoleCode.FARMER],
    });

    await expect(
      svc.payouts.saveAccount(seller.id, {
        ...ACCOUNT,
        accountNumber: '12345',
      }),
    ).rejects.toThrow(/10-digit/);

    await expect(
      svc.payouts.saveAccount(seller.id, {
        ...ACCOUNT,
        bankCode: '999',
      }),
    ).rejects.toThrow(/Choose your bank/);

    expect(await prisma.payoutAccount.count()).toBe(0);
  });

  it('rejects an account the bank cannot find', async () => {
    const quiet = silenceLogs();

    try {
      const seller = await makeUser(prisma, {
        roles: [RoleCode.FARMER],
      });

      svc.paystack.failResolve = true;

      await expect(
        svc.payouts.saveAccount(seller.id, ACCOUNT),
      ).rejects.toThrow(/could not find that account/);

      expect(await prisma.payoutAccount.count()).toBe(0);
    } finally {
      quiet();
    }
  });

  it('emails the farmer when the account is replaced, but not when it is first added', async () => {
    const seller = await makeUser(prisma, {
      roles: [RoleCode.FARMER],
    });

    await svc.payouts.saveAccount(seller.id, ACCOUNT);

    expect(emailsTo(seller.email)).toHaveLength(0);

    await svc.payouts.saveAccount(seller.id, {
      ...ACCOUNT,
      bankCode: '058',
      accountNumber: '9876543210',
    });

    expect(
      emailsTo(seller.email).map((mail) => mail.subject),
    ).toEqual(['Your payout account was changed']);
  });
});

// ---------------------------------------------------------
// DELIVERY CONFIRMATION AND 48-HOUR HOLD
// ---------------------------------------------------------

describe('confirming delivery', () => {
  it('is only allowed after the buyer has paid', async () => {
    const seller = await makeUser(prisma, {
      roles: [RoleCode.FARMER],
    });

    const buyer = await makeUser(prisma, {
      roles: [RoleCode.BUYER],
    });

    const listing = await svc.market.createListing(seller.id, {
      cropName: 'Yam',
      unit: 'kg',
      quantity: 50,
      pricePerUnit: 1000,
      state: 'Osun',
    });

    const request = await svc.market.createRequest(
      buyer.id,
      listing.id,
      { quantity: 10 },
    );

    await svc.market.accept(seller.id, request.id);

    await expect(
      svc.payouts.confirmDelivery(buyer.id, request.id),
    ).rejects.toThrow(/after you have paid/);

    expect(await prisma.payout.count()).toBe(0);
  });

  it('can only be done by the buyer of that order', async () => {
    const { seller, request } = await paidOrder();

    const stranger = await makeUser(prisma, {
      roles: [RoleCode.BUYER],
    });

    await expect(
      svc.payouts.confirmDelivery(stranger.id, request.id),
    ).rejects.toThrow(NotFoundException);

    await expect(
      svc.payouts.confirmDelivery(seller.id, request.id),
    ).rejects.toThrow(NotFoundException);

    expect(await prisma.payout.count()).toBe(0);
  });

  it('creates a pending payout with a 48-hour release time', async () => {
    const { seller, buyer, request } = await paidOrder();

    await svc.payouts.saveAccount(seller.id, ACCOUNT);

    const result = await svc.payouts.confirmDelivery(
      buyer.id,
      request.id,
    );

    expect(result.confirmed).toBe(true);
    expect(result.payoutStatus).toBe(PayoutStatus.PENDING);
    expect(result.inspectionHours).toBe(INSPECTION_HOURS);
    expect(result.releaseAt).toBeInstanceOf(Date);

    const payout = await payoutOf(request.id);

    expect(payout.status).toBe(PayoutStatus.PENDING);
    expect(payout.amount.toFixed(2)).toBe('750000.00');
    expect(payout.feeAmount.toFixed(2)).toBe('0.00');
    expect(payout.paidAt).toBeNull();

    const requestRow = await prisma.purchaseRequest.findUniqueOrThrow({
      where: { id: request.id },
    });

    expect(requestRow.deliveredAt).not.toBeNull();

    const expectedRelease = new Date(
      requestRow.deliveredAt!.getTime() +
        INSPECTION_HOURS * 60 * 60 * 1000,
    );

    expect(payout.releaseAt?.getTime()).toBe(expectedRelease.getTime());

    // Confirming delivery must not immediately initiate a transfer.
    expect(svc.paystack.transfers).toHaveLength(0);
  });

  it('does not send a payout before the 48-hour period expires', async () => {
    const { seller, buyer, request } = await paidOrder();

    await svc.payouts.saveAccount(seller.id, ACCOUNT);

    await svc.payouts.confirmDelivery(buyer.id, request.id);

    const result = await svc.payouts.processDuePayouts();
    const payout = await payoutOf(request.id);

    expect(result.found).toBe(0);
    expect(payout.status).toBe(PayoutStatus.PENDING);
    expect(svc.paystack.transfers).toHaveLength(0);
  });

  it('emails the farmer about delivery but does not email that the payout was sent', async () => {
    const { seller, buyer, request } = await paidOrder();

    await svc.payouts.saveAccount(seller.id, ACCOUNT);

    await svc.payouts.confirmDelivery(buyer.id, request.id);

    expect(
      emailsTo(seller.email).map((mail) => mail.subject),
    ).toEqual(['Delivery confirmed for Maize']);

    expect(
      emailsTo(seller.email).some((mail) =>
        mail.subject.includes('was sent'),
      ),
    ).toBe(false);
  });

  it('takes the platform fee off the payout', async () => {
    svc = makeServices(prisma, {
      PLATFORM_FEE_PERCENT: '5',
    });

    const { seller, buyer, request } = await paidOrder();

    await svc.payouts.saveAccount(seller.id, ACCOUNT);

    await svc.payouts.confirmDelivery(buyer.id, request.id);

    const payout = await payoutOf(request.id);

    expect(payout.grossAmount.toFixed(2)).toBe('750000.00');
    expect(payout.feeAmount.toFixed(2)).toBe('37500.00');
    expect(payout.amount.toFixed(2)).toBe('712500.00');

    // No transfer is made before the release time.
    expect(svc.paystack.transfers).toHaveLength(0);

    await processPayout(request.id);

    expect(svc.paystack.transfers[0].amountKobo).toBe(71_250_000);
  });

  it('cannot be confirmed twice', async () => {
    const { seller, buyer, request } = await paidOrder();

    await svc.payouts.saveAccount(seller.id, ACCOUNT);

    await svc.payouts.confirmDelivery(buyer.id, request.id);

    await expect(
      svc.payouts.confirmDelivery(buyer.id, request.id),
    ).rejects.toThrow(/already confirmed/);

    expect(await prisma.payout.count()).toBe(1);
    expect(svc.paystack.transfers).toHaveLength(0);
  });

  it('creates only one payout when delivery is confirmed concurrently', async () => {
    const { seller, buyer, request } = await paidOrder();

    await svc.payouts.saveAccount(seller.id, ACCOUNT);

    const results = await Promise.allSettled([
      svc.payouts.confirmDelivery(buyer.id, request.id),
      svc.payouts.confirmDelivery(buyer.id, request.id),
    ]);

    expect(
      results.filter((result) => result.status === 'fulfilled'),
    ).toHaveLength(1);

    expect(await prisma.payout.count()).toBe(1);
    expect(svc.paystack.transfers).toHaveLength(0);
  });

  it('keeps the payout pending when the farmer has no bank account', async () => {
    const { seller, buyer, request } = await paidOrder();

    await svc.payouts.confirmDelivery(buyer.id, request.id);

    const payout = await payoutOf(request.id);

    expect(payout.status).toBe(PayoutStatus.PENDING);
    expect(payout.paidAt).toBeNull();
    expect(svc.paystack.transfers).toHaveLength(0);

    expect(
      emailsTo(seller.email).map((mail) => mail.subject),
    ).toEqual(['Add your bank account to receive your payout']);
  });

  it('does not bypass the 48-hour hold when the farmer adds a bank account', async () => {
    const { seller, buyer, request } = await paidOrder();

    await svc.payouts.confirmDelivery(buyer.id, request.id);

    await svc.payouts.saveAccount(seller.id, ACCOUNT);

    const payout = await payoutOf(request.id);

    expect(payout.status).toBe(PayoutStatus.PENDING);
    expect(svc.paystack.transfers).toHaveLength(0);

    // The payout becomes transferable only after its release time.
    await processPayout(request.id);

    expect((await payoutOf(request.id)).status).toBe(PayoutStatus.PAID);
    expect(svc.paystack.transfers).toHaveLength(1);
  });

  it('does not transfer a payout while its dispute hold is active', async () => {
    const { seller, buyer, request } = await paidOrder();

    await svc.payouts.saveAccount(seller.id, ACCOUNT);
    await svc.payouts.confirmDelivery(buyer.id, request.id);

    // Simulate an active dispute hold at the database level.
    // Dispute creation itself is tested separately in the disputes suite.
    await prisma.dispute.create({
      data: {
        requestId: request.id,
        buyerId: buyer.id,
        sellerId: seller.id,
        reason: 'DAMAGED_ITEM',
        description: 'The delivered goods were damaged.',
        payoutHold: true,
      },
    });

    await processPayout(request.id);

    expect((await payoutOf(request.id)).status).toBe(PayoutStatus.PENDING);
    expect(svc.paystack.transfers).toHaveLength(0);
  });
});

// ---------------------------------------------------------
// PAYSTACK TRANSFERS
// ---------------------------------------------------------

describe('what happens to the transfer', () => {
  it('stays in progress while Paystack queues it, then becomes paid when checked', async () => {
    const { seller, buyer, request } = await paidOrder();

    await svc.payouts.saveAccount(seller.id, ACCOUNT);

    svc.paystack.transferBehaviour = 'pending';

    await svc.payouts.confirmDelivery(buyer.id, request.id);

    // Delivery confirmation alone must not initiate the transfer.
    expect(svc.paystack.transfers).toHaveLength(0);

    await processPayout(request.id);

    const payout = await payoutOf(request.id);

    expect(payout.status).toBe(PayoutStatus.PROCESSING);

    expect(
      emailsTo(seller.email).some((mail) =>
        mail.subject.includes('was sent'),
      ),
    ).toBe(false);

    svc.paystack.setTransferStatus(payout.reference, 'success');

    const refreshed = await svc.payouts.refresh(
      seller.id,
      payout.id,
    );

    expect(refreshed.status).toBe(PayoutStatus.PAID);

    expect(
      emailsTo(seller.email).filter((mail) =>
        mail.subject.includes('was sent'),
      ),
    ).toHaveLength(1);
  });

  it('waits when Paystack asks for approval (OTP) and never sends a second transfer', async () => {
    const quiet = silenceLogs();

    try {
      const { seller, buyer, request } = await paidOrder();

      await svc.payouts.saveAccount(seller.id, ACCOUNT);

      svc.paystack.transferBehaviour = 'otp';

      await svc.payouts.confirmDelivery(buyer.id, request.id);
      await processPayout(request.id);

      const payout = await payoutOf(request.id);

      expect(payout.status).toBe(PayoutStatus.PROCESSING);
      expect(payout.failureReason).toMatch(/approved/);

      await expect(
        svc.payouts.retry(seller.id, payout.id),
      ).rejects.toThrow(BadRequestException);

      expect(svc.paystack.transfers).toHaveLength(1);
    } finally {
      quiet();
    }
  });

  it('keeps the payout pending when Paystack refuses, then pays it on retry with the same reference', async () => {
    const quiet = silenceLogs();

    try {
      const { seller, buyer, request } = await paidOrder();

      await svc.payouts.saveAccount(seller.id, ACCOUNT);

      svc.paystack.transferBehaviour = 'api-error';

      await svc.payouts.confirmDelivery(buyer.id, request.id);
      await processPayout(request.id);

      const first = await payoutOf(request.id);

      expect(first.status).toBe(PayoutStatus.PENDING);
      expect(first.failureReason).toBe(
        'Payouts are temporarily delayed. We will retry shortly.',
      );
      expect(first.failureReason).not.toMatch(/balance/i);

      svc.paystack.transferBehaviour = 'success';

      const retried = await svc.payouts.retry(
        seller.id,
        first.id,
      );

      expect(retried.status).toBe(PayoutStatus.PAID);
      expect(retried.reference).toBe(first.reference);
      expect(svc.paystack.transfers).toHaveLength(2);
    } finally {
      quiet();
    }
  });

  it('does not resend when the connection drops and the outcome is unknown', async () => {
    const quiet = silenceLogs();

    try {
      const { seller, buyer, request } = await paidOrder();

      await svc.payouts.saveAccount(seller.id, ACCOUNT);

      svc.paystack.transferBehaviour = 'network-error';

      await svc.payouts.confirmDelivery(buyer.id, request.id);
      await processPayout(request.id);

      const payout = await payoutOf(request.id);

      expect(payout.status).toBe(PayoutStatus.PROCESSING);

      await expect(
        svc.payouts.retry(seller.id, payout.id),
      ).rejects.toThrow(BadRequestException);

      svc.paystack.setTransferStatus(payout.reference, 'success');

      expect(
        (await svc.payouts.refresh(seller.id, payout.id)).status,
      ).toBe(PayoutStatus.PAID);

      expect(svc.paystack.transfers).toHaveLength(1);
    } finally {
      quiet();
    }
  });

  it('puts a payout back to pending when Paystack has no record of it after a while', async () => {
    const quiet = silenceLogs();

    try {
      const { seller, buyer, request } = await paidOrder();

      await svc.payouts.saveAccount(seller.id, ACCOUNT);

      svc.paystack.transferBehaviour = 'network-error';

      await svc.payouts.confirmDelivery(buyer.id, request.id);
      await processPayout(request.id);

      const payout = await payoutOf(request.id);

      await svc.payouts.refresh(seller.id, payout.id);

      expect((await payoutOf(request.id)).status).toBe(
        PayoutStatus.PROCESSING,
      );

      await prisma.payout.update({
        where: { id: payout.id },
        data: {
          updatedAt: new Date(Date.now() - 60 * 60 * 1000),
        },
      });

      await svc.payouts.refresh(seller.id, payout.id);

      expect((await payoutOf(request.id)).status).toBe(
        PayoutStatus.PENDING,
      );

      svc.paystack.transferBehaviour = 'success';

      expect(
        (await svc.payouts.retry(seller.id, payout.id)).status,
      ).toBe(PayoutStatus.PAID);
    } finally {
      quiet();
    }
  });

  it('marks failed and reversed transfers as failed, and retries them with a new reference', async () => {
    const quiet = silenceLogs();

    try {
      const { seller, buyer, request } = await paidOrder();

      await svc.payouts.saveAccount(seller.id, ACCOUNT);

      svc.paystack.transferBehaviour = 'pending';

      await svc.payouts.confirmDelivery(buyer.id, request.id);
      await processPayout(request.id);

      const first = await payoutOf(request.id);

      svc.paystack.setTransferStatus(first.reference, 'reversed');

      expect(
        (await svc.payouts.refresh(seller.id, first.id)).status,
      ).toBe(PayoutStatus.FAILED);

      svc.paystack.transferBehaviour = 'success';

      const retried = await svc.payouts.retry(
        seller.id,
        first.id,
      );

      expect(retried.status).toBe(PayoutStatus.PAID);
      expect(retried.reference).not.toBe(first.reference);

      expect(
        svc.paystack.transfers.map((transfer) => transfer.reference),
      ).toEqual([first.reference, retried.reference]);
    } finally {
      quiet();
    }
  });

  it('lets only the owner retry or check a payout, and not a paid one', async () => {
    const { seller, buyer, request } = await paidOrder();

    await svc.payouts.saveAccount(seller.id, ACCOUNT);
    await svc.payouts.confirmDelivery(buyer.id, request.id);
    await processPayout(request.id);

    const payout = await payoutOf(request.id);

    const otherFarmer = await makeUser(prisma, {
      roles: [RoleCode.FARMER],
    });

    await expect(
      svc.payouts.retry(otherFarmer.id, payout.id),
    ).rejects.toThrow(NotFoundException);

    await expect(
      svc.payouts.refresh(otherFarmer.id, payout.id),
    ).rejects.toThrow(NotFoundException);

    await expect(
      svc.payouts.retry(seller.id, payout.id),
    ).rejects.toThrow(/cannot be retried/);
  });
});

// ---------------------------------------------------------
// TRANSFER WEBHOOKS
// ---------------------------------------------------------

describe('transfer webhooks', () => {
  it('marks a payout paid when a correctly signed transfer.success arrives', async () => {
    const { seller, buyer, request } = await paidOrder();

    await svc.payouts.saveAccount(seller.id, ACCOUNT);

    svc.paystack.transferBehaviour = 'pending';

    await svc.payouts.confirmDelivery(buyer.id, request.id);
    await processPayout(request.id);

    const payout = await payoutOf(request.id);

    svc.paystack.setTransferStatus(payout.reference, 'success');

    const body = transferEvent(
      'transfer.success',
      payout.reference,
    );

    await svc.payments.handleWebhook(
      Buffer.from(body),
      sign(body),
    );

    expect((await payoutOf(request.id)).status).toBe(
      PayoutStatus.PAID,
    );
  });

  it('marks a payout failed when transfer.failed arrives', async () => {
    const { seller, buyer, request } = await paidOrder();

    await svc.payouts.saveAccount(seller.id, ACCOUNT);

    svc.paystack.transferBehaviour = 'pending';

    await svc.payouts.confirmDelivery(buyer.id, request.id);
    await processPayout(request.id);

    const payout = await payoutOf(request.id);

    svc.paystack.setTransferStatus(payout.reference, 'failed');

    const body = transferEvent(
      'transfer.failed',
      payout.reference,
    );

    await svc.payments.handleWebhook(
      Buffer.from(body),
      sign(body),
    );

    expect((await payoutOf(request.id)).status).toBe(
      PayoutStatus.FAILED,
    );
  });

  it('trusts Paystack, not the webhook body', async () => {
    const { seller, buyer, request } = await paidOrder();

    await svc.payouts.saveAccount(seller.id, ACCOUNT);

    svc.paystack.transferBehaviour = 'pending';

    await svc.payouts.confirmDelivery(buyer.id, request.id);
    await processPayout(request.id);

    const payout = await payoutOf(request.id);

    // The signed webhook claims success, but Paystack still says pending.
    const body = transferEvent(
      'transfer.success',
      payout.reference,
    );

    await svc.payments.handleWebhook(
      Buffer.from(body),
      sign(body),
    );

    expect((await payoutOf(request.id)).status).toBe(
      PayoutStatus.PROCESSING,
    );
  });

  it('ignores a transfer that is not ours', async () => {
    const body = transferEvent(
      'transfer.success',
      'lyeph-payout-does-not-exist',
    );

    await expect(
      svc.payments.handleWebhook(
        Buffer.from(body),
        sign(body),
      ),
    ).resolves.toEqual({ received: true });

    expect(svc.paystack.transferVerifyCalls).toBe(0);
  });

  it('is harmless when the same webhook is delivered twice', async () => {
    const { seller, buyer, request } = await paidOrder();

    await svc.payouts.saveAccount(seller.id, ACCOUNT);

    svc.paystack.transferBehaviour = 'pending';

    await svc.payouts.confirmDelivery(buyer.id, request.id);
    await processPayout(request.id);

    const payout = await payoutOf(request.id);

    svc.paystack.setTransferStatus(payout.reference, 'success');

    const body = transferEvent(
      'transfer.success',
      payout.reference,
    );

    await svc.payments.handleWebhook(
      Buffer.from(body),
      sign(body),
    );

    await svc.payments.handleWebhook(
      Buffer.from(body),
      sign(body),
    );

    expect(
      emailsTo(seller.email).filter((mail) =>
        mail.subject.includes('was sent'),
      ),
    ).toHaveLength(1);
  });
});

// ---------------------------------------------------------
// FARMER PAYOUT SUMMARY
// ---------------------------------------------------------

describe('the farmer payouts summary', () => {
  it('adds up what has been paid and what is still on its way', async () => {
    const { seller, buyer, request } = await paidOrder();

    await svc.payouts.saveAccount(seller.id, ACCOUNT);

    await svc.payouts.confirmDelivery(buyer.id, request.id);
    await processPayout(request.id);

    const summary = await svc.payouts.mine(seller.id);

    expect(summary.totals).toEqual({
      paid: '750000.00',
      onTheWay: '0.00',
    });

    expect(summary.items).toHaveLength(1);
    expect(summary.account?.accountNumber).toBe('******6789');
  });

  it('shows a payout in the 48-hour inspection period as on its way', async () => {
    const { seller, buyer, request } = await paidOrder();

    await svc.payouts.confirmDelivery(buyer.id, request.id);

    const summary = await svc.payouts.mine(seller.id);

    expect(summary.totals).toEqual({
      paid: '0.00',
      onTheWay: '750000.00',
    });

    expect(summary.account).toBeNull();
    expect(summary.items[0].status).toBe(PayoutStatus.PENDING);
  });
});
