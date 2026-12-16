import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { buildSummary } from '../finance/finance.calc';
import { REMOVAL_TYPES, buildStats } from '../livestock/livestock.rules';
import { MonthRow, buildTrend, lastMonths, sumByType } from './dashboard.calc';

@Injectable()
export class DashboardService {
  constructor(private prisma: PrismaService) {}

  async overview(ownerId: string) {
    const months = lastMonths(6);
    const since = new Date(`${months[0]}-01T00:00:00.000Z`);

    // Seven independent queries, run at the same time.
    const [farms, cycleGroups, batches, removals, byType, byFarm, monthRows] = await Promise.all([
      this.prisma.farm.findMany({
        where: { ownerId },
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          name: true,
          state: true,
          farmType: true,
          sizeHectares: true,
          _count: { select: { plots: true } },
        },
      }),
      this.prisma.cropCycle.groupBy({
        by: ['status'],
        where: { plot: { farm: { ownerId } } },
        _count: { _all: true },
      }),
      this.prisma.livestockBatch.findMany({
        where: { farm: { ownerId }, status: 'ACTIVE' },
        select: { id: true, initialCount: true },
      }),
      this.prisma.livestockRecord.groupBy({
        by: ['batchId', 'type'],
        where: { batch: { farm: { ownerId }, status: 'ACTIVE' }, type: { in: REMOVAL_TYPES } },
        _sum: { count: true },
      }),
      this.prisma.financeTransaction.groupBy({
        by: ['type'],
        where: { farm: { ownerId } },
        _sum: { amount: true },
      }),
      this.prisma.financeTransaction.groupBy({
        by: ['farmId', 'type'],
        where: { farm: { ownerId } },
        _sum: { amount: true },
      }),
      // Monthly totals: grouping by month needs a small raw query.
      this.prisma.$queryRaw<MonthRow[]>`
        SELECT date_trunc('month', t."date") AS month,
               t."type"::text AS type,
               SUM(t."amount") AS total
        FROM "FinanceTransaction" t
        JOIN "Farm" f ON f."id" = t."farmId"
        WHERE f."ownerId" = ${ownerId} AND t."date" >= ${since}
        GROUP BY 1, 2
        ORDER BY 1
      `,
    ]);

    const cropCount = (status: string) =>
      cycleGroups.find((g) => g.status === status)?._count._all ?? 0;

    const animalsAlive = batches.reduce(
      (sum, b) =>
        sum +
        buildStats(
          b.initialCount,
          removals
            .filter((r) => r.batchId === b.id)
            .map((r) => ({ type: r.type, total: r._sum.count })),
        ).current,
      0,
    );

    // Reuse the same profit calculation as the finance page.
    const money = buildSummary(
      byType.map((r) => ({ type: r.type, total: r._sum.amount })),
      [],
    );

    const farmList = farms.map((f) => {
      const rows = byFarm
        .filter((r) => r.farmId === f.id)
        .map((r) => ({ type: r.type, total: r._sum.amount }));
      const income = sumByType(rows, 'INCOME');
      const expenses = sumByType(rows, 'EXPENSE');
      return {
        id: f.id,
        name: f.name,
        state: f.state,
        farmType: f.farmType,
        sizeHectares: f.sizeHectares,
        plots: f._count.plots,
        income: income.toFixed(2),
        expenses: expenses.toFixed(2),
        profit: income.minus(expenses).toFixed(2),
      };
    });

    return {
      farms: {
        count: farms.length,
        totalHectares: Math.round(farms.reduce((s, f) => s + f.sizeHectares, 0) * 100) / 100,
        plots: farms.reduce((s, f) => s + f._count.plots, 0),
      },
      crops: {
        planned: cropCount('PLANNED'),
        growing: cropCount('GROWING'),
        harvested: cropCount('HARVESTED'),
        failed: cropCount('FAILED'),
      },
      livestock: { activeBatches: batches.length, animalsAlive },
      finance: {
        income: money.income,
        expenses: money.expenses,
        profit: money.profit,
        marginPercent: money.marginPercent,
      },
      trend: buildTrend(monthRows, months),
      farmList,
    };
  }
}