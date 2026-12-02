
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  ForbiddenException,
} from '@nestjs/common';

import {
  DisputeResolution,
  DisputeStatus,
  PayoutStatus,
  Prisma,
} from '@lyeph/database';

import { PrismaService } from '../prisma/prisma.service';

import {
  CreateDisputeDto,
  SellerDisputeResponseDto,
  ResolveDisputeDto,
  ListDisputesQueryDto,
} from './disputes.dto';

const disputeInclude = {
  buyer: {
    select: {
      id: true,
      firstName: true,
      lastName: true,
    },
  },
  seller: {
    select: {
      id: true,
      firstName: true,
      lastName: true,
    },
  },
  request: {
    select: {
      id: true,
      quantity: true,
      totalAmount: true,
      paidAt: true,
      deliveredAt: true,
      listing: {
        select: {
          id: true,
          cropName: true,
          unit: true,
        },
      },
      payout: {
        select: {
          id: true,
          status: true,
          amount: true,
          releaseAt: true,
          paidAt: true,
        },
      },
    },
  },
  resolvedBy: {
    select: {
      id: true,
      firstName: true,
      lastName: true,
    },
  },
} satisfies Prisma.DisputeInclude;

type AdminListQuery = {
  status?: DisputeStatus;
  page?: number | string;
  limit?: number | string;
};

@Injectable()
export class DisputesService {
  constructor(private readonly prisma: PrismaService) {}

  // ---------------------------------------------------------
  // SHARED: PAGINATED DISPUTE LIST
  // ---------------------------------------------------------

  private async listDisputes(
    where: Prisma.DisputeWhereInput,
    query: AdminListQuery = {},
  ) {
    const requestedPage = Number(query.page ?? 1);
    const requestedLimit = Number(query.limit ?? 20);

    const page =
      Number.isFinite(requestedPage) && requestedPage > 0
        ? Math.floor(requestedPage)
        : 1;

    const limit =
      Number.isFinite(requestedLimit) && requestedLimit > 0
        ? Math.min(100, Math.floor(requestedLimit))
        : 20;

    const [items, total] = await this.prisma.$transaction([
      this.prisma.dispute.findMany({
        where,
        orderBy: {
          createdAt: 'desc',
        },
        skip: (page - 1) * limit,
        take: limit,
        include: disputeInclude,
      }),

      this.prisma.dispute.count({
        where,
      }),
    ]);

    return {
      items,
      total,
      page,
      limit,
      pages: Math.max(1, Math.ceil(total / limit)),
    };
  }

  // ---------------------------------------------------------
  // BUYER: OPEN A DISPUTE
  // ---------------------------------------------------------

  async openDispute(
    buyerId: string,
    requestId: string,
    dto: CreateDisputeDto,
  ) {
    return this.prisma.$transaction(async (db) => {
      /*
       * Lock the purchase request to coordinate dispute creation
       * with payout processing.
       */
      const locked = await db.$queryRaw<
        Array<{ id: string }>
      >`
        SELECT "id"
        FROM "PurchaseRequest"
        WHERE "id" = ${requestId}
        FOR UPDATE
      `;

      if (locked.length === 0) {
        throw new NotFoundException(
          'Purchase request not found.',
        );
      }

      const request = await db.purchaseRequest.findFirst({
        where: {
          id: requestId,
          buyerId,
        },
        include: {
          listing: {
            select: {
              sellerId: true,
            },
          },
          payout: {
            select: {
              id: true,
              status: true,
              paidAt: true,
            },
          },
        },
      });

      if (!request) {
        throw new NotFoundException(
          'Purchase request not found.',
        );
      }

      if (!request.paidAt) {
        throw new BadRequestException(
          'A dispute can only be opened for a purchase that has been paid for.',
        );
      }

      const existing = await db.dispute.findUnique({
        where: {
          requestId,
        },
        select: {
          id: true,
        },
      });

      if (existing) {
        throw new ConflictException(
          'A dispute has already been opened for this purchase.',
        );
      }

      const payoutStatus = request.payout?.status;

      const transferAlreadyStarted =
        payoutStatus === PayoutStatus.PROCESSING ||
        payoutStatus === PayoutStatus.PAID;

      const dispute = await db.dispute.create({
        data: {
          requestId,
          buyerId,
          sellerId: request.listing.sellerId,
          reason: dto.reason,
          description: dto.description,
          evidenceUrls: dto.evidenceUrls ?? [],
          status: DisputeStatus.OPEN,
          payoutHold: !transferAlreadyStarted,
        },
        include: disputeInclude,
      });

      return {
        ...dispute,
        recoveryLimited: transferAlreadyStarted,
        message: transferAlreadyStarted
          ? 'Your complaint has been recorded. The payout has already entered processing or has been paid, so recovery of funds may be limited.'
          : 'Your complaint has been recorded. The seller payout is held pending investigation.',
      };
    });
  }

