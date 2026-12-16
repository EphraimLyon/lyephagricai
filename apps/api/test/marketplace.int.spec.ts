import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { BadRequestException, ConflictException, Logger, NotFoundException } from '@nestjs/common';
import {
  ListingStatus,
  PurchaseRequestStatus as S,
  RoleCode,
  TransactionCategory,
  TransactionType,
} from '@lyeph/database';
import { createTestPrisma, ensureRoles, makeFarm, makeServices, makeUser, resetDb } from './helpers';

const prisma = createTestPrisma();
let svc: ReturnType<typeof makeServices>;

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

// One farmer selling maize (linked to a farm) and two buyers.
async function setup(quantity = 100) {
  const seller = await makeUser(prisma, { roles: [RoleCode.FARMER], firstName: 'Chidi' });
  const buyerA = await makeUser(prisma, { roles: [RoleCode.BUYER], firstName: 'Ada' });
  const buyerB = await makeUser(prisma, { roles: [RoleCode.BUYER], firstName: 'Bola' });
  const farm = await makeFarm(prisma, seller.id);
  const listing = await svc.market.createListing(seller.id, {
    cropName: 'Maize',
    unit: 'bag',
    quantity,
    pricePerUnit: 25000,
    state: 'Osun',
    farmId: farm.id,
  });
  return { seller, buyerA, buyerB, farm, listing };
}

const stock = async (listingId: string) =>
  Number((await prisma.listing.findUniqueOrThrow({ where: { id: listingId } })).availableQuantity);

const statusOf = async (requestId: string) =>
  (await prisma.purchaseRequest.findUniqueOrThrow({ where: { id: requestId } })).status;

describe('creating requests', () => {
  it('fixes the price and calculates the total', async () => {
    const { seller, buyerA, listing } = await setup();
    const request = await svc.market.createRequest(buyerA.id, listing.id, { quantity: 30 });

    expect(request.unitPrice.toFixed(2)).toBe('25000.00');
    expect(request.totalAmount.toFixed(2)).toBe('750000.00');

    // The farmer raises the price afterwards. The agreed price must not change.
    await svc.market.updateListing(seller.id, listing.id, { pricePerUnit: 30000 });
    const after = await prisma.purchaseRequest.findUniqueOrThrow({ where: { id: request.id } });
    expect(after.unitPrice.toFixed(2)).toBe('25000.00');
    expect(after.totalAmount.toFixed(2)).toBe('750000.00');
  });

  it('does not let you buy your own listing', async () => {
    const { seller, listing } = await setup();
    await expect(svc.market.createRequest(seller.id, listing.id, { quantity: 5 })).rejects.toThrow(
      BadRequestException,
    );
  });

  it('rejects a quantity above what is available', async () => {
    const { buyerA, listing } = await setup(100);
    await expect(svc.market.createRequest(buyerA.id, listing.id, { quantity: 101 })).rejects.toThrow(
      /Only 100 available/,
    );
  });

  it('allows only one pending request per buyer per listing', async () => {
    const { buyerA, listing } = await setup();
    await svc.market.createRequest(buyerA.id, listing.id, { quantity: 10 });
    await expect(svc.market.createRequest(buyerA.id, listing.id, { quantity: 5 })).rejects.toThrow(
      ConflictException,
    );
  });

  it('does not accept requests on a closed listing', async () => {
    const { seller, buyerA, listing } = await setup();
    await svc.market.updateListing(seller.id, listing.id, { status: 'CLOSED' });
    await expect(svc.market.createRequest(buyerA.id, listing.id, { quantity: 5 })).rejects.toThrow(
      NotFoundException,
    );
  });
});

