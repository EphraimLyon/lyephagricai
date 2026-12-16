import { describe, expect, it } from 'vitest';
import {
  requestAcceptedEmail,
  requestCancelledEmail,
  requestDeclinedEmail,
  requestReceivedEmail,
} from './marketplace.emails';

const deal = { cropName: 'Maize', quantity: '30.00', unit: 'bag', total: '750000.00' };

describe('requestReceivedEmail', () => {
  it('tells the farmer who wants what', () => {
    const e = requestReceivedEmail({ ...deal, buyerName: 'Ada Obi' });
    expect(e.subject).toBe('New purchase request for Maize');
    expect(e.lines[0]).toContain('Ada Obi wants 30 bag of Maize');
    expect(e.lines[0]).toContain('750,000');
    expect(e.ctaPath).toBe('/marketplace/requests');
  });

  it('includes the buyer message only when there is one', () => {
    const without = requestReceivedEmail({ ...deal, buyerName: 'Ada' }).lines.join(' ');
    const withMsg = requestReceivedEmail({ ...deal, buyerName: 'Ada', message: 'Friday pickup' }).lines.join(' ');
    expect(without).not.toContain('Message from the buyer');
    expect(withMsg).toContain('Friday pickup');
  });
});

describe('requestAcceptedEmail', () => {
  it('shares the seller contact details', () => {
    const e = requestAcceptedEmail({
      ...deal,
      sellerName: 'Chidi Eze',
      sellerEmail: 'chidi@example.com',
      sellerPhone: '+2348000000000',
    });
    const text = e.lines.join(' ');
    expect(e.subject).toContain('accepted');
    expect(text).toContain('chidi@example.com');
    expect(text).toContain('+2348000000000');
  });

  it('leaves out the contact line when there are no details', () => {
    const e = requestAcceptedEmail({ ...deal, sellerName: 'Chidi Eze' });
    expect(e.lines.join(' ')).not.toContain('Contact');
  });
});

describe('requestDeclinedEmail', () => {
  it('points the buyer back to the marketplace', () => {
    const e = requestDeclinedEmail({ ...deal, sellerName: 'Chidi Eze' });
    expect(e.lines[0]).toContain('could not accept');
    expect(e.ctaPath).toBe('/marketplace');
  });
});

describe('requestCancelledEmail', () => {
  it('tells the farmer who cancelled', () => {
    const e = requestCancelledEmail({ ...deal, buyerName: 'Ada Obi' });
    expect(e.lines[0]).toContain('Ada Obi cancelled');
  });
});