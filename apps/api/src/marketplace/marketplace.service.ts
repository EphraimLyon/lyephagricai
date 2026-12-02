import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  ListingKind,
  ListingStatus as LS,
  Prisma,
  PurchaseRequestStatus as S,
  TransactionCategory,
  TransactionType,
} from '@lyeph/database';
import { MailService } from '../mail/mail.service';
import { PrismaService } from '../prisma/prisma.service';
import { AcceptRequestDto, CreateListingDto, CreateRequestDto, ListListingsQuery, UpdateListingDto } from './dto';
import {
  EmailContent,
  requestAcceptedEmail,
  requestCancelledEmail,
  requestDeclinedEmail,
  requestReceivedEmail,
} from './marketplace.emails';
import { Actor, calcTotal, canTransition, checkQuantity, contactVisible } from './marketplace.rules';

const sellerPublic = { select: { firstName: true, lastName: true } } as const;
const contactSelect = { firstName: true, lastName: true, email: true, phone: true } as const;

type Person = { firstName: string; lastName: string; email: string | null; phone: string | null };

// Names are always visible. Email and phone only after the seller accepts.
const hideContact = (p: Person, visible: boolean) =>
  visible ? p : { firstName: p.firstName, lastName: p.lastName };

const fullName = (p: { firstName: string; lastName: string }) => `${p.firstName} ${p.lastName}`;

@Injectable()
export class MarketplaceService {
  private readonly logger = new Logger(MarketplaceService.name);

  constructor(
    private prisma: PrismaService,
    private mail: MailService,
    private config: ConfigService,
  ) {}

  // Fire and forget: a failed email is logged but never blocks or undoes the action.
  private notify(to: string | null | undefined, firstName: string, content: EmailContent) {
    if (!to) return;
    const webUrl = this.config.get<string>('WEB_URL') ?? 'http://localhost:3000';
    this.mail.sendNotification(to, firstName, content, `${webUrl}${content.ctaPath}`).catch((err: Error) => {
      this.logger.error(`Failed to send "${content.subject}" to ${to}: ${err.message}`);
    });
  }

  private dealOf(request: {
    quantity: Prisma.Decimal;
    totalAmount: Prisma.Decimal;
    listing: { cropName: string; unit: string };
  }) {
    return {
      cropName: request.listing.cropName,
      quantity: request.quantity.toString(),
      unit: request.listing.unit,
      total: request.totalAmount.toString(),
    };
  }

  // ---------------------------- listings ----------------------------

