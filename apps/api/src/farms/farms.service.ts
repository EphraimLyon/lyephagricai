import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreateFarmDto, CreatePlotDto, UpdateFarmDto, UpdatePlotDto } from './dto';

@Injectable()
export class FarmsService {
  constructor(private prisma: PrismaService) {}

  private async assertFarm(ownerId: string, farmId: string) {
    const farm = await this.prisma.farm.findFirst({ where: { id: farmId, ownerId } });
    if (!farm) throw new NotFoundException('Farm not found');
    return farm;
  }

  private async assertPlot(ownerId: string, farmId: string, plotId: string) {
    const plot = await this.prisma.farmPlot.findFirst({
      where: { id: plotId, farmId, farm: { ownerId } },
    });
    if (!plot) throw new NotFoundException('Plot not found');
    return plot;
  }

  create(ownerId: string, dto: CreateFarmDto) {
    return this.prisma.farm.create({ data: { ...dto, ownerId } });
  }

  findMine(ownerId: string) {
    return this.prisma.farm.findMany({
      where: { ownerId },
      orderBy: { createdAt: 'desc' },
      include: { _count: { select: { plots: true } } },
    });
  }

  async findOne(ownerId: string, id: string) {
    const farm = await this.prisma.farm.findFirst({
      where: { id, ownerId },
      include: { plots: { orderBy: { name: 'asc' } } },
    });
    if (!farm) throw new NotFoundException('Farm not found');
    return farm;
  }

  async update(ownerId: string, id: string, dto: UpdateFarmDto) {
    await this.assertFarm(ownerId, id);
    return this.prisma.farm.update({ where: { id }, data: dto });
  }

  async remove(ownerId: string, id: string) {
    await this.assertFarm(ownerId, id);
    await this.prisma.farm.delete({ where: { id } });
    return { deleted: true };
  }

  async addPlot(ownerId: string, farmId: string, dto: CreatePlotDto) {
    await this.assertFarm(ownerId, farmId);
    return this.prisma.farmPlot.create({ data: { ...dto, farmId } });
  }

  async updatePlot(ownerId: string, farmId: string, plotId: string, dto: UpdatePlotDto) {
    await this.assertPlot(ownerId, farmId, plotId);
    return this.prisma.farmPlot.update({ where: { id: plotId }, data: dto });
  }

  async removePlot(ownerId: string, farmId: string, plotId: string) {
    await this.assertPlot(ownerId, farmId, plotId);
    await this.prisma.farmPlot.delete({ where: { id: plotId } });
    return { deleted: true };
  }
}