  // ---------------------------------------------------------
  // BUYER: VIEW OWN DISPUTES
  // ---------------------------------------------------------

  async buyerDisputes(
    buyerId: string,
    _query?: ListDisputesQueryDto,
  ) {
    return this.prisma.dispute.findMany({
      where: {
        buyerId,
      },
      orderBy: {
        createdAt: 'desc',
      },
      include: disputeInclude,
    });
  }

  // Backward-compatible method
  async mine(buyerId: string) {
    return this.buyerDisputes(buyerId);
  }

  // ---------------------------------------------------------
  // SELLER: VIEW DISPUTES AGAINST THEIR SALES
  // ---------------------------------------------------------

  async sellerDisputes(
    sellerId: string,
    _query?: ListDisputesQueryDto,
  ) {
    return this.prisma.dispute.findMany({
      where: {
        sellerId,
      },
      orderBy: {
        createdAt: 'desc',
      },
      include: disputeInclude,
    });
  }

  // ---------------------------------------------------------
  // VIEW ONE DISPUTE
  // ---------------------------------------------------------

  async getOne(
    disputeId: string,
    userId: string,
    roles: string[] = [],
  ) {
    const dispute = await this.prisma.dispute.findUnique({
      where: {
        id: disputeId,
      },
      include: disputeInclude,
    });

    if (!dispute) {
      throw new NotFoundException('Dispute not found.');
    }

    const isAdmin = roles.includes('ADMIN');

    const isParticipant =
      dispute.buyerId === userId ||
      dispute.sellerId === userId;

    if (!isAdmin && !isParticipant) {
      throw new ForbiddenException(
        'You are not allowed to view this dispute.',
      );
    }

    return {
      ...dispute,
      recoveryLimited:
        dispute.request.payout?.status === PayoutStatus.PAID ||
        dispute.request.payout?.status ===
          PayoutStatus.PROCESSING,
    };
  }

  // ---------------------------------------------------------
  // SELLER: RESPOND TO A DISPUTE
  // ---------------------------------------------------------

  async sellerRespond(
    disputeId: string,
    sellerId: string,
    dto: SellerDisputeResponseDto,
  ) {
    const dispute = await this.prisma.dispute.findFirst({
      where: {
        id: disputeId,
        sellerId,
      },
      select: {
        id: true,
        status: true,
      },
    });

    if (!dispute) {
      throw new NotFoundException('Dispute not found.');
    }

    if (
      dispute.status === DisputeStatus.RESOLVED ||
      dispute.status === DisputeStatus.CLOSED
    ) {
      throw new BadRequestException(
        'This dispute is already closed and cannot receive a seller response.',
      );
    }

    const updated = await this.prisma.dispute.updateMany({
      where: {
        id: disputeId,
        sellerId,
        status: {
          in: [
            DisputeStatus.OPEN,
            DisputeStatus.AWAITING_SELLER,
            DisputeStatus.UNDER_REVIEW,
          ],
        },
      },
      data: {
        sellerResponse: dto.response,
        sellerRespondedAt: new Date(),
        status: DisputeStatus.UNDER_REVIEW,
      },
    });

    if (updated.count === 0) {
      throw new BadRequestException(
        'This dispute was just updated. Refresh and try again.',
      );
    }

    return this.prisma.dispute.findUnique({
      where: {
        id: disputeId,
      },
      include: disputeInclude,
    });
  }

  // Backward-compatible method
  async sellerResponse(
    disputeId: string,
    sellerId: string,
    dto: SellerDisputeResponseDto,
  ) {
    return this.sellerRespond(disputeId, sellerId, dto);
  }

  // ---------------------------------------------------------
  // ADMIN: LIST DISPUTES
  // ---------------------------------------------------------

