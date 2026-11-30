export const money = (v: string | number) =>
  new Intl.NumberFormat('en-NG', {
    style: 'currency',
    currency: 'NGN',
    maximumFractionDigits: 2,
  }).format(Number(v));

export const categoryLabel = (c: string) =>
  c.charAt(0) + c.slice(1).toLowerCase().replace(/_/g, ' ');

// Today's date in the user's own timezone, formatted for <input type="date">
export const todayISO = () =>
  new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);

export const CATEGORIES = {
  EXPENSE: [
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
  ],
  INCOME: ['CROP_SALES', 'LIVESTOCK_SALES', 'OTHER_INCOME'],
} as const;

export const LIVESTOCK_TYPES = ['POULTRY', 'CATTLE', 'GOAT', 'SHEEP', 'PIG', 'FISH', 'RABBIT', 'OTHER'] as const;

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