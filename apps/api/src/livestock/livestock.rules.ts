import { LivestockRecordType as R } from '@lyeph/database';
import { COUNT_RECORD_TYPES } from '@lyeph/shared';

// Record types that remove animals from the batch.
export const REMOVAL_TYPES: R[] = [...COUNT_RECORD_TYPES];

// Record types that carry a number: animals removed, or eggs collected.
export const usesCount = (type: R): boolean => REMOVAL_TYPES.includes(type) || type === R.EGG_COLLECTION;

export interface RemovalTotal {
  type: R;
  total: number | null;
}

// Pure function: no database, no framework. Easy to unit test.
export function buildStats(initialCount: number, totals: RemovalTotal[]) {
  const sum = (t: R) => totals.find((r) => r.type === t)?.total ?? 0;
  const mortality = sum(R.MORTALITY);
  const sold = sum(R.SALE);
  const current = Math.max(0, initialCount - mortality - sold);
  const mortalityRate = initialCount > 0 ? Math.round((mortality / initialCount) * 1000) / 10 : 0;
  return { initialCount, current, mortality, sold, mortalityRate };
}

// Returns an error message, or null when the input is valid.
export function validateRecord(type: R, count?: number): string | null {
  if (REMOVAL_TYPES.includes(type) && !count) {
    return `A number of animals is required for ${type.toLowerCase()} records`;
  }
  if (type === R.EGG_COLLECTION && !count) {
    return 'A number of eggs is required for egg collection records';
  }
  return null;
}

const DAY_MS = 86_400_000;
const round1 = (n: number) => Math.round(n * 10) / 10;

// Egg production over the last few days.
//   layingRate = eggs / (birds x days recorded) x 100, counting only the days the farmer recorded,
//   so a day that was simply not written down does not pull the rate down.
export function buildEggStats(
  records: { date: Date; count: number | null }[],
  currentBirds: number,
  now: Date = new Date(),
  windowDays = 7,
) {
  const from = now.getTime() - windowDays * DAY_MS;
  const recent = records.filter((r) => {
    const t = r.date.getTime();
    return !!r.count && t > from && t <= now.getTime();
  });

  const total = recent.reduce((sum, r) => sum + (r.count ?? 0), 0);
  const recordedDays = new Set(recent.map((r) => r.date.toISOString().slice(0, 10))).size;

  return {
    total,
    recordedDays,
    perDay: recordedDays > 0 ? round1(total / recordedDays) : 0,
    layingRate: currentBirds > 0 && recordedDays > 0 ? round1((total / (currentBirds * recordedDays)) * 100) : null,
  };
}