describe('accepting requests', () => {
  it('reserves the stock', async () => {
    const { seller, buyerA, listing } = await setup(100);
    const request = await svc.market.createRequest(buyerA.id, listing.id, { quantity: 30 });

    await svc.market.accept(seller.id, request.id);

    expect(await statusOf(request.id)).toBe(S.ACCEPTED);
    expect(await stock(listing.id)).toBe(70);
  });

  it('marks the listing sold out when the stock reaches zero', async () => {
    const { seller, buyerA, listing } = await setup(100);
    const request = await svc.market.createRequest(buyerA.id, listing.id, { quantity: 100 });

    await svc.market.accept(seller.id, request.id);

    const after = await prisma.listing.findUniqueOrThrow({ where: { id: listing.id } });
    expect(Number(after.availableQuantity)).toBe(0);
    expect(after.status).toBe(ListingStatus.SOLD_OUT);
  });

  it('only lets the owner of the listing accept', async () => {
    const { buyerA, listing } = await setup();
    const otherFarmer = await makeUser(prisma, { roles: [RoleCode.FARMER] });
    const request = await svc.market.createRequest(buyerA.id, listing.id, { quantity: 10 });

    await expect(svc.market.accept(otherFarmer.id, request.id)).rejects.toThrow(NotFoundException);
    expect(await statusOf(request.id)).toBe(S.PENDING);
  });

  it('cannot be accepted twice', async () => {
    const { seller, buyerA, listing } = await setup(100);
    const request = await svc.market.createRequest(buyerA.id, listing.id, { quantity: 30 });

    await svc.market.accept(seller.id, request.id);
    await expect(svc.market.accept(seller.id, request.id)).rejects.toThrow(BadRequestException);
    expect(await stock(listing.id)).toBe(70); // reserved once, not twice
  });

  it('never oversells when two requests are accepted one after the other', async () => {
    const { seller, buyerA, buyerB, listing } = await setup(50);
    const a = await svc.market.createRequest(buyerA.id, listing.id, { quantity: 40 });
    const b = await svc.market.createRequest(buyerB.id, listing.id, { quantity: 40 });

    await svc.market.accept(seller.id, a.id);
    await expect(svc.market.accept(seller.id, b.id)).rejects.toThrow(/Not enough stock/);

    expect(await statusOf(b.id)).toBe(S.PENDING); // rolled back, not half-accepted
    expect(await stock(listing.id)).toBe(10);
  });

  it('never oversells when two requests are accepted at the same moment', async () => {
    const { seller, buyerA, buyerB, listing } = await setup(50);
    const a = await svc.market.createRequest(buyerA.id, listing.id, { quantity: 40 });
    const b = await svc.market.createRequest(buyerB.id, listing.id, { quantity: 40 });

    const results = await Promise.allSettled([
      svc.market.accept(seller.id, a.id),
      svc.market.accept(seller.id, b.id),
    ]);

    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(await stock(listing.id)).toBe(10);
    expect(await prisma.purchaseRequest.count({ where: { status: S.ACCEPTED } })).toBe(1);
  });
});

describe('recording the sale as income', () => {
  it('creates an income transaction when asked', async () => {
    const { seller, buyerA, farm, listing } = await setup();
    const request = await svc.market.createRequest(buyerA.id, listing.id, { quantity: 30 });

    const result = await svc.market.accept(seller.id, request.id, { recordIncome: true });

    expect(result.incomeRecorded).toBe(true);
    const rows = await prisma.financeTransaction.findMany();
    expect(rows).toHaveLength(1);
    expect(rows[0].type).toBe(TransactionType.INCOME);
    expect(rows[0].category).toBe(TransactionCategory.CROP_SALES);
    expect(rows[0].farmId).toBe(farm.id);
    expect(rows[0].amount.toFixed(2)).toBe('750000.00');
  });

  it('does not create one by default', async () => {
    const { seller, buyerA, listing } = await setup();
    const request = await svc.market.createRequest(buyerA.id, listing.id, { quantity: 30 });

    const result = await svc.market.accept(seller.id, request.id);

    expect(result.incomeRecorded).toBe(false);
    expect(await prisma.financeTransaction.count()).toBe(0);
  });

  it('does nothing when the listing is not linked to a farm', async () => {
    const { seller, buyerA } = await setup();
    const loose = await svc.market.createListing(seller.id, {
      cropName: 'Yam',
      unit: 'kg',
      quantity: 50,
      pricePerUnit: 1000,
      state: 'Osun',
    });
    const request = await svc.market.createRequest(buyerA.id, loose.id, { quantity: 10 });

    const result = await svc.market.accept(seller.id, request.id, { recordIncome: true });

    expect(result.incomeRecorded).toBe(false);
    expect(await prisma.financeTransaction.count()).toBe(0);
  });

  it('records no income when the acceptance fails', async () => {
    const { seller, buyerA, buyerB, listing } = await setup(50);
    const a = await svc.market.createRequest(buyerA.id, listing.id, { quantity: 40 });
    const b = await svc.market.createRequest(buyerB.id, listing.id, { quantity: 40 });

    await svc.market.accept(seller.id, a.id, { recordIncome: true });
    await expect(svc.market.accept(seller.id, b.id, { recordIncome: true })).rejects.toThrow();

    expect(await prisma.financeTransaction.count()).toBe(1); // only the first sale
  });
});

