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