  async listListings(q: ListListingsQuery) {
    const where: Prisma.ListingWhereInput = {
      status: LS.ACTIVE,
      availableQuantity: { gt: 0 },
      ...(q.state ? { state: { equals: q.state, mode: 'insensitive' } } : {}),
      ...(q.search ? { cropName: { contains: q.search, mode: 'insensitive' } } : {}),
    };

    const [items, total] = await this.prisma.$transaction([
      this.prisma.listing.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (q.page - 1) * q.limit,
        take: q.limit,
        include: { seller: sellerPublic },
      }),
      this.prisma.listing.count({ where }),
    ]);

    return { items, total, page: q.page, pages: Math.max(1, Math.ceil(total / q.limit)) };
  }

  async getListing(userId: string, id: string) {
    const listing = await this.prisma.listing.findUnique({
      where: { id },
      include: { seller: sellerPublic },
    });
    // Closed listings are only visible to their owner
    if (!listing || (listing.status === LS.CLOSED && listing.sellerId !== userId)) {
      throw new NotFoundException('Listing not found');
    }
    return { ...listing, isMine: listing.sellerId === userId };
  }

  async createListing(sellerId: string, dto: CreateListingDto) {
    if (dto.farmId) {
      const farm = await this.prisma.farm.findFirst({
        where: { id: dto.farmId, ownerId: sellerId },
        select: { id: true },
      });
      if (!farm) throw new BadRequestException('Farm not found');
    }

    return this.prisma.listing.create({
      data: {
        sellerId,
        farmId: dto.farmId,
        cropName: dto.cropName,
        kind: dto.kind,
        description: dto.description,
        unit: dto.unit,
        quantity: dto.quantity,
        availableQuantity: dto.quantity,
        pricePerUnit: dto.pricePerUnit,
        state: dto.state,
        lga: dto.lga,
        
      },
    });
  }

  myListings(sellerId: string) {
    return this.prisma.listing.findMany({
      where: { sellerId },
      orderBy: { createdAt: 'desc' },
      include: { _count: { select: { requests: { where: { status: S.PENDING } } } } },
    });
  }

  async updateListing(sellerId: string, id: string, dto: UpdateListingDto) {
    const listing = await this.prisma.listing.findFirst({ where: { id, sellerId } });
    if (!listing) throw new NotFoundException('Listing not found');

    if (dto.status === 'ACTIVE' && listing.availableQuantity.lte(0)) {
      throw new BadRequestException('This listing has no stock left');
    }

    return this.prisma.listing.update({
      where: { id },
      data: {
        pricePerUnit: dto.pricePerUnit,
        description: dto.description,
        status: dto.status === 'ACTIVE' ? LS.ACTIVE : dto.status === 'CLOSED' ? LS.CLOSED : undefined,
      },
    });
  }

  // ------------------------- buyer: requests -------------------------

  async createRequest(buyerId: string, listingId: string, dto: CreateRequestDto) {
    const listing = await this.prisma.listing.findUnique({
      where: { id: listingId },
      include: { seller: { select: { firstName: true, email: true } } },
    });
    if (!listing || listing.status !== LS.ACTIVE) throw new NotFoundException('Listing not available');
    if (listing.sellerId === buyerId) throw new BadRequestException('You cannot buy your own listing');

    const problem = checkQuantity(dto.quantity, listing.availableQuantity);
    if (problem) throw new BadRequestException(problem);

    const existing = await this.prisma.purchaseRequest.findFirst({
      where: { listingId, buyerId, status: S.PENDING },
      select: { id: true },
    });
    if (existing) throw new ConflictException('You already have a pending request for this listing');

    const request = await this.prisma.purchaseRequest.create({
      data: {
        listingId,
        buyerId,
        quantity: dto.quantity,
        unitPrice: listing.pricePerUnit, // price is fixed at the moment of the request
        totalAmount: calcTotal(listing.pricePerUnit, dto.quantity),
        message: dto.message,
      },
    });

    const buyer = await this.prisma.user.findUnique({
      where: { id: buyerId },
      select: { firstName: true, lastName: true },
    });
    this.notify(
      listing.seller.email,
      listing.seller.firstName,
      requestReceivedEmail({
        buyerName: buyer ? fullName(buyer) : 'A buyer',
        cropName: listing.cropName,
        quantity: request.quantity.toString(),
        unit: listing.unit,
        total: request.totalAmount.toString(),
        message: dto.message,
      }),
    );

    return request;
  }

  async myRequests(buyerId: string) {
    const rows = await this.prisma.purchaseRequest.findMany({
      where: { buyerId },
      orderBy: { createdAt: 'desc' },
      take: 200,
      include: {
        listing: {
          select: { id: true, cropName: true, unit: true, state: true, seller: { select: contactSelect } },
        },
      },
    });

    return rows.map((r) => ({
      ...r,
      listing: { ...r.listing, seller: hideContact(r.listing.seller, contactVisible(r.status)) },
    }));
  }

  cancel(buyerId: string, id: string) {
    return this.respond(buyerId, id, S.CANCELLED, 'BUYER');
  }

  // ------------------------ seller: requests -------------------------

  async incomingRequests(sellerId: string) {
    const rows = await this.prisma.purchaseRequest.findMany({
      where: { listing: { sellerId } },
      orderBy: { createdAt: 'desc' },
      take: 200,
      include: {
        listing: { select: { id: true, cropName: true, unit: true, availableQuantity: true, farmId: true } },
        buyer: { select: contactSelect },
      },
    });

    return rows.map((r) => ({ ...r, buyer: hideContact(r.buyer, contactVisible(r.status)) }));
  }

  async accept(sellerId: string, id: string, dto?: AcceptRequestDto) {
    const request = await this.load(sellerId, id, 'SELLER');
    this.assertTransition(request.status, S.ACCEPTED, 'SELLER');

    const listing = request.listing;
    const recordIncome = !!dto?.recordIncome && !!listing.farmId;

    // One transaction: claim the request, reserve the stock, update the listing,
    // and (optionally) record the income. If any step throws, everything is rolled back.
    await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.purchaseRequest.updateMany({
        where: { id, status: S.PENDING },
        data: { status: S.ACCEPTED, respondedAt: new Date() },
      });
      if (claimed.count === 0) throw new BadRequestException('This request was just updated. Refresh and try again.');

      const reserved = await tx.listing.updateMany({
        where: { id: listing.id, status: LS.ACTIVE, availableQuantity: { gte: request.quantity } },
        data: { availableQuantity: { decrement: request.quantity } },
      });
      if (reserved.count === 0) throw new BadRequestException('Not enough stock left to accept this request');

      await tx.listing.updateMany({
        where: { id: listing.id, availableQuantity: { lte: 0 } },
        data: { status: LS.SOLD_OUT },
      });

      if (recordIncome) {
        await tx.financeTransaction.create({
          data: {
            farmId: listing.farmId!,
            type: TransactionType.INCOME,
            category:
              listing.kind === ListingKind.LIVESTOCK
                ? TransactionCategory.LIVESTOCK_SALES
                : TransactionCategory.CROP_SALES,
            amount: request.totalAmount,
            date: new Date(),
            description: `Marketplace sale: ${Number(request.quantity)} ${listing.unit} of ${listing.cropName}`.slice(0, 255),
          },
        });
      }
    });

    this.notify(
      request.buyer.email,
      request.buyer.firstName,
      requestAcceptedEmail({
        ...this.dealOf(request),
        sellerName: fullName(listing.seller),
        sellerEmail: listing.seller.email,
        sellerPhone: listing.seller.phone,
      }),
    );

    return { id, status: S.ACCEPTED, incomeRecorded: recordIncome };
  }

  decline(sellerId: string, id: string) {
    return this.respond(sellerId, id, S.DECLINED, 'SELLER');
  }

  // ----------------------------- helpers -----------------------------

  private async load(userId: string, id: string, by: Actor) {
    const request = await this.prisma.purchaseRequest.findFirst({
      where: by === 'SELLER' ? { id, listing: { sellerId: userId } } : { id, buyerId: userId },
      include: {
        listing: { include: { seller: { select: contactSelect } } },
        buyer: { select: contactSelect },
      },
    });
    if (!request) throw new NotFoundException('Request not found');
    return request;
  }

  private assertTransition(from: S, to: S, by: Actor) {
    if (!canTransition(from, to, by)) {
      throw new BadRequestException(`This request is already ${from.toLowerCase()}`);
    }
  }

  private async respond(userId: string, id: string, to: S, by: Actor) {
    const request = await this.load(userId, id, by);
    this.assertTransition(request.status, to, by);

    const res = await this.prisma.purchaseRequest.updateMany({
      where: { id, status: S.PENDING },
      data: { status: to, respondedAt: new Date() },
    });
    if (res.count === 0) throw new BadRequestException('This request was just updated. Refresh and try again.');

    const deal = this.dealOf(request);
    if (to === S.DECLINED) {
      this.notify(
        request.buyer.email,
        request.buyer.firstName,
        requestDeclinedEmail({ ...deal, sellerName: fullName(request.listing.seller) }),
      );
    }
    if (to === S.CANCELLED) {
      this.notify(
        request.listing.seller.email,
        request.listing.seller.firstName,
        requestCancelledEmail({ ...deal, buyerName: fullName(request.buyer) }),
      );
    }

    return { id, status: to };
  }
}