describe('cancelling and declining', () => {
  it('lets the buyer cancel a pending request, and only once', async () => {
    const { buyerA, listing } = await setup();
    const request = await svc.market.createRequest(buyerA.id, listing.id, { quantity: 10 });

    await svc.market.cancel(buyerA.id, request.id);
    expect(await statusOf(request.id)).toBe(S.CANCELLED);
    await expect(svc.market.cancel(buyerA.id, request.id)).rejects.toThrow(BadRequestException);
  });

  it('does not let a cancelled request be accepted', async () => {
    const { seller, buyerA, listing } = await setup();
    const request = await svc.market.createRequest(buyerA.id, listing.id, { quantity: 10 });
    await svc.market.cancel(buyerA.id, request.id);

    await expect(svc.market.accept(seller.id, request.id)).rejects.toThrow(BadRequestException);
    expect(await stock(listing.id)).toBe(100);
  });

  it('lets the seller decline, after which the buyer cannot cancel', async () => {
    const { seller, buyerA, listing } = await setup();
    const request = await svc.market.createRequest(buyerA.id, listing.id, { quantity: 10 });

    await svc.market.decline(seller.id, request.id);
    expect(await statusOf(request.id)).toBe(S.DECLINED);
    await expect(svc.market.cancel(buyerA.id, request.id)).rejects.toThrow(BadRequestException);
  });

  it('does not let a buyer cancel once the request is accepted', async () => {
    const { seller, buyerA, listing } = await setup();
    const request = await svc.market.createRequest(buyerA.id, listing.id, { quantity: 10 });
    await svc.market.accept(seller.id, request.id);

    await expect(svc.market.cancel(buyerA.id, request.id)).rejects.toThrow(BadRequestException);
    expect(await statusOf(request.id)).toBe(S.ACCEPTED);
  });

  it("does not let someone cancel another buyer's request", async () => {
    const { buyerA, buyerB, listing } = await setup();
    const request = await svc.market.createRequest(buyerA.id, listing.id, { quantity: 10 });

    await expect(svc.market.cancel(buyerB.id, request.id)).rejects.toThrow(NotFoundException);
    expect(await statusOf(request.id)).toBe(S.PENDING);
  });

  it('does not let the seller cancel a request (only the buyer can)', async () => {
    const { seller, buyerA, listing } = await setup();
    const request = await svc.market.createRequest(buyerA.id, listing.id, { quantity: 10 });

    await expect(svc.market.cancel(seller.id, request.id)).rejects.toThrow(NotFoundException);
  });
});

