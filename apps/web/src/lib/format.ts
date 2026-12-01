import { LISTING_UNITS } from '@lyeph/shared';

// Lists now come from the shared package, so the API and web app always agree.
export {
  CATEGORIES_BY_TYPE as CATEGORIES,
  LIVESTOCK_TYPES,
  LISTING_UNITS,
  livestockEmoji,
  titleCase as categoryLabel,
} from '@lyeph/shared';

export const money = (v: string | number) =>
  new Intl.NumberFormat('en-NG', {
    style: 'currency',
    currency: 'NGN',
    maximumFractionDigits: 2,
  }).format(Number(v));

// Today's date in the user's own timezone, formatted for <input type="date">
export const todayISO = () =>
  new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);

// A harvest yield unit is free text ("Bags", "tonnes"). A listing unit must be one of LISTING_UNITS.
const UNIT_ALIASES: Record<string, string> = {
  kgs: 'kg',
  kilo: 'kg',
  kilos: 'kg',
  kilogram: 'kg',
  kilograms: 'kg',
  bags: 'bag',
  tonnes: 'tonne',
  ton: 'tonne',
  tons: 'tonne',
  crates: 'crate',
  baskets: 'basket',
  bunches: 'bunch',
  pieces: 'piece',
  pcs: 'piece',
  litres: 'litre',
  liters: 'litre',
  liter: 'litre',
  l: 'litre',
};

export function normalizeUnit(input?: string | null): string {
  const u = (input ?? '').trim().toLowerCase();
  const mapped = UNIT_ALIASES[u] ?? u;
  return (LISTING_UNITS as readonly string[]).includes(mapped) ? mapped : 'kg';
}