import { TransactionCategory as C, TransactionType as T } from '@lyeph/database';

// Business rule: which categories are valid for which kind of transaction.
export const CATEGORIES_BY_TYPE: Record<T, C[]> = {
  [T.EXPENSE]: [
    C.SEEDS,
    C.FERTILISER,
    C.PESTICIDE,
    C.LABOUR,
    C.EQUIPMENT,
    C.FUEL,
    C.IRRIGATION,
    C.TRANSPORT,
    C.FEED,
    C.VETERINARY,
    C.OTHER_EXPENSE,
  ],
  [T.INCOME]: [C.CROP_SALES, C.LIVESTOCK_SALES, C.OTHER_INCOME],
};

export const isCategoryAllowed = (type: T, category: C): boolean =>
  CATEGORIES_BY_TYPE[type].includes(category);

// Business rule: a transaction belongs to a crop cycle OR a livestock batch, not both.
export function validateLinks(cropCycleId?: string, livestockBatchId?: string): string | null {
  return cropCycleId && livestockBatchId
    ? 'A transaction can be linked to a crop cycle or a livestock batch, not both'
    : null;
}