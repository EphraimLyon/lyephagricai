import { LivestockRecordType as R } from '@lyeph/database';
import { COUNT_RECORD_TYPES } from '@lyeph/shared';

// Record types that remove animals from the batch.
export const REMOVAL_TYPES: R[] = [...COUNT_RECORD_TYPES];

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
  return null;
}