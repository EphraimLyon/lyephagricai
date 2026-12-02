import { BadRequestException, Injectable, Logger, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PaymentStatus } from '@lyeph/database';
import { MailService } from '../mail/mail.service';
import { EmailContent } from '../marketplace/marketplace.emails';
import { PrismaService } from '../prisma/prisma.service';
import { paymentReceiptEmail, paymentReceivedEmail } from './payments.emails';
import { canPay, evaluateVerification, makeReference, toKobo, verifyWebhookSignature } from './payments.rules';
import { PaystackClient } from './paystack.client';
import { PayoutsService } from './payouts.service';

const personSelect = { firstName: true, lastName: true, email: true } as const;
const PAYOUT_EVENTS = ['transfer.success', 'transfer.failed', 'transfer.reversed'];
const fullName = (p: { firstName: string; lastName: string }) => `${p.firstName} ${p.lastName}`;

@Injectable()
export class PaymentsService {
  private readonly logger = new Logger(PaymentsService.name);

  constructor(
    private prisma: PrismaService,
    private paystack: PaystackClient,
    private mail: MailService,
    private config: ConfigService,
    private payouts: PayoutsService,
  ) {}

  private get webUrl() {
    return this.config.get<string>('WEB_URL') ?? 'http://localhost:3000';
  }

  // Fire and forget: a failed email is logged but never undoes a payment.
  private notify(to: string | null | undefined, firstName: string, content: EmailContent) {
    if (!to) return;
    this.mail.sendNotification(to, firstName, content, `${this.webUrl}${content.ctaPath}`).catch((err: Error) => {
      this.logger.error(`Failed to send "${content.subject}" to ${to}: ${err.message}`);
    });
  }

  // ---------------------------------------------------------- buyer actions

  async start(buyerId: string, requestId: string) {
    const request = await this.prisma.purchaseRequest.findFirst({
      where: { id: requestId, buyerId },
      include: {
        listing: { select: { cropName: true } },
        buyer: { select: { email: true } },
      },
    });
    if (!request) throw new NotFoundException('Request not found');

    const problem = canPay(request.status, request.paidAt);
    if (problem) throw new BadRequestException(problem);
    if (!request.buyer.email) throw new BadRequestException('Add an email address to your account before paying.');

    // Clicking Pay twice must not create two payments: reuse the open one.
    const open = await this.prisma.payment.findFirst({
      where: { requestId, status: PaymentStatus.PENDING },
      orderBy: { createdAt: 'desc' },
    });
    if (open) {
      let current = open;
      try {
        const settled = await this.settle(open.reference); // maybe it was paid in the meantime
        if (settled) current = settled;
      } catch (err) {
        this.logger.warn(`Could not re-check payment ${open.reference}: ${(err as Error).message}`);
      }

      if (current.status === PaymentStatus.SUCCESS) throw new BadRequestException('This request is already paid.');
      if (current.status === PaymentStatus.PENDING && current.authorizationUrl) {
        return { reference: current.reference, authorizationUrl: current.authorizationUrl };
      }
      // The old attempt failed, so fall through and start a new one.
    }

    const reference = makeReference();
    const init = await this.paystack.initialize({
      email: request.buyer.email,
      amountKobo: toKobo(request.totalAmount),
      reference,
      callbackUrl: `${this.webUrl}/payment/callback`,
      metadata: { requestId, cropName: request.listing.cropName },
    });

    await this.prisma.payment.create({
      data: {
        requestId,
        buyerId,
        reference,
        amount: request.totalAmount,
        authorizationUrl: init.authorizationUrl,
      },
    });

    return { reference, authorizationUrl: init.authorizationUrl };
  }

  async verifyForBuyer(buyerId: string, reference: string) {
    const own = await this.prisma.payment.findFirst({
      where: { reference, buyerId },
      select: { id: true },
    });
    if (!own) throw new NotFoundException('Payment not found');

    const payment = await this.settle(reference);
    return { status: payment!.status, requestId: payment!.requestId };
  }

  // -------------------------------------------------------------- webhook

