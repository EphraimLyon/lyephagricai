import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@lyeph/database';
import { PrismaService } from '../prisma/prisma.service';
import { CreateTransactionDto, ListTransactionsQuery, SummaryQuery } from './dto';
import { buildSummary } from './finance.calc';
import { isCategoryAllowed, validateLinks } from './finance.constants';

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

  private assertLinkRule(cropCycleId?: string, livestockBatchId?: string) {
    const problem = validateLinks(cropCycleId, livestockBatchId);
    if (problem) throw new BadRequestException(problem);
  }

  async create(ownerId: string, farmId: string, dto: CreateTransactionDto) {
    await this.assertFarm(ownerId, farmId);

    if (!isCategoryAllowed(dto.type, dto.category)) {
      throw new BadRequestException(`Category ${dto.category} is not valid for ${dto.type}`);
    }

    this.assertLinkRule(dto.cropCycleId, dto.livestockBatchId);

    if (dto.cropCycleId) {
      const cycle = await this.prisma.cropCycle.findFirst({
        where: { id: dto.cropCycleId, plot: { farmId } },
        select: { id: true },
      });
      if (!cycle) throw new BadRequestException('Crop cycle does not belong to this farm');
    }

    if (dto.livestockBatchId) {
      const batch = await this.prisma.livestockBatch.findFirst({
        where: { id: dto.livestockBatchId, farmId },
        select: { id: true },
      });
      if (!batch) throw new BadRequestException('Livestock batch does not belong to this farm');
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
        livestockBatchId: dto.livestockBatchId,
      },
    });
  }

  async list(ownerId: string, farmId: string, q: ListTransactionsQuery) {
    await this.assertFarm(ownerId, farmId);
    this.assertLinkRule(q.cropCycleId, q.livestockBatchId);

    const where: Prisma.FinanceTransactionWhereInput = {
      farmId,
      ...(q.type ? { type: q.type } : {}),
      ...(q.cropCycleId ? { cropCycleId: q.cropCycleId } : {}),
      ...(q.livestockBatchId ? { livestockBatchId: q.livestockBatchId } : {}),
    };

    const [items, total] = await this.prisma.$transaction([
      this.prisma.financeTransaction.findMany({
        where,
        orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
        skip: (q.page - 1) * q.limit,
        take: q.limit,
        include: {
          cropCycle: { select: { id: true, cropName: true } },
          livestockBatch: { select: { id: true, name: true, type: true } },
        },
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

  async summary(ownerId: string, farmId: string, q: SummaryQuery) {
    await this.assertFarm(ownerId, farmId);
    this.assertLinkRule(q.cropCycleId, q.livestockBatchId);

    const where: Prisma.FinanceTransactionWhereInput = {
      farmId,
      ...(q.cropCycleId ? { cropCycleId: q.cropCycleId } : {}),
      ...(q.livestockBatchId ? { livestockBatchId: q.livestockBatchId } : {}),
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