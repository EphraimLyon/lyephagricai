import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@lyeph/database';
import { PrismaService } from '../prisma/prisma.service';
import { CreateTransactionDto, ListTransactionsQuery } from './dto';
import { buildSummary } from './finance.calc';
import { isCategoryAllowed } from './finance.constants';

@Injectable()
export class FinanceService {
  constructor(private prisma: PrismaService) {}

  private async assertFarm(ownerId: string, farmId: string) {
    const farm = await this.prisma.farm.findFirst({
      where: { id: farmId, ownerId },
      select: { id: true },
    });
    if (!farm) throw new NotFoundException('Farm not found');
  }

  async create(ownerId: string, farmId: string, dto: CreateTransactionDto) {
    await this.assertFarm(ownerId, farmId);

    if (!isCategoryAllowed(dto.type, dto.category)) {
      throw new BadRequestException(`Category ${dto.category} is not valid for ${dto.type}`);
    }

    if (dto.cropCycleId) {
      const cycle = await this.prisma.cropCycle.findFirst({
        where: { id: dto.cropCycleId, plot: { farmId } },
        select: { id: true },
      });
      if (!cycle) throw new BadRequestException('Crop cycle does not belong to this farm');
    }

    return this.prisma.financeTransaction.create({
      data: {
        farmId,
        type: dto.type,
        category: dto.category,
        amount: dto.amount,
        date: new Date(dto.date),
        description: dto.description,
        cropCycleId: dto.cropCycleId,
      },
    });
  }

  async list(ownerId: string, farmId: string, q: ListTransactionsQuery) {
    await this.assertFarm(ownerId, farmId);

    const where: Prisma.FinanceTransactionWhereInput = {
      farmId,
      ...(q.type ? { type: q.type } : {}),
      ...(q.cropCycleId ? { cropCycleId: q.cropCycleId } : {}),
    };

    const [items, total] = await this.prisma.$transaction([
      this.prisma.financeTransaction.findMany({
        where,
        orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
        skip: (q.page - 1) * q.limit,
        take: q.limit,
        include: { cropCycle: { select: { id: true, cropName: true } } },
      }),
      this.prisma.financeTransaction.count({ where }),
    ]);

    return { items, total, page: q.page, limit: q.limit, pages: Math.max(1, Math.ceil(total / q.limit)) };
  }

  async remove(ownerId: string, farmId: string, id: string) {
    await this.assertFarm(ownerId, farmId);
    const res = await this.prisma.financeTransaction.deleteMany({ where: { id, farmId } });
    if (!res.count) throw new NotFoundException('Transaction not found');
    return { deleted: true };
  }

  async summary(ownerId: string, farmId: string, cropCycleId?: string) {
    await this.assertFarm(ownerId, farmId);

    const where: Prisma.FinanceTransactionWhereInput = {
      farmId,
      ...(cropCycleId ? { cropCycleId } : {}),
    };

    // Totals are computed inside PostgreSQL, not in JavaScript.
    const [byType, byCategory] = await Promise.all([
      this.prisma.financeTransaction.groupBy({ by: ['type'], where, _sum: { amount: true } }),
      this.prisma.financeTransaction.groupBy({ by: ['type', 'category'], where, _sum: { amount: true } }),
    ]);

    return buildSummary(
      byType.map((r) => ({ type: r.type, total: r._sum.amount })),
      byCategory.map((r) => ({ type: r.type, category: r.category, total: r._sum.amount })),
    );
  }
}