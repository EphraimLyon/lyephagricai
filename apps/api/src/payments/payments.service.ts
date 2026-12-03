
import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  DisputeStatus,
  PaymentStatus,
  Prisma,
  RefundStatus,
} from '@lyeph/database';
import { MailService } from '../mail/mail.service';
import { EmailContent } from '../marketplace/marketplace.emails';
import { PrismaService } from '../prisma/prisma.service';
import { paymentReceiptEmail, paymentReceivedEmail } from './payments.emails';
import {
  canPay,
  evaluateVerification,
  makeReference,
  toKobo,
  verifyWebhookSignature,
} from './payments.rules';
import { PaystackClient, PaystackError } from './paystack.client';
import { PayoutsService } from './payouts.service';

const personSelect = {
  firstName: true,
  lastName: true,
  email: true,
} as const;

const PAYOUT_EVENTS = [
  'transfer.success',
  'transfer.failed',
  'transfer.reversed',
];

const REFUND_EVENTS = [
  'refund.pending',
  'refund.processing',
  'refund.needs-attention',
  'refund.failed',
  'refund.processed',
];

const fullName = (p: { firstName: string; lastName: string }) =>
  `${p.firstName} ${p.lastName}`;

type DisputeRefundInput = {
  disputeId: string;
  adminId: string;
  amount?: string | number;
  customerNote?: string;
  merchantNote?: string;
};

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
  private notify(
    to: string | null | undefined,
    firstName: string,
    content: EmailContent,
  ) {
    if (!to) return;

    this.mail
      .sendNotification(
        to,
        firstName,
        content,
        `${this.webUrl}${content.ctaPath}`,
      )
      .catch((err: Error) => {
        this.logger.error(
          `Failed to send "${content.subject}" to ${to}: ${err.message}`,
        );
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

    if (!request.buyer.email) {
      throw new BadRequestException(
        'Add an email address to your account before paying.',
      );
    }

    // Reuse an existing open payment rather than creating duplicates.
    const open = await this.prisma.payment.findFirst({
      where: { requestId, status: PaymentStatus.PENDING },
      orderBy: { createdAt: 'desc' },
    });

    if (open) {
      let current = open;

      try {
        const settled = await this.settle(open.reference);
        if (settled) current = settled;
      } catch (err) {
        this.logger.warn(
          `Could not re-check payment ${open.reference}: ${(err as Error).message}`,
        );
      }

      if (current.status === PaymentStatus.SUCCESS) {
        throw new BadRequestException('This request is already paid.');
      }

      if (
        current.status === PaymentStatus.PENDING &&
        current.authorizationUrl
      ) {
        return {
          reference: current.reference,
          authorizationUrl: current.authorizationUrl,
        };
      }
    }

    const reference = makeReference();

    const init = await this.paystack.initialize({
      email: request.buyer.email,
      amountKobo: toKobo(request.totalAmount),
      reference,
      callbackUrl: `${this.webUrl}/payment/callback`,
      metadata: {
        requestId,
        cropName: request.listing.cropName,
      },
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

    return {
      reference,
      authorizationUrl: init.authorizationUrl,
    };
  }

  async verifyForBuyer(buyerId: string, reference: string) {
    const own = await this.prisma.payment.findFirst({
      where: { reference, buyerId },
      select: { id: true },
    });

    if (!own) throw new NotFoundException('Payment not found');

    const payment = await this.settle(reference);

    return {
      status: payment!.status,
      requestId: payment!.requestId,
    };
  }

  // ---------------------------------------------------------- dispute refunds

  /**
   * Initiates a refund for an administrator-approved dispute.
   *
   * Safeguards:
   * 1. A local refund record is created before contacting Paystack.
   * 2. The same dispute and amount use the same local idempotency key.
   * 3. A PostgreSQL row lock serializes refund creation per dispute.
   * 4. Existing refund records prevent duplicate refund attempts.
   * 5. Uncertain network outcomes require manual reconciliation.
   */
  async initiateDisputeRefund(input: DisputeRefundInput) {
    const {
      disputeId,
      adminId,
      customerNote,
      merchantNote,
    } = input;

    const dispute = await this.prisma.dispute.findUnique({
      where: { id: disputeId },
      select: {
        id: true,
        requestId: true,
      },
    });

    if (!dispute) {
      throw new NotFoundException('Dispute not found');
    }

    const payment = await this.prisma.payment.findFirst({
      where: {
        requestId: dispute.requestId,
        status: PaymentStatus.SUCCESS,
      },
      orderBy: { paidAt: 'desc' },
    });

    if (!payment) {
      throw new BadRequestException(
        'No successful payment was found for this dispute.',
      );
    }

    const amount = new Prisma.Decimal(input.amount ?? payment.amount);

    if (!amount.isFinite() || amount.lte(0)) {
      throw new BadRequestException(
        'Refund amount must be greater than zero.',
      );
    }

    if (amount.decimalPlaces() > 2) {
      throw new BadRequestException(
        'Refund amount cannot have more than two decimal places.',
      );
    }

    if (amount.gt(payment.amount)) {
      throw new BadRequestException(
        'Refund amount cannot exceed the original payment.',
      );
    }

    const amountKobo = toKobo(amount);
    const idempotencyKey = `dispute-refund:${disputeId}:${amountKobo}`;
    const reference = makeReference();

    /*
     * Serialize refund creation for this dispute.
     *
     * The PostgreSQL row lock remains active until this transaction
     * commits. Another admin request for this dispute must wait.
     *
     * The second request will then see the first refund record
     * and will not create another refund.
     */
    let claim: {
      refund: Prisma.RefundGetPayload<object>;
      created: boolean;
    };

    try {
      claim = await this.prisma.$transaction(async (db) => {
        const locked = await db.$queryRaw<Array<{ id: string }>>(
          Prisma.sql`
            SELECT "id"
            FROM "Dispute"
            WHERE "id" = ${disputeId}
            FOR UPDATE
          `,
        );

        if (locked.length === 0) {
          throw new NotFoundException('Dispute not found');
        }

        const existingByKey = await db.refund.findUnique({
          where: { idempotencyKey },
        });

        if (existingByKey) {
          return {
            refund: existingByKey,
            created: false,
          };
        }

        const existingForDispute = await db.refund.findFirst({
          where: { disputeId },
          orderBy: { createdAt: 'desc' },
        });

        if (existingForDispute) {
          throw new ConflictException(
            `A refund record already exists for this dispute. Current status: ${existingForDispute.status}. Review that refund before initiating another.`,
          );
        }

        const refund = await db.refund.create({
          data: {
            disputeId,
            paymentId: payment.id,
            initiatedById: adminId,
            reference,
            idempotencyKey,
            amount,
            currency: payment.currency,
            transactionReference: payment.reference,
            customerNote,
            merchantNote,
            status: RefundStatus.PENDING,
          },
        });

        return {
          refund,
          created: true,
        };
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        const existing = await this.prisma.refund.findUnique({
          where: { idempotencyKey },
        });

        if (existing) return existing;

        throw new ConflictException(
          'A refund is already being initiated for this dispute. Please review the existing refund.',
        );
      }

      throw error;
    }

    // Never send another Paystack request for an existing local refund.
    if (!claim.created) {
      return claim.refund;
    }

    const refund = claim.refund;

    // The database lock has been released. Now contact Paystack.
    try {
      const result = await this.paystack.createRefund({
        transaction: payment.reference,
        amountKobo,
        currency: payment.currency,
        customerNote,
        merchantNote,
        reference,
      });

      const providerStatus = (result.status ?? '').toLowerCase();

      let status: RefundStatus;

      if (
        ['processed', 'success', 'successful'].includes(providerStatus)
      ) {
        status = RefundStatus.PROCESSED;
      } else if (['failed', 'rejected'].includes(providerStatus)) {
        status = RefundStatus.FAILED;
      } else if (
        ['needs_attention', 'needs-attention'].includes(providerStatus)
      ) {
        status = RefundStatus.NEEDS_ATTENTION;
      } else if (providerStatus === 'processing') {
        status = RefundStatus.PROCESSING;
      } else {
        status = RefundStatus.PENDING;
      }

      return await this.prisma.refund.update({
        where: { id: refund.id },
        data: {
          status,
          paystackRefundId: String(result.id),
          providerStatus: result.status,
          providerResponse:
            JSON.parse(JSON.stringify(result)) as Prisma.InputJsonValue,
          processedAt:
            status === RefundStatus.PROCESSED ? new Date() : null,
          lastAttemptAt: new Date(),
          attemptCount: { increment: 1 },
        },
      });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Unknown refund error';

      const uncertain =
        !(error instanceof PaystackError) ||
        error.kind === 'NETWORK';

      const updated = await this.prisma.refund.update({
        where: { id: refund.id },
        data: {
          status: uncertain
            ? RefundStatus.REQUIRES_REVIEW
            : RefundStatus.FAILED,
          failureReason: message,
          lastAttemptAt: new Date(),
          attemptCount: { increment: 1 },
        },
      });

      if (uncertain) {
        this.logger.error(
          `Refund ${refund.reference} has an uncertain Paystack outcome. Manual reconciliation is required. ${message}`,
        );
      } else {
        this.logger.error(
          `Paystack rejected refund ${refund.reference}: ${message}`,
        );
      }

      return updated;
    }
  }

  // ---------------------------------------------------------- refund webhook

  async reconcileRefundWebhook(
    eventName: string,
    data: Record<string, unknown>,
  ) {
    const refundReference =
      typeof data.refund_reference === 'string'
        ? data.refund_reference
        : null;

    const transactionReference =
      typeof data.transaction_reference === 'string'
        ? data.transaction_reference
        : null;

    if (!refundReference) {
      this.logger.warn(
        `Received ${eventName} without a refund reference. No local refund was updated.`,
      );

      return;
    }

    const refund = await this.prisma.refund.findUnique({
      where: { reference: refundReference },
    });

    if (!refund) {
      this.logger.warn(
        `Received Paystack refund event for unknown reference ${refundReference}.`,
      );

      return;
    }

    if (
      transactionReference &&
      transactionReference !== refund.transactionReference
    ) {
      this.logger.error(
        `Refund ${refundReference}: transaction reference mismatch.`,
      );

      return;
    }

    if (data.amount !== undefined && data.amount !== null) {
      const webhookAmount = Number(data.amount);
      const expectedAmount = toKobo(refund.amount);

      if (
        !Number.isSafeInteger(webhookAmount) ||
        webhookAmount !== expectedAmount
      ) {
        this.logger.error(
          `Refund ${refundReference}: amount mismatch. Expected ${expectedAmount}, received ${String(data.amount)}.`,
        );

        return;
      }
    }

    if (
      typeof data.currency === 'string' &&
      data.currency.toUpperCase() !== refund.currency.toUpperCase()
    ) {
      this.logger.error(
        `Refund ${refundReference}: currency mismatch.`,
      );

      return;
    }

    const statusFromEvent: Record<string, RefundStatus> = {
      'refund.pending': RefundStatus.PENDING,
      'refund.processing': RefundStatus.PROCESSING,
      'refund.needs-attention': RefundStatus.NEEDS_ATTENTION,
      'refund.failed': RefundStatus.FAILED,
      'refund.processed': RefundStatus.PROCESSED,
    };

    const nextStatus = statusFromEvent[eventName];

    if (!nextStatus) {
      this.logger.warn(`Unsupported refund event: ${eventName}`);
      return;
    }

    return this.prisma.$transaction(async (db) => {
      const current = await db.refund.findUnique({
        where: { id: refund.id },
      });

      if (!current) return null;

      if (
        current.status === RefundStatus.PROCESSED ||
        current.status === RefundStatus.FAILED
      ) {
        this.logger.warn(
          `Ignoring ${eventName} for terminal refund ${refundReference}. Current status: ${current.status}.`,
        );

        return current;
      }

      const disputeStatus =
        nextStatus === RefundStatus.PROCESSED
          ? DisputeStatus.RESOLVED
          : nextStatus === RefundStatus.FAILED
            ? DisputeStatus.REFUND_FAILED
            : nextStatus === RefundStatus.NEEDS_ATTENTION
              ? DisputeStatus.UNDER_REVIEW
              : DisputeStatus.REFUND_PENDING;

      const updated = await db.refund.updateMany({
        where: {
          id: refund.id,
          status: {
            notIn: [
              RefundStatus.PROCESSED,
              RefundStatus.FAILED,
            ],
          },
        },
        data: {
          status: nextStatus,
          providerStatus:
            typeof data.status === 'string'
              ? data.status
              : eventName.replace('refund.', ''),
          paystackRefundId:
            typeof data.id === 'number' ||
            typeof data.id === 'string'
              ? String(data.id)
              : undefined,
          providerResponse:
            JSON.parse(JSON.stringify(data)) as Prisma.InputJsonValue,
          processedAt:
            nextStatus === RefundStatus.PROCESSED
              ? new Date()
              : null,
        },
      });

      if (updated.count === 0) {
        return db.refund.findUnique({
          where: { id: refund.id },
        });
      }

      await db.dispute.update({
        where: { id: refund.disputeId },
        data: {
          status: disputeStatus,
          resolvedAt:
            nextStatus === RefundStatus.PROCESSED
              ? new Date()
              : null,
        },
      });

      this.logger.log(
        `Refund ${refundReference} updated to ${nextStatus}. Dispute ${refund.disputeId} updated to ${disputeStatus}.`,
      );

      return db.refund.findUnique({
        where: { id: refund.id },
      });
    });
  }

  // -------------------------------------------------------------- webhook

  async handleWebhook(
    rawBody: Buffer | undefined,
    signature: string | undefined,
  ) {
    const secret =
      this.config.get<string>('PAYSTACK_SECRET_KEY') ?? '';

    if (!verifyWebhookSignature(rawBody, signature, secret)) {
      throw new UnauthorizedException('Invalid signature');
    }

    let event: {
      event?: string;
      data?: Record<string, unknown>;
    } | null;

    try {
      event = JSON.parse(rawBody!.toString('utf8'));
    } catch {
      throw new BadRequestException('Invalid payload');
    }

    const eventName = event?.event ?? '';
    const data = event?.data ?? {};

    if (REFUND_EVENTS.includes(eventName)) {
      await this.reconcileRefundWebhook(eventName, data);

      return { received: true };
    }

    const reference =
      typeof data.reference === 'string'
        ? data.reference
        : null;

    if (reference && eventName === 'charge.success') {
      await this.settle(reference);
    } else if (
      reference &&
      PAYOUT_EVENTS.includes(eventName)
    ) {
      await this.payouts.reconcile(reference);
    }

    return { received: true };
  }

  // ----------------------------------------------------------- the core

  async settle(reference: string) {
    const payment = await this.prisma.payment.findUnique({
      where: { reference },
      include: {
        request: {
          include: {
            listing: {
              select: {
                cropName: true,
                unit: true,
                seller: { select: personSelect },
              },
            },
            buyer: { select: personSelect },
          },
        },
      },
    });

    if (!payment) return null;

    if (payment.status === PaymentStatus.SUCCESS) {
      return payment;
    }

    const tx = await this.paystack.verify(reference);

    const expectedKobo = toKobo(payment.amount);

    const verdict = evaluateVerification(tx, {
      amountKobo: expectedKobo,
      currency: payment.currency,
    });

    if (verdict === 'PENDING') return payment;

    if (verdict !== 'SUCCESS') {
      if (verdict === 'MISMATCH') {
        this.logger.error(
          `Payment ${reference}: Paystack reports ${tx.amount} ${tx.currency}, expected ${expectedKobo} ${payment.currency}. Needs manual review.`,
        );
      }

      await this.prisma.payment.updateMany({
        where: {
          id: payment.id,
          status: PaymentStatus.PENDING,
        },
        data: {
          status: PaymentStatus.FAILED,
          gatewayResponse:
            verdict === 'MISMATCH'
              ? 'Amount or currency did not match'
              : (tx.gatewayResponse ?? 'Payment failed'),
        },
      });

      return this.prisma.payment.findUniqueOrThrow({
        where: { id: payment.id },
      });
    }

    const outcome = await this.prisma.$transaction(async (db) => {
      const claimed = await db.payment.updateMany({
        where: {
          id: payment.id,
          status: { not: PaymentStatus.SUCCESS },
        },
        data: {
          status: PaymentStatus.SUCCESS,
          paidAt: new Date(),
          gatewayResponse: tx.gatewayResponse ?? 'Successful',
        },
      });

      if (claimed.count === 0) return 'ALREADY' as const;

      const marked = await db.purchaseRequest.updateMany({
        where: {
          id: payment.requestId,
          paidAt: null,
        },
        data: { paidAt: new Date() },
      });

      return marked.count === 0
        ? ('DUPLICATE' as const)
        : ('PAID' as const);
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
        paymentReceivedEmail({
          ...deal,
          buyerName: fullName(request.buyer),
        }),
      );

      this.notify(
        request.buyer.email,
        request.buyer.firstName,
        paymentReceiptEmail({
          ...deal,
          sellerName: fullName(seller),
          reference,
        }),
      );
    }

    if (outcome === 'DUPLICATE') {
      this.logger.warn(
        `Payment ${reference} succeeded for a request that was already paid. A refund is probably needed.`,
      );
    }

    return this.prisma.payment.findUniqueOrThrow({
      where: { id: payment.id },
    });
  }
}
