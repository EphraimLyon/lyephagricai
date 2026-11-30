// Plain constants shared by the API and the web app.
// This package must NOT import Prisma, because the browser cannot load it.

export type TransactionTypeName = 'EXPENSE' | 'INCOME';

export const EXPENSE_CATEGORIES = [
  'SEEDS',
  'FERTILISER',
  'PESTICIDE',
  'LABOUR',
  'EQUIPMENT',
  'FUEL',
  'IRRIGATION',
  'TRANSPORT',
  'FEED',
  'VETERINARY',
  'OTHER_EXPENSE',
] as const;

export const INCOME_CATEGORIES = ['CROP_SALES', 'LIVESTOCK_SALES', 'OTHER_INCOME'] as const;

export const CATEGORIES_BY_TYPE: Record<TransactionTypeName, readonly string[]> = {
  EXPENSE: EXPENSE_CATEGORIES,
  INCOME: INCOME_CATEGORIES,
};

export const LIVESTOCK_TYPES = [
  'POULTRY',
  'CATTLE',
  'GOAT',
  'SHEEP',
  'PIG',
  'FISH',
  'RABBIT',
  'OTHER',
] as const;

// Record types that remove animals from a batch.
export const COUNT_RECORD_TYPES = ['MORTALITY', 'SALE'] as const;

export const livestockEmoji: Record<string, string> = {
  POULTRY: '🐔',
  CATTLE: '🐄',
  GOAT: '🐐',
  SHEEP: '🐑',
  PIG: '🐖',
  FISH: '🐟',
  RABBIT: '🐇',
  OTHER: '🐾',
};

// 'OTHER_EXPENSE' becomes 'Other expense'
export const titleCase = (s: string) =>
  s.charAt(0) + s.slice(1).toLowerCase().replace(/_/g, ' ');\

export const LISTING_UNITS = ['kg', 'bag', 'tonne', 'crate', 'basket', 'bunch', 'piece', 'litre'] as const;