describe('privacy of contact details', () => {
  it('hides the seller contact from the buyer until acceptance', async () => {
    const { seller, buyerA, listing } = await setup();
    const request = await svc.market.createRequest(buyerA.id, listing.id, { quantity: 10 });

    const before = await svc.market.myRequests(buyerA.id);
    expect(before[0].listing.seller).not.toHaveProperty('email');
    expect(before[0].listing.seller).not.toHaveProperty('phone');

    await svc.market.accept(seller.id, request.id);

    const after = await svc.market.myRequests(buyerA.id);
    expect(after[0].listing.seller).toHaveProperty('email', seller.email);
  });

  it('hides the buyer contact from the seller until acceptance', async () => {
    const { seller, buyerA, listing } = await setup();
    const request = await svc.market.createRequest(buyerA.id, listing.id, { quantity: 10 });

    const before = await svc.market.incomingRequests(seller.id);
    expect(before[0].buyer).not.toHaveProperty('email');

    await svc.market.accept(seller.id, request.id);

    const after = await svc.market.incomingRequests(seller.id);
    expect(after[0].buyer).toHaveProperty('email', buyerA.email);
  });
});

describe('email notifications', () => {
  it('tells the farmer about a new request', async () => {
    const { seller, buyerA, listing } = await setup();
    await svc.market.createRequest(buyerA.id, listing.id, { quantity: 30 });

    expect(svc.mail.notifications).toHaveLength(1);
    expect(svc.mail.notifications[0].to).toBe(seller.email);
    expect(svc.mail.notifications[0].subject).toBe('New purchase request for Maize');
  });

  it('tells the buyer when accepted, including the farmer contact', async () => {
    const { seller, buyerA, listing } = await setup();
    const request = await svc.market.createRequest(buyerA.id, listing.id, { quantity: 30 });
    await svc.market.accept(seller.id, request.id);

    const mail = svc.mail.notifications.find((n) => n.to === buyerA.email);
    expect(mail?.subject).toContain('accepted');
    expect(mail?.lines.join(' ')).toContain(seller.email!);
  });

  it('tells the buyer when declined', async () => {
    const { seller, buyerA, listing } = await setup();
    const request = await svc.market.createRequest(buyerA.id, listing.id, { quantity: 30 });
    await svc.market.decline(seller.id, request.id);

    const mail = svc.mail.notifications.find((n) => n.to === buyerA.email);
    expect(mail?.subject).toBe('Update on your request for Maize');
  });

  it('tells the farmer when the buyer cancels', async () => {
    const { seller, buyerA, listing } = await setup();
    const request = await svc.market.createRequest(buyerA.id, listing.id, { quantity: 30 });
    await svc.market.cancel(buyerA.id, request.id);

    const mails = svc.mail.notifications.filter((n) => n.to === seller.email);
    expect(mails.map((m) => m.subject)).toContain('Request for Maize was cancelled');
  });

  it('still completes the sale if the mail server is down', async () => {
    const quiet = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const { seller, buyerA, listing } = await setup();
    const request = await svc.market.createRequest(buyerA.id, listing.id, { quantity: 30 });

    svc.mail.failNotifications = true;
    await svc.market.accept(seller.id, request.id);

    expect(await statusOf(request.id)).toBe(S.ACCEPTED);
    expect(await stock(listing.id)).toBe(70);
    quiet.mockRestore();
  });
});

describe('livestock listings', () => {
  it('records an accepted livestock sale as livestock sales income', async () => {
    const { seller, buyerA, farm } = await setup();
    const eggs = await svc.market.createListing(seller.id, {
      cropName: 'Eggs',
      kind: 'LIVESTOCK',
      unit: 'crate',
      quantity: 40,
      pricePerUnit: 3500,
      state: 'Osun',
      farmId: farm.id,
    });
    const request = await svc.market.createRequest(buyerA.id, eggs.id, { quantity: 10 });

    await svc.market.accept(seller.id, request.id, { recordIncome: true });

    const row = await prisma.financeTransaction.findFirstOrThrow();
    expect(row.category).toBe(TransactionCategory.LIVESTOCK_SALES);
    expect(row.amount.toFixed(2)).toBe('35000.00');
  });
});