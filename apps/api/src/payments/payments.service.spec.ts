
import { createHmac } from 'crypto';
import {
  BadRequestException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  DisputeStatus,
  PaymentStatus,
  RefundStatus,
} from '@lyeph/database';
import { MailService } from '../mail/mail.service';
import { PrismaService } from '../prisma/prisma.service';
import { PaystackClient } from './paystack.client';
import { PayoutsService } from './payouts.service';
import { PaymentsService } from './payments.service';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const SECRET = 'test-paystack-secret';

const disputeRecord = {
  id: 'dispute-001',
  requestId: 'request-001',
};

const paymentRecord = {
  id: 'payment-001',
  requestId: 'request-001',
  reference: 'PAYSTACK-TX-001',
  amount: '100.00',
  currency: 'NGN',
  status: PaymentStatus.SUCCESS,
  paidAt: new Date(),
};

const refundRecord = {
  id: 'refund-001',
  disputeId: 'dispute-001',
  paymentId: 'payment-001',
  initiatedById: 'admin-001',
  reference: 'REFUND-REFERENCE-001',
  idempotencyKey: 'dispute-refund:dispute-001:10000',
  amount: '100.00',
  currency: 'NGN',
  transactionReference: 'PAYSTACK-TX-001',
  status: RefundStatus.PENDING,
  paystackRefundId: null,
  providerStatus: null,
  providerResponse: null,
  failureReason: null,
  processedAt: null,
};

