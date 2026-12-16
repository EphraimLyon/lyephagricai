// Pure functions: they only build the wording of each email. No database, no sending.

export interface EmailContent {
  subject: string;
  heading: string;
  lines: string[];
  ctaLabel: string;
  ctaPath: string;
}

interface Deal {
  cropName: string;
  quantity: string | number;
  unit: string;
  total: string | number;
}

const ngn = (v: string | number) =>
  new Intl.NumberFormat('en-NG', { style: 'currency', currency: 'NGN' }).format(Number(v));

// "30.00" becomes "30"
const qty = (v: string | number) => String(Number(v));

export function requestReceivedEmail(d: Deal & { buyerName: string; message?: string | null }): EmailContent {
  return {
    subject: `New purchase request for ${d.cropName}`,
    heading: 'You have a new purchase request',
    lines: [
      `${d.buyerName} wants ${qty(d.quantity)} ${d.unit} of ${d.cropName} for ${ngn(d.total)}.`,
      ...(d.message ? [`Message from the buyer: "${d.message}"`] : []),
      'Open your orders to accept or decline.',
    ],
    ctaLabel: 'Review request',
    ctaPath: '/marketplace/requests',
  };
}

export function requestAcceptedEmail(
  d: Deal & { sellerName: string; sellerEmail?: string | null; sellerPhone?: string | null },
): EmailContent {
  const contact = [d.sellerEmail, d.sellerPhone].filter(Boolean).join(' · ');
  return {
    subject: `Your request for ${d.cropName} was accepted`,
    heading: 'Good news, your request was accepted',
    lines: [
      `${d.sellerName} accepted your request for ${qty(d.quantity)} ${d.unit} of ${d.cropName} (${ngn(d.total)}).`,
      ...(contact ? [`Contact ${d.sellerName} to arrange payment and delivery: ${contact}`] : []),
    ],
    ctaLabel: 'View order',
    ctaPath: '/marketplace/requests',
  };
}

export function requestDeclinedEmail(d: Deal & { sellerName: string }): EmailContent {
  return {
    subject: `Update on your request for ${d.cropName}`,
    heading: 'Your request was not accepted',
    lines: [
      `${d.sellerName} could not accept your request for ${qty(d.quantity)} ${d.unit} of ${d.cropName}.`,
      'You can browse the marketplace for other listings.',
    ],
    ctaLabel: 'Browse marketplace',
    ctaPath: '/marketplace',
  };
}

export function requestCancelledEmail(d: Deal & { buyerName: string }): EmailContent {
  return {
    subject: `Request for ${d.cropName} was cancelled`,
    heading: 'A purchase request was cancelled',
    lines: [`${d.buyerName} cancelled their request for ${qty(d.quantity)} ${d.unit} of ${d.cropName}.`],
    ctaLabel: 'View orders',
    ctaPath: '/marketplace/requests',
  };
}