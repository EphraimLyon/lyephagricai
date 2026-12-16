
import {
  DisputeReason,
  DisputeResolution,
  DisputeStatus,
  PayoutStatus,
  RoleCode,
} from '@lyeph/database';

import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from 'vitest';

import {
  createTestPrisma,
  ensureRoles,
  resetDb,
  makeUser,
} from './helpers';

describe('Disputes integration tests', () => {
  let prisma: ReturnType<typeof createTestPrisma>;

  let buyer: any;
  let seller: any;
  let admin: any;
  let purchaseRequest: any;

  beforeAll(async () => {
    prisma = createTestPrisma();

    await prisma.$connect();
    await ensureRoles(prisma);
  });

  beforeEach(async () => {
    await resetDb(prisma);

    // Create test users.
    buyer = await makeUser(prisma, {
      roles: [RoleCode.BUYER],
    });

    seller = await makeUser(prisma, {
      roles: [RoleCode.FARMER],
    });

    admin = await makeUser(prisma, {
      roles: [RoleCode.ADMIN],
    });

    // Create the seller's farm.
    const farm = await prisma.farm.create({
      data: {
        owner: {
          connect: { id: seller.id },
        },
        name: 'Dispute Test Farm',
        state: 'Rivers',
        sizeHectares: 5,
        farmType: 'CROP',
        ownership: 'OWNED',
      },
    });

    // Create a marketplace listing.
    const listing = await prisma.listing.create({
      data: {
        seller: {
          connect: { id: seller.id },
        },
        farm: {
          connect: { id: farm.id },
        },
        cropName: 'Maize',
        description: 'Test maize listing',
        unit: 'KG',
        quantity: 100,
        availableQuantity: 100,
        pricePerUnit: 500,
        state: 'Rivers',
        status: 'ACTIVE',
      },
    });

    // Create a paid purchase request.
    purchaseRequest = await prisma.purchaseRequest.create({
      data: {
        buyer: {
          connect: { id: buyer.id },
        },
        listing: {
          connect: { id: listing.id },
        },
        quantity: 10,
        unitPrice: 500,
        totalAmount: 5000,
        status: 'ACCEPTED',
        paidAt: new Date(),
      },
    });
  });

  afterAll(async () => {
    if (prisma) {
      await prisma.$disconnect();
    }
  });

  it('creates a dispute with a payout hold', async () => {
    const dispute = await prisma.dispute.create({
      data: {
        requestId: purchaseRequest.id,
        buyerId: buyer.id,
        sellerId: seller.id,
        reason: DisputeReason.DAMAGED_ITEM,
        description: 'The delivered maize was damaged.',
        status: DisputeStatus.OPEN,
        payoutHold: true,
      },
    });

    expect(dispute.status).toBe(DisputeStatus.OPEN);
    expect(dispute.payoutHold).toBe(true);

    const saved = await prisma.dispute.findUnique({
      where: {
        id: dispute.id,
      },
    });

    expect(saved).not.toBeNull();
    expect(saved?.buyerId).toBe(buyer.id);
    expect(saved?.sellerId).toBe(seller.id);
  });

  it('allows a seller to respond to a dispute', async () => {
    const dispute = await prisma.dispute.create({
      data: {
        requestId: purchaseRequest.id,
        buyerId: buyer.id,
        sellerId: seller.id,
        reason: DisputeReason.QUALITY_ISSUE,
        description: 'The quality was not as expected.',
        payoutHold: true,
      },
    });

    const updated = await prisma.dispute.update({
      where: {
        id: dispute.id,
      },
      data: {
        sellerResponse: 'We inspected the goods before delivery.',
        sellerRespondedAt: new Date(),
        status: DisputeStatus.UNDER_REVIEW,
      },
    });

    expect(updated.sellerResponse).toBe(
      'We inspected the goods before delivery.',
    );

    expect(updated.status).toBe(DisputeStatus.UNDER_REVIEW);
    expect(updated.sellerRespondedAt).not.toBeNull();
  });

  it('records a late complaint after the seller has been paid', async () => {
    const payout = await prisma.payout.create({
      data: {
        request: {
          connect: {
            id: purchaseRequest.id,
          },
        },
        seller: {
          connect: {
            id: seller.id,
          },
        },
        grossAmount: 5000,
        feeAmount: 0,
        amount: 5000,
        reference: `dispute-test-${purchaseRequest.id}`,
        status: PayoutStatus.PAID,
        paidAt: new Date(),
        releaseAt: new Date(
          Date.now() - 48 * 60 * 60 * 1000,
        ),
      },
    });

    const dispute = await prisma.dispute.create({
      data: {
        requestId: purchaseRequest.id,
        buyerId: buyer.id,
        sellerId: seller.id,
        reason: DisputeReason.DAMAGED_ITEM,
        description: 'I discovered damage after delivery.',
        payoutHold: false,
      },
    });

    expect(dispute.payoutHold).toBe(false);

    const savedPayout = await prisma.payout.findUnique({
      where: {
        id: payout.id,
      },
    });

    expect(savedPayout).not.toBeNull();
    expect(savedPayout?.status).toBe(PayoutStatus.PAID);
  });

  it('records an administrator refund decision without claiming that money was refunded', async () => {
    const dispute = await prisma.dispute.create({
      data: {
        requestId: purchaseRequest.id,
        buyerId: buyer.id,
        sellerId: seller.id,
        reason: DisputeReason.WRONG_ITEM,
        description: 'The wrong crop was delivered.',
        payoutHold: true,
      },
    });

    const updated = await prisma.dispute.update({
      where: {
        id: dispute.id,
      },
      data: {
        resolution: DisputeResolution.REFUND_BUYER,
        resolutionAmount: 5000,
        resolutionNote: 'Refund approved after reviewing evidence.',
        status: DisputeStatus.RESOLVED,
        resolvedById: admin.id,
        resolvedAt: new Date(),
        payoutHold: true,
      },
    });

    expect(updated.resolution).toBe(
      DisputeResolution.REFUND_BUYER,
    );

    expect(updated.payoutHold).toBe(true);
    expect(updated.resolvedById).toBe(admin.id);
  });

  it('prevents two disputes from being created for the same purchase', async () => {
    await prisma.dispute.create({
      data: {
        requestId: purchaseRequest.id,
        buyerId: buyer.id,
        sellerId: seller.id,
        reason: DisputeReason.OTHER,
        description: 'First complaint.',
      },
    });

    await expect(
      prisma.dispute.create({
        data: {
          requestId: purchaseRequest.id,
          buyerId: buyer.id,
          sellerId: seller.id,
          reason: DisputeReason.OTHER,
          description: 'Second complaint.',
        },
      }),
    ).rejects.toMatchObject({
      code: 'P2002',
    });
  });
});
