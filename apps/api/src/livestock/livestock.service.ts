import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { LivestockRecordType, Prisma } from '@lyeph/database';
import { PrismaService } from '../prisma/prisma.service';
import { CreateBatchDto, CreateLivestockRecordDto, UpdateBatchDto } from './dto';
import { REMOVAL_TYPES, buildEggStats, buildStats, usesCount, validateRecord } from './livestock.rules';

const EGG_WINDOW_DAYS = 7;

@Injectable()
export class LivestockService {
  constructor(private prisma: PrismaService) {}

  private async assertFarm(ownerId: string, farmId: string) {
    const farm = await this.prisma.farm.findFirst({
      where: { id: farmId, ownerId },
      select: { id: true },
    });
    if (!farm) throw new NotFoundException('Farm not found');
  }

  private async assertBatch(ownerId: string, id: string) {
    const batch = await this.prisma.livestockBatch.findFirst({
      where: { id, farm: { ownerId } },
    });
    if (!batch) throw new NotFoundException('Livestock batch not found');
    return batch;
  }

  private async statsFor(db: Prisma.TransactionClient, batchId: string, initialCount: number) {
    const rows = await db.livestockRecord.groupBy({
      by: ['type'],
      where: { batchId, type: { in: REMOVAL_TYPES } },
      _sum: { count: true },
    });
    return buildStats(
      initialCount,
      rows.map((r) => ({ type: r.type, total: r._sum.count })),
    );
  }

  async createBatch(ownerId: string, farmId: string, dto: CreateBatchDto) {
    await this.assertFarm(ownerId, farmId);
    return this.prisma.livestockBatch.create({
      data: {
        farmId,
        name: dto.name,
        type: dto.type,
        breed: dto.breed,
        initialCount: dto.initialCount,
        acquiredDate: new Date(dto.acquiredDate),
        source: dto.source,
      },
    });
  }

  async listBatches(ownerId: string, farmId: string) {
    await this.assertFarm(ownerId, farmId);

    // Two queries for the whole farm, instead of one query per batch.
    const [batches, totals] = await Promise.all([
      this.prisma.livestockBatch.findMany({ where: { farmId }, orderBy: { createdAt: 'desc' } }),
      this.prisma.livestockRecord.groupBy({
        by: ['batchId', 'type'],
        where: { batch: { farmId }, type: { in: REMOVAL_TYPES } },
        _sum: { count: true },
      }),
    ]);

    return batches.map((b) => ({
      ...b,
      stats: buildStats(
        b.initialCount,
        totals.filter((t) => t.batchId === b.id).map((t) => ({ type: t.type, total: t._sum.count })),
      ),
    }));
  }

  async findOne(ownerId: string, id: string) {
    const batch = await this.prisma.livestockBatch.findFirst({
      where: { id, farm: { ownerId } },
      include: {
        farm: { select: { id: true, name: true } },
        records: { orderBy: [{ date: 'desc' }, { createdAt: 'desc' }], take: 200 },
      },
    });
    if (!batch) throw new NotFoundException('Livestock batch not found');

    const stats = await this.statsFor(this.prisma, batch.id, batch.initialCount);

    // Egg figures come from their own query, so they stay correct even when the
    // timeline above only shows the latest 200 records.
    const since = new Date(Date.now() - EGG_WINDOW_DAYS * 86_400_000);
    const eggRows = await this.prisma.livestockRecord.findMany({
      where: { batchId: batch.id, type: LivestockRecordType.EGG_COLLECTION, date: { gte: since } },
      select: { date: true, count: true },
    });

    return { ...batch, stats, eggs: buildEggStats(eggRows, stats.current, new Date(), EGG_WINDOW_DAYS) };
  }

  async update(ownerId: string, id: string, dto: UpdateBatchDto) {
    await this.assertBatch(ownerId, id);
    return this.prisma.livestockBatch.update({ where: { id }, data: dto });
  }

  async remove(ownerId: string, id: string) {
    await this.assertBatch(ownerId, id);
    await this.prisma.livestockBatch.delete({ where: { id } });
    return { deleted: true };
  }

  async addRecord(ownerId: string, batchId: string, dto: CreateLivestockRecordDto) {
    const batch = await this.assertBatch(ownerId, batchId);

    const problem = validateRecord(dto.type, dto.count);
    if (problem) throw new BadRequestException(problem);

    const removes = REMOVAL_TYPES.includes(dto.type);

    // Check and insert in one transaction so the head count cannot go negative.
    return this.prisma.$transaction(async (tx) => {
      if (removes) {
        const stats = await this.statsFor(tx, batchId, batch.initialCount);
        if (dto.count! > stats.current) {
          throw new BadRequestException(`Only ${stats.current} animals remain in this batch`);
        }
      }

      return tx.livestockRecord.create({
        data: {
          batchId,
          type: dto.type,
          date: new Date(dto.date),
          count: usesCount(dto.type) ? dto.count : undefined,
          quantity: dto.quantity,
          unit: dto.unit,
          notes: dto.notes,
        },
      });
    });
  }

  async removeRecord(ownerId: string, batchId: string, recordId: string) {
    await this.assertBatch(ownerId, batchId);
    const res = await this.prisma.livestockRecord.deleteMany({ where: { id: recordId, batchId } });
    if (!res.count) throw new NotFoundException('Record not found');
    return { deleted: true };
  }
}