  async adminDisputes(
    query: ListDisputesQueryDto = {},
  ) {
    const where: Prisma.DisputeWhereInput = {
      ...(query.status ? { status: query.status } : {}),
    };

    return this.listDisputes(where, query);
  }

  // Backward-compatible method
  async adminList(query: AdminListQuery = {}) {
    const where: Prisma.DisputeWhereInput = {
      ...(query.status ? { status: query.status } : {}),
    };

    return this.listDisputes(where, query);
  }

  // ---------------------------------------------------------
  // ADMIN: RESOLVE A DISPUTE
  // ---------------------------------------------------------

  async resolve(
    disputeId: string,
    adminId: string,
    dto: ResolveDisputeDto,
  ) {
    return this.prisma.$transaction(async (db) => {
      const dispute = await db.dispute.findUnique({
        where: {
          id: disputeId,
        },
        include: {
          request: {
            include: {
              payout: true,
            },
          },
        },
      });

      if (!dispute) {
        throw new NotFoundException('Dispute not found.');
      }

      if (
        dispute.status === DisputeStatus.RESOLVED ||
        dispute.status === DisputeStatus.CLOSED
      ) {
        throw new BadRequestException(
          'This dispute has already been resolved or closed.',
        );
      }

      const totalAmount = new Prisma.Decimal(
        dispute.request.totalAmount,
      );

      let resolutionAmount: Prisma.Decimal | null = null;

      if (
        dto.resolution === DisputeResolution.REFUND_BUYER
      ) {
        resolutionAmount = totalAmount;
      }

      if (
        dto.resolution === DisputeResolution.PARTIAL_REFUND
      ) {
        if (
          dto.resolutionAmount === undefined ||
          dto.resolutionAmount === null
        ) {
          throw new BadRequestException(
            'Enter the amount to be refunded for a partial refund.',
          );
        }

        resolutionAmount = new Prisma.Decimal(
          dto.resolutionAmount,
        );

        if (
          resolutionAmount.lte(0) ||
          resolutionAmount.gte(totalAmount)
        ) {
          throw new BadRequestException(
            'A partial refund must be greater than zero and less than the full purchase amount.',
          );
        }
      }

      const refundDecision =
        dto.resolution === DisputeResolution.REFUND_BUYER ||
        dto.resolution === DisputeResolution.PARTIAL_REFUND;

      const payoutStatus = dispute.request.payout?.status;

      const payoutCanStillBeHeld =
        !payoutStatus ||
        payoutStatus === PayoutStatus.PENDING ||
        payoutStatus === PayoutStatus.FAILED;

      const keepPayoutOnHold =
        refundDecision && payoutCanStillBeHeld;

      const updated = await db.dispute.updateMany({
        where: {
          id: disputeId,
          status: {
            notIn: [
              DisputeStatus.RESOLVED,
              DisputeStatus.CLOSED,
            ],
          },
        },
        data: {
          resolution: dto.resolution,
          resolutionNote: dto.resolutionNote,
          resolutionAmount,
          status: DisputeStatus.RESOLVED,
          resolvedById: adminId,
          resolvedAt: new Date(),
          payoutHold: keepPayoutOnHold,
        },
      });

      if (updated.count === 0) {
        throw new BadRequestException(
          'This dispute was just updated. Refresh and try again.',
        );
      }

      const resolved = await db.dispute.findUnique({
        where: {
          id: disputeId,
        },
        include: disputeInclude,
      });

      return {
        dispute: resolved,
        payoutHold: keepPayoutOnHold,
        recoveryLimited:
          payoutStatus === PayoutStatus.PAID ||
          payoutStatus === PayoutStatus.PROCESSING,
        refundExecution: refundDecision
          ? 'NOT_PROCESSED'
          : 'NOT_REQUIRED',
        message: refundDecision
          ? keepPayoutOnHold
            ? 'The refund decision has been recorded and the seller payout remains on hold. The actual refund must still be processed and verified through the payment provider.'
            : 'The refund decision has been recorded, but the seller payout has already entered processing or has been paid. Recovery may be limited. No automatic Paystack refund has been executed.'
          : dto.resolution ===
              DisputeResolution.RELEASE_SELLER_PAYOUT
            ? 'The seller payout hold has been released. The payout will be eligible for processing when its release time has passed.'
            : 'The dispute decision has been recorded. No refund is required.',
      };
    });
  }
}
