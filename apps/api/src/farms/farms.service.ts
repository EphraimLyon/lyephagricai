import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreateFarmDto } from './dto';

@Injectable()
export class FarmsService {
  constructor(private prisma: PrismaService) {}

  create(ownerId: string, dto: CreateFarmDto) {
    return this.prisma.farm.create({ data: { ...dto, ownerId } });
  }

  findMine(ownerId: string) {
    return this.prisma.farm.findMany({
      where: { ownerId },
      orderBy: { createdAt: 'desc' },
    });
  }
}
