import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { ListingStatus as LS, Prisma, PurchaseRequestStatus as S } from '@lyeph/database';
import { PrismaService } from '../prisma/prisma.service';
import { CreateListingDto, CreateRequestDto, ListListingsQuery, UpdateListingDto } from './dto';
import { Actor, calcTotal, canTransition, checkQuantity, contactVisible } from './marketplace.rules';

const sellerPublic = { select: { firstName: true, lastName: true } } as const;
const contactSelect = { firstName: true, lastName: true, email: true, phone: true } as const;

type Person = { firstName: string; lastName: string; email: string | null; phone: string | null };

// Names are always visible. Email and phone only after the seller accepts.
const hideContact = (p: Person, visible: boolean) =>
  visible ? p : { firstName: p.firstName, lastName: p.lastName };

@Injectable()
export class MarketplaceService {
  constructor(private prisma: PrismaService) {}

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
    const listing = await this.prisma.listing.findUnique({ where: { id: listingId } });
    if (!listing || listing.status !== LS.ACTIVE) throw new NotFoundException('Listing not available');
    if (listing.sellerId === buyerId) throw new BadRequestException('You cannot buy your own listing');

    const problem = checkQuantity(dto.quantity, listing.availableQuantity);
    if (problem) throw new BadRequestException(problem);

    const existing = await this.prisma.purchaseRequest.findFirst({
      where: { listingId, buyerId, status: S.PENDING },
      select: { id: true },
    });
    if (existing) throw new ConflictException('You already have a pending request for this listing');

    return this.prisma.purchaseRequest.create({
      data: {
        listingId,
        buyerId,
        quantity: dto.quantity,
        unitPrice: listing.pricePerUnit, // price is fixed at the moment of the request
        totalAmount: calcTotal(listing.pricePerUnit, dto.quantity),
        message: dto.message,
      },
    });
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

  async cancel(buyerId: string, id: string) {
    return this.respond(buyerId, id, S.CANCELLED, 'BUYER');
  }

  // ------------------------ seller: requests -------------------------

  async incomingRequests(sellerId: string) {
    const rows = await this.prisma.purchaseRequest.findMany({
      where: { listing: { sellerId } },
      orderBy: { createdAt: 'desc' },
      take: 200,
      include: {
        listing: { select: { id: true, cropName: true, unit: true, availableQuantity: true } },
        buyer: { select: contactSelect },
      },
    });

    return rows.map((r) => ({ ...r, buyer: hideContact(r.buyer, contactVisible(r.status)) }));
  }

  async accept(sellerId: string, id: string) {
    const request = await this.load(sellerId, id, 'SELLER');
    this.assertTransition(request.status, S.ACCEPTED, 'SELLER');

    // One transaction: claim the request, reserve the stock, update the listing.
    // If any step throws, everything is rolled back.
    await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.purchaseRequest.updateMany({
        where: { id, status: S.PENDING },
        data: { status: S.ACCEPTED, respondedAt: new Date() },
      });
      if (claimed.count === 0) throw new BadRequestException('This request was just updated. Refresh and try again.');

      const reserved = await tx.listing.updateMany({
        where: { id: request.listingId, status: LS.ACTIVE, availableQuantity: { gte: request.quantity } },
        data: { availableQuantity: { decrement: request.quantity } },
      });
      if (reserved.count === 0) throw new BadRequestException('Not enough stock left to accept this request');

      await tx.listing.updateMany({
        where: { id: request.listingId, availableQuantity: { lte: 0 } },
        data: { status: LS.SOLD_OUT },
      });
    });

    return { id, status: S.ACCEPTED };
  }

  decline(sellerId: string, id: string) {
    return this.respond(sellerId, id, S.DECLINED, 'SELLER');
  }

  // ----------------------------- helpers -----------------------------

  private async load(userId: string, id: string, by: Actor) {
    const request = await this.prisma.purchaseRequest.findFirst({
      where: by === 'SELLER' ? { id, listing: { sellerId: userId } } : { id, buyerId: userId },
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
    return { id, status: to };
  }
}