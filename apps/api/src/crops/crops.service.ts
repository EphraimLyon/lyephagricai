import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreateCropCycleDto, CreateCropRecordDto, UpdateCropCycleDto } from './dto';

@Injectable()
export class CropsService {
  constructor(private prisma: PrismaService) {}

  private async assertPlot(ownerId: string, plotId: string) {
    const plot = await this.prisma.farmPlot.findFirst({
      where: { id: plotId, farm: { ownerId } },
    });
    if (!plot) throw new NotFoundException('Plot not found');
    return plot;
  }

  private async assertCycle(ownerId: string, id: string) {
    const cycle = await this.prisma.cropCycle.findFirst({
      where: { id, plot: { farm: { ownerId } } },
    });
    if (!cycle) throw new NotFoundException('Crop cycle not found');
    return cycle;
  }

  async list(ownerId: string, plotId: string) {
    await this.assertPlot(ownerId, plotId);
    return this.prisma.cropCycle.findMany({
      where: { plotId },
      orderBy: { plantingDate: 'desc' },
    });
  }

    async listByFarm(ownerId: string, farmId: string) {
    return this.prisma.cropCycle.findMany({
      where: { plot: { farmId, farm: { ownerId } } },
      orderBy: { plantingDate: 'desc' },
      select: {
        id: true,
        cropName: true,
        status: true,
        plot: { select: { name: true } },
      },
    });
  }

  async create(ownerId: string, plotId: string, dto: CreateCropCycleDto) {
    await this.assertPlot(ownerId, plotId);
    return this.prisma.cropCycle.create({
      data: {
        plotId,
        cropName: dto.cropName,
        variety: dto.variety,
        plantingDate: new Date(dto.plantingDate),
        expectedHarvestDate: dto.expectedHarvestDate ? new Date(dto.expectedHarvestDate) : undefined,
      },
    });
  }

  async findOne(ownerId: string, id: string) {
    const cycle = await this.prisma.cropCycle.findFirst({
      where: { id, plot: { farm: { ownerId } } },
      include: {
        plot: { include: { farm: { select: { id: true, name: true } } } },
        records: { orderBy: { date: 'desc' } },
      },
    });
    if (!cycle) throw new NotFoundException('Crop cycle not found');
    return cycle;
  }

  async update(ownerId: string, id: string, dto: UpdateCropCycleDto) {
    await this.assertCycle(ownerId, id);
    const { plantingDate, expectedHarvestDate, actualHarvestDate, ...rest } = dto;
    return this.prisma.cropCycle.update({
      where: { id },
      data: {
        ...rest,
        ...(plantingDate ? { plantingDate: new Date(plantingDate) } : {}),
        ...(expectedHarvestDate ? { expectedHarvestDate: new Date(expectedHarvestDate) } : {}),
        ...(actualHarvestDate ? { actualHarvestDate: new Date(actualHarvestDate) } : {}),
      },
    });
  }

  async remove(ownerId: string, id: string) {
    await this.assertCycle(ownerId, id);
    await this.prisma.cropCycle.delete({ where: { id } });
    return { deleted: true };
  }

  async addRecord(ownerId: string, cycleId: string, dto: CreateCropRecordDto) {
    await this.assertCycle(ownerId, cycleId);
    return this.prisma.cropRecord.create({
      data: {
        cycleId,
        type: dto.type,
        date: new Date(dto.date),
        notes: dto.notes,
        quantity: dto.quantity,
        unit: dto.unit,
      },
    });
  }

  async removeRecord(ownerId: string, cycleId: string, recordId: string) {
    await this.assertCycle(ownerId, cycleId);
    await this.prisma.cropRecord.deleteMany({ where: { id: recordId, cycleId } });
    return { deleted: true };
  }
}