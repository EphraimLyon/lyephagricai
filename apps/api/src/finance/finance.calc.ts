import { Prisma, TransactionCategory, TransactionType } from '@lyeph/database';

export interface TypeTotal {
  type: TransactionType;
  total: Prisma.Decimal | null;
}

export interface CategoryTotal extends TypeTotal {
  category: TransactionCategory;
}

const ZERO = new Prisma.Decimal(0);

function breakdown(rows: CategoryTotal[], type: TransactionType) {
  return rows
    .filter((r) => r.type === type)
    .map((r) => ({ category: r.category, amount: r.total ?? ZERO }))
    .sort((a, b) => b.amount.comparedTo(a.amount))
    .map((r) => ({ category: r.category, amount: r.amount.toFixed(2) }));
}

// Pure function: no database, no framework. Easy to unit test.
export function buildSummary(byType: TypeTotal[], byCategory: CategoryTotal[]) {
  const sum = (t: TransactionType) => byType.find((r) => r.type === t)?.total ?? ZERO;

  const income = sum(TransactionType.INCOME);
  const expenses = sum(TransactionType.EXPENSE);
  const profit = income.minus(expenses);
  const margin = income.isZero() ? null : profit.div(income).times(100).toDecimalPlaces(1);

  return {
    income: income.toFixed(2),
    expenses: expenses.toFixed(2),
    profit: profit.toFixed(2),
    marginPercent: margin ? margin.toString() : null,
    expensesByCategory: breakdown(byCategory, TransactionType.EXPENSE),
    incomeByCategory: breakdown(byCategory, TransactionType.INCOME),
  };
}