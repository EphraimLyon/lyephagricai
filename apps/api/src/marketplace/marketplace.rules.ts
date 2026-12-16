import { Prisma, PurchaseRequestStatus as S } from '@lyeph/database';

export type Actor = 'BUYER' | 'SELLER';
type Num = string | number | Prisma.Decimal;

// Which status can change to which, and who is allowed to do it.
const TRANSITIONS: Record<S, { to: S; by: Actor }[]> = {
  [S.PENDING]: [
    { to: S.ACCEPTED, by: 'SELLER' },
    { to: S.DECLINED, by: 'SELLER' },
    { to: S.CANCELLED, by: 'BUYER' },
  ],
  [S.ACCEPTED]: [],
  [S.DECLINED]: [],
  [S.CANCELLED]: [],
};

export const canTransition = (from: S, to: S, by: Actor): boolean =>
  TRANSITIONS[from].some((t) => t.to === to && t.by === by);

// Exact money maths: unit price x quantity, rounded to 2 decimal places.
export const calcTotal = (unitPrice: Num, quantity: Num): Prisma.Decimal =>
  new Prisma.Decimal(unitPrice).times(new Prisma.Decimal(quantity)).toDecimalPlaces(2);

// Returns an error message, or null when the quantity is fine.
export function checkQuantity(requested: Num, available: Num): string | null {
  const wanted = new Prisma.Decimal(requested);
  const left = new Prisma.Decimal(available);
  if (wanted.lte(0)) return 'Quantity must be greater than zero';
  if (wanted.gt(left)) return `Only ${left.toString()} available`;
  return null;
}

// Contact details are hidden until the seller accepts the request.
export const contactVisible = (status: S): boolean => status === S.ACCEPTED;