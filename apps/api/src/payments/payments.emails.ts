import { EmailContent } from '../marketplace/marketplace.emails';

interface PaidDeal {
  cropName: string;
  quantity: string | number;
  unit: string;
  total: string | number;
}

const ngn = (v: string | number) =>
  new Intl.NumberFormat('en-NG', { style: 'currency', currency: 'NGN' }).format(Number(v));

const qty = (v: string | number) => String(Number(v));

// To the farmer
export function paymentReceivedEmail(d: PaidDeal & { buyerName: string }): EmailContent {
  return {
    subject: `Payment received for ${d.cropName}`,
    heading: 'Your buyer has paid',
    lines: [
      `${d.buyerName} paid ${ngn(d.total)} for ${qty(d.quantity)} ${d.unit} of ${d.cropName}.`,
      'Please arrange delivery or collection with the buyer.',
    ],
    ctaLabel: 'View order',
    ctaPath: '/marketplace/requests',
  };
}

// To the buyer
export function paymentReceiptEmail(d: PaidDeal & { sellerName: string; reference: string }): EmailContent {
  return {
    subject: `Payment receipt for ${d.cropName}`,
    heading: 'Thank you, your payment was received',
    lines: [
      `We received ${ngn(d.total)} for ${qty(d.quantity)} ${d.unit} of ${d.cropName} from ${d.sellerName}.`,
      `Payment reference: ${d.reference}`,
      'Contact the farmer to arrange delivery or collection.',
    ],
    ctaLabel: 'View order',
    ctaPath: '/marketplace/requests',
  };
}