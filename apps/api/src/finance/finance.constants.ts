import { TransactionCategory, TransactionType } from '@lyeph/database';
import { CATEGORIES_BY_TYPE } from '@lyeph/shared';

// Business rule: which categories are valid for which kind of transaction.
// The lists themselves now live in the shared package.
export const isCategoryAllowed = (type: TransactionType, category: TransactionCategory): boolean =>
  CATEGORIES_BY_TYPE[type].includes(category);

// Business rule: a transaction belongs to a crop cycle OR a livestock batch, not both.
export function validateLinks(cropCycleId?: string, livestockBatchId?: string): string | null {
  return cropCycleId && livestockBatchId
    ? 'A transaction can be linked to a crop cycle or a livestock batch, not both'
    : null;
}