describe('PaymentsService', () => {
  let service: PaymentsService;

  let prisma: {
    dispute: {
      findUnique: ReturnType<typeof vi.fn>;
      update: ReturnType<typeof vi.fn>;
    };
    payment: {
      findFirst: ReturnType<typeof vi.fn>;
    };
    refund: {
      findUnique: ReturnType<typeof vi.fn>;
      findFirst: ReturnType<typeof vi.fn>;
      create: ReturnType<typeof vi.fn>;
      update: ReturnType<typeof vi.fn>;
    };
    $transaction: ReturnType<typeof vi.fn>;
  };

  let transactionDb: {
    $queryRaw: ReturnType<typeof vi.fn>;
    refund: {
      findUnique: ReturnType<typeof vi.fn>;
      findFirst: ReturnType<typeof vi.fn>;
      create: ReturnType<typeof vi.fn>;
      updateMany: ReturnType<typeof vi.fn>;
    };
    dispute: {
      update: ReturnType<typeof vi.fn>;
    };
  };

  let paystack: {
    initialize: ReturnType<typeof vi.fn>;
    verify: ReturnType<typeof vi.fn>;
    createRefund: ReturnType<typeof vi.fn>;
  };

  let mail: {
    sendNotification: ReturnType<typeof vi.fn>;
  };

  let config: {
    get: ReturnType<typeof vi.fn>;
  };

  let payouts: {
    reconcile: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    vi.clearAllMocks();

    prisma = {
      dispute: {
        findUnique: vi.fn().mockResolvedValue(disputeRecord),
        update: vi.fn(),
      },
      payment: {
        findFirst: vi.fn().mockResolvedValue(paymentRecord),
      },
      refund: {
        findUnique: vi.fn().mockResolvedValue(null),
        findFirst: vi.fn().mockResolvedValue(null),
        create: vi.fn().mockResolvedValue(refundRecord),
        update: vi.fn(),
      },
      $transaction: vi.fn(),
    };

    /*
     * The transaction client must expose every Prisma method
     * used inside PaymentsService transactions.
     *
     * Share the delegate mocks with the main Prisma mock so
     * existing test arrangements continue to work.
     */
transactionDb = {
  $queryRaw: vi.fn().mockResolvedValue([{ id: disputeRecord.id }]),
  refund: {
    findUnique: vi.fn().mockResolvedValue(null),
    findFirst: prisma.refund.findFirst,
    create: prisma.refund.create,
    updateMany: vi.fn(),
  },
  dispute: {
    update: prisma.dispute.update,
  },
};

    prisma.$transaction.mockImplementation(
      async (callback: (db: typeof transactionDb) => Promise<unknown>) => {
        return callback(transactionDb);
      },
    );

    paystack = {
      initialize: vi.fn(),
      verify: vi.fn(),
      createRefund: vi.fn(),
    };

    mail = {
      sendNotification: vi.fn().mockResolvedValue(undefined),
    };

    config = {
      get: vi.fn((key: string) => {
        if (key === 'PAYSTACK_SECRET_KEY') return SECRET;
        if (key === 'WEB_URL') return 'http://localhost:3000';
        return undefined;
      }),
    };

    payouts = {
      reconcile: vi.fn(),
    };

    service = new PaymentsService(
      prisma as unknown as PrismaService,
      paystack as unknown as PaystackClient,
      mail as unknown as MailService,
      config as unknown as ConfigService,
      payouts as unknown as PayoutsService,
    );
  });

  // ----------------------------------------------------------
  // Refund initiation
  // ----------------------------------------------------------

  describe('initiateDisputeRefund', () => {
    const input = {
      disputeId: 'dispute-001',
      adminId: 'admin-001',
      amount: '100.00',
      customerNote: 'Approved customer refund',
      merchantNote: 'Refund approved by administrator',
    };

    it('should reject a refund when the dispute does not exist', async () => {
      prisma.dispute.findUnique.mockResolvedValue(null);

      await expect(
        service.initiateDisputeRefund(input),
      ).rejects.toThrow('Dispute not found');

      expect(paystack.createRefund).not.toHaveBeenCalled();
    });

    it('should reject a refund when no successful payment exists', async () => {
      prisma.payment.findFirst.mockResolvedValue(null);

      await expect(
        service.initiateDisputeRefund(input),
      ).rejects.toThrow(
        'No successful payment was found for this dispute.',
      );

      expect(paystack.createRefund).not.toHaveBeenCalled();
    });

    it('should reject a zero refund amount', async () => {
      await expect(
        service.initiateDisputeRefund({
          ...input,
          amount: '0',
        }),
      ).rejects.toThrow(BadRequestException);

      expect(prisma.refund.create).not.toHaveBeenCalled();
      expect(paystack.createRefund).not.toHaveBeenCalled();
    });

    it('should reject a negative refund amount', async () => {
      await expect(
        service.initiateDisputeRefund({
          ...input,
          amount: '-50',
        }),
      ).rejects.toThrow(BadRequestException);

      expect(prisma.refund.create).not.toHaveBeenCalled();
    });

    it('should reject a refund exceeding the original payment', async () => {
      await expect(
        service.initiateDisputeRefund({
          ...input,
          amount: '150.00',
        }),
      ).rejects.toThrow(
        'Refund amount cannot exceed the original payment.',
      );

      expect(paystack.createRefund).not.toHaveBeenCalled();
    });

    it('should reject amounts with more than two decimal places', async () => {
      await expect(
        service.initiateDisputeRefund({
          ...input,
          amount: '50.123',
        }),
      ).rejects.toThrow(
        'Refund amount cannot have more than two decimal places.',
      );

      expect(paystack.createRefund).not.toHaveBeenCalled();
    });

    it('should acquire the dispute row lock before checking existing refunds', async () => {
      await service.initiateDisputeRefund(input);

      expect(transactionDb.$queryRaw).toHaveBeenCalledTimes(1);

      expect(
        transactionDb.$queryRaw.mock.invocationCallOrder[0],
      ).toBeLessThan(
        transactionDb.refund.findUnique.mock.invocationCallOrder[0],
      );

      expect(
        transactionDb.refund.findUnique.mock.invocationCallOrder[0],
      ).toBeLessThan(
        transactionDb.refund.findFirst.mock.invocationCallOrder[0],
      );

      expect(
        transactionDb.refund.findFirst.mock.invocationCallOrder[0],
      ).toBeLessThan(
        transactionDb.refund.create.mock.invocationCallOrder[0],
      );
    });

  it('should return an existing refund with the same idempotency key', async () => {
  transactionDb.refund.findUnique.mockResolvedValue(refundRecord);

  const result = await service.initiateDisputeRefund(input);

  expect(result).toEqual(refundRecord);
  expect(prisma.refund.create).not.toHaveBeenCalled();
  expect(paystack.createRefund).not.toHaveBeenCalled();
});

    it('should reject another refund when one already exists for the dispute', async () => {
      prisma.refund.findUnique.mockResolvedValue(null);
      prisma.refund.findFirst.mockResolvedValue(refundRecord);

      await expect(
        service.initiateDisputeRefund({
          ...input,
          amount: '50.00',
        }),
      ).rejects.toThrow(
        'A refund record already exists for this dispute.',
      );

      expect(prisma.refund.create).not.toHaveBeenCalled();
      expect(paystack.createRefund).not.toHaveBeenCalled();
    });

    it('should create a local refund record before contacting Paystack', async () => {
      const createdRefund = {
        ...refundRecord,
        status: RefundStatus.PENDING,
      };

      prisma.refund.create.mockResolvedValue(createdRefund);

      paystack.createRefund.mockResolvedValue({
        id: 12345,
        amount: 10000,
        currency: 'NGN',
        status: 'pending',
        reference: 'REFUND-REFERENCE-001',
      });

      prisma.refund.update.mockResolvedValue({
        ...createdRefund,
        paystackRefundId: '12345',
        providerStatus: 'pending',
      });

      await service.initiateDisputeRefund(input);

      expect(prisma.refund.create).toHaveBeenCalledTimes(1);
      expect(paystack.createRefund).toHaveBeenCalledTimes(1);

      expect(
        prisma.refund.create.mock.invocationCallOrder[0],
      ).toBeLessThan(
        paystack.createRefund.mock.invocationCallOrder[0],
      );
    });

    it('should send the correct transaction and amount to Paystack', async () => {
      paystack.createRefund.mockResolvedValue({
        id: 12345,
        amount: 10000,
        currency: 'NGN',
        status: 'pending',
      });

      prisma.refund.update.mockResolvedValue(refundRecord);

      await service.initiateDisputeRefund(input);

      expect(paystack.createRefund).toHaveBeenCalledWith(
        expect.objectContaining({
          transaction: 'PAYSTACK-TX-001',
          amountKobo: 10000,
          currency: 'NGN',
          customerNote: input.customerNote,
          merchantNote: input.merchantNote,
        }),
      );
    });

    it('should save a successful Paystack refund response', async () => {
      paystack.createRefund.mockResolvedValue({
        id: 12345,
        amount: 10000,
        currency: 'NGN',
        status: 'processed',
      });

      prisma.refund.update.mockImplementation(
        async ({ data }: { data: Record<string, unknown> }) => ({
          ...refundRecord,
          ...data,
        }),
      );

      const result = await service.initiateDisputeRefund(input);

      expect(result.status).toBe(RefundStatus.PROCESSED);
      expect(result.paystackRefundId).toBe('12345');
      expect(result.providerStatus).toBe('processed');
      expect(result.processedAt).toBeInstanceOf(Date);
    });

    it('should save a pending Paystack refund response', async () => {
      paystack.createRefund.mockResolvedValue({
        id: 12345,
        amount: 10000,
        currency: 'NGN',
        status: 'pending',
      });

      prisma.refund.update.mockImplementation(
        async ({ data }: { data: Record<string, unknown> }) => ({
          ...refundRecord,
          ...data,
        }),
      );

      const result = await service.initiateDisputeRefund(input);

      expect(result.status).toBe(RefundStatus.PENDING);
      expect(result.processedAt).toBeNull();
    });

    it('should save a failed Paystack refund response', async () => {
      paystack.createRefund.mockResolvedValue({
        id: 12345,
        amount: 10000,
        currency: 'NGN',
        status: 'failed',
      });

      prisma.refund.update.mockImplementation(
        async ({ data }: { data: Record<string, unknown> }) => ({
          ...refundRecord,
          ...data,
        }),
      );

      const result = await service.initiateDisputeRefund(input);

      expect(result.status).toBe(RefundStatus.FAILED);
    });

    it('should mark an uncertain network outcome as REQUIRES_REVIEW', async () => {
      paystack.createRefund.mockRejectedValue(
        new Error('Connection timed out'),
      );

      prisma.refund.update.mockResolvedValue({
        ...refundRecord,
        status: RefundStatus.REQUIRES_REVIEW,
        failureReason: 'Connection timed out',
      });

      const result = await service.initiateDisputeRefund(input);

      expect(result.status).toBe(RefundStatus.REQUIRES_REVIEW);
      expect(result.failureReason).toBe('Connection timed out');

      expect(prisma.refund.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: refundRecord.id },
          data: expect.objectContaining({
            status: RefundStatus.REQUIRES_REVIEW,
            failureReason: 'Connection timed out',
            attemptCount: { increment: 1 },
          }),
        }),
      );
    });
  });

  // ----------------------------------------------------------
  // Refund webhook reconciliation
  // ----------------------------------------------------------

  describe('reconcileRefundWebhook', () => {
    it('should ignore an event without a refund reference', async () => {
      await service.reconcileRefundWebhook('refund.pending', {
        transaction_reference: 'PAYSTACK-TX-001',
        amount: '10000',
        currency: 'NGN',
      });

      expect(prisma.refund.findUnique).not.toHaveBeenCalled();
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('should ignore an unknown refund reference', async () => {
      prisma.refund.findUnique.mockResolvedValue(null);

      await service.reconcileRefundWebhook('refund.pending', {
        refund_reference: 'UNKNOWN-REFUND',
      });

      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('should reject a transaction reference mismatch', async () => {
      prisma.refund.findUnique.mockResolvedValue(refundRecord);

      await service.reconcileRefundWebhook('refund.processed', {
        refund_reference: refundRecord.reference,
        transaction_reference: 'WRONG-TRANSACTION',
        amount: '10000',
        currency: 'NGN',
      });

      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('should reject a refund amount mismatch', async () => {
      prisma.refund.findUnique.mockResolvedValue(refundRecord);

      await service.reconcileRefundWebhook('refund.processed', {
        refund_reference: refundRecord.reference,
        transaction_reference: refundRecord.transactionReference,
        amount: '5000',
        currency: 'NGN',
      });

      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('should reject a refund currency mismatch', async () => {
      prisma.refund.findUnique.mockResolvedValue(refundRecord);

      await service.reconcileRefundWebhook('refund.processed', {
        refund_reference: refundRecord.reference,
        transaction_reference: refundRecord.transactionReference,
        amount: '10000',
        currency: 'USD',
      });

      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('should update the refund and dispute when Paystack confirms processing', async () => {
      const updatedRefund = {
        ...refundRecord,
        status: RefundStatus.PROCESSING,
      };

      prisma.refund.findUnique.mockResolvedValue(refundRecord);

      transactionDb.refund.findUnique
        .mockResolvedValueOnce(refundRecord)
        .mockResolvedValueOnce(updatedRefund);

      transactionDb.refund.updateMany.mockResolvedValue({ count: 1 });
      transactionDb.dispute.update.mockResolvedValue({
        ...disputeRecord,
        status: DisputeStatus.REFUND_PENDING,
      });

      const result = await service.reconcileRefundWebhook(
        'refund.processing',
        {
          refund_reference: refundRecord.reference,
          transaction_reference: refundRecord.transactionReference,
          amount: '10000',
          currency: 'NGN',
          status: 'processing',
          id: 12345,
        },
      );

      expect(transactionDb.refund.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            id: refundRecord.id,
          }),
          data: expect.objectContaining({
            status: RefundStatus.PROCESSING,
            providerStatus: 'processing',
          }),
        }),
      );

      expect(transactionDb.dispute.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: refundRecord.disputeId },
          data: expect.objectContaining({
            status: DisputeStatus.REFUND_PENDING,
          }),
        }),
      );

      expect(result?.status).toBe(RefundStatus.PROCESSING);
    });

    it('should mark the dispute resolved when the refund is processed', async () => {
      const processedRefund = {
        ...refundRecord,
        status: RefundStatus.PROCESSED,
      };

      prisma.refund.findUnique.mockResolvedValue(refundRecord);

      transactionDb.refund.findUnique
        .mockResolvedValueOnce(refundRecord)
        .mockResolvedValueOnce(processedRefund);

      transactionDb.refund.updateMany.mockResolvedValue({ count: 1 });
      transactionDb.dispute.update.mockResolvedValue({
        ...disputeRecord,
        status: DisputeStatus.RESOLVED,
      });

      const result = await service.reconcileRefundWebhook(
        'refund.processed',
        {
          refund_reference: refundRecord.reference,
          transaction_reference: refundRecord.transactionReference,
          amount: '10000',
          currency: 'NGN',
          status: 'processed',
          id: 12345,
        },
      );

      expect(transactionDb.dispute.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: refundRecord.disputeId },
          data: expect.objectContaining({
            status: DisputeStatus.RESOLVED,
            resolvedAt: expect.any(Date),
          }),
        }),
      );

      expect(result?.status).toBe(RefundStatus.PROCESSED);
    });

    it('should mark the dispute REFUND_FAILED when the refund fails', async () => {
      const failedRefund = {
        ...refundRecord,
        status: RefundStatus.FAILED,
      };

      prisma.refund.findUnique.mockResolvedValue(refundRecord);

      transactionDb.refund.findUnique
        .mockResolvedValueOnce(refundRecord)
        .mockResolvedValueOnce(failedRefund);

      transactionDb.refund.updateMany.mockResolvedValue({ count: 1 });
      transactionDb.dispute.update.mockResolvedValue({
        ...disputeRecord,
        status: DisputeStatus.REFUND_FAILED,
      });

      await service.reconcileRefundWebhook('refund.failed', {
        refund_reference: refundRecord.reference,
        transaction_reference: refundRecord.transactionReference,
        amount: '10000',
        currency: 'NGN',
        status: 'failed',
      });

      expect(transactionDb.dispute.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            status: DisputeStatus.REFUND_FAILED,
          }),
        }),
      );
    });

    it('should not overwrite an already processed refund', async () => {
      const processedRefund = {
        ...refundRecord,
        status: RefundStatus.PROCESSED,
      };

      prisma.refund.findUnique.mockResolvedValue(processedRefund);
      transactionDb.refund.findUnique.mockResolvedValue(processedRefund);

      await service.reconcileRefundWebhook('refund.pending', {
        refund_reference: refundRecord.reference,
        transaction_reference: refundRecord.transactionReference,
        amount: '10000',
        currency: 'NGN',
      });

      expect(transactionDb.refund.updateMany).not.toHaveBeenCalled();
      expect(transactionDb.dispute.update).not.toHaveBeenCalled();
    });

    it('should not overwrite an already failed refund', async () => {
      const failedRefund = {
        ...refundRecord,
        status: RefundStatus.FAILED,
      };

      prisma.refund.findUnique.mockResolvedValue(failedRefund);
      transactionDb.refund.findUnique.mockResolvedValue(failedRefund);

      await service.reconcileRefundWebhook('refund.processing', {
        refund_reference: refundRecord.reference,
        transaction_reference: refundRecord.transactionReference,
        amount: '10000',
        currency: 'NGN',
      });

      expect(transactionDb.refund.updateMany).not.toHaveBeenCalled();
      expect(transactionDb.dispute.update).not.toHaveBeenCalled();
    });
  });

  // ----------------------------------------------------------
  // Webhook signature and dispatch
  // ----------------------------------------------------------

  describe('handleWebhook', () => {
    const createSignature = (body: Buffer) =>
      createHmac('sha512', SECRET).update(body).digest('hex');

    it('should reject a webhook with an invalid signature', async () => {
      const body = Buffer.from(
        JSON.stringify({
          event: 'refund.processed',
          data: {},
        }),
      );

      await expect(
        service.handleWebhook(body, 'invalid-signature'),
      ).rejects.toThrow(UnauthorizedException);
    });

    it('should reject a missing webhook signature', async () => {
      const body = Buffer.from(
        JSON.stringify({
          event: 'refund.processed',
          data: {},
        }),
      );

      await expect(
        service.handleWebhook(body, undefined),
      ).rejects.toThrow(UnauthorizedException);
    });

    it('should process a valid refund webhook', async () => {
      const body = Buffer.from(
        JSON.stringify({
          event: 'refund.processing',
          data: {
            refund_reference: refundRecord.reference,
          },
        }),
      );

      const reconcileSpy = vi
        .spyOn(service, 'reconcileRefundWebhook')
        .mockResolvedValue(undefined);

      const result = await service.handleWebhook(
        body,
        createSignature(body),
      );

      expect(result).toEqual({ received: true });

      expect(reconcileSpy).toHaveBeenCalledWith(
        'refund.processing',
        {
          refund_reference: refundRecord.reference,
        },
      );
    });

    it('should reject an invalid JSON webhook payload', async () => {
      const body = Buffer.from('{invalid-json');

      await expect(
        service.handleWebhook(body, createSignature(body)),
      ).rejects.toThrow(BadRequestException);
    });

    it('should reconcile payout events', async () => {
      const body = Buffer.from(
        JSON.stringify({
          event: 'transfer.success',
          data: {
            reference: 'PAYOUT-REFERENCE-001',
          },
        }),
      );

      const result = await service.handleWebhook(
        body,
        createSignature(body),
      );

      expect(result).toEqual({ received: true });

      expect(payouts.reconcile).toHaveBeenCalledWith(
        'PAYOUT-REFERENCE-001',
      );
    });
  });
});
