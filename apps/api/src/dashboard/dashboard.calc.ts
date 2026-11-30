import { Prisma, TransactionType } from '@lyeph/database';

const ZERO = new Prisma.Decimal(0);

export interface TypeRow {
  type: TransactionType;
  total: Prisma.Decimal | null;
}

export interface MonthRow {
  month: Date;
  type: string;
  total: Prisma.Decimal | string | number | null;
}

// Adds up the amounts of one transaction type (INCOME or EXPENSE).
export function sumByType(rows: TypeRow[], type: TransactionType): Prisma.Decimal {
  return rows
    .filter((r) => r.type === type)
    .reduce((acc, r) => acc.plus(r.total ?? ZERO), ZERO);
}

// ['2026-06', '2026-07', ...] ending with the current month (UTC).
export function lastMonths(n: number, now: Date = new Date()): string[] {
  const keys: string[] = [];
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    keys.push(d.toISOString().slice(0, 7));
  }
  return keys;
}

// Turns database rows into one entry per month, filling empty months with zero.
export function buildTrend(rows: MonthRow[], months: string[]) {
  return months.map((key) => {
    const total = (type: string) =>
      rows
        .filter((r) => r.type === type && r.month.toISOString().slice(0, 7) === key)
        .reduce((acc, r) => acc.plus(new Prisma.Decimal(String(r.total ?? 0))), ZERO);

    return {
      month: key,
      income: total('INCOME').toFixed(2),
      expenses: total('EXPENSE').toFixed(2),
    };
  });
}