  async handleWebhook(rawBody: Buffer | undefined, signature: string | undefined) {
    const secret = this.config.get<string>('PAYSTACK_SECRET_KEY') ?? '';
    if (!verifyWebhookSignature(rawBody, signature, secret)) {
      throw new UnauthorizedException('Invalid signature');
    }

    let event: { event?: string; data?: { reference?: unknown } } | null;
    try {
      event = JSON.parse(rawBody!.toString('utf8'));
    } catch {
      throw new BadRequestException('Invalid payload');
    }

    const reference = typeof event?.data?.reference === 'string' ? event.data.reference : null;

    // If either of these throws, Paystack gets an error and retries later. That is what we want.
    if (reference && event?.event === 'charge.success') {
      await this.settle(reference);
    } else if (reference && PAYOUT_EVENTS.includes(event?.event ?? '')) {
      await this.payouts.reconcile(reference);
    }

    return { received: true };
  }

  // ----------------------------------------------------------- the core

  // Used by both the browser callback and the webhook. Safe to run any number of times.
  async settle(reference: string) {
    const payment = await this.prisma.payment.findUnique({
      where: { reference },
      include: {
        request: {
          include: {
            listing: { select: { cropName: true, unit: true, seller: { select: personSelect } } },
            buyer: { select: personSelect },
          },
        },
      },
    });
    if (!payment) return null; // not one of ours
    if (payment.status === PaymentStatus.SUCCESS) return payment;

    // Never trust the browser or the webhook body: ask Paystack directly.
    const tx = await this.paystack.verify(reference);
    const expectedKobo = toKobo(payment.amount);
    const verdict = evaluateVerification(tx, { amountKobo: expectedKobo, currency: payment.currency });

    if (verdict === 'PENDING') return payment;

    if (verdict !== 'SUCCESS') {
      if (verdict === 'MISMATCH') {
        this.logger.error(
          `Payment ${reference}: Paystack reports ${tx.amount} ${tx.currency}, expected ${expectedKobo} ${payment.currency}. Needs manual review.`,
        );
      }
      await this.prisma.payment.updateMany({
        where: { id: payment.id, status: PaymentStatus.PENDING },
        data: {
          status: PaymentStatus.FAILED,
          gatewayResponse: verdict === 'MISMATCH' ? 'Amount or currency did not match' : (tx.gatewayResponse ?? 'Payment failed'),
        },
      });
      return this.prisma.payment.findUniqueOrThrow({ where: { id: payment.id } });
    }

    // Success. One transaction, and the update below acts as a lock:
    // if two requests arrive together, only one of them changes a row.
    const outcome = await this.prisma.$transaction(async (db) => {
      const claimed = await db.payment.updateMany({
        where: { id: payment.id, status: { not: PaymentStatus.SUCCESS } },
        data: { status: PaymentStatus.SUCCESS, paidAt: new Date(), gatewayResponse: tx.gatewayResponse ?? 'Successful' },
      });
      if (claimed.count === 0) return 'ALREADY' as const;

      const marked = await db.purchaseRequest.updateMany({
        where: { id: payment.requestId, paidAt: null },
        data: { paidAt: new Date() },
      });
      return marked.count === 0 ? ('DUPLICATE' as const) : ('PAID' as const);
    });

    if (outcome === 'PAID') {
      const { request } = payment;
      const deal = {
        cropName: request.listing.cropName,
        quantity: request.quantity.toString(),
        unit: request.listing.unit,
        total: payment.amount.toString(),
      };
      const seller = request.listing.seller;

      this.notify(
        seller.email,
        seller.firstName,
        paymentReceivedEmail({ ...deal, buyerName: fullName(request.buyer) }),
      );
      this.notify(
        request.buyer.email,
        request.buyer.firstName,
        paymentReceiptEmail({ ...deal, sellerName: fullName(seller), reference }),
      );
    }

    if (outcome === 'DUPLICATE') {
      this.logger.warn(`Payment ${reference} succeeded for a request that was already paid. A refund is probably needed.`);
    }

    return this.prisma.payment.findUniqueOrThrow({ where: { id: payment.id } });
  }
}