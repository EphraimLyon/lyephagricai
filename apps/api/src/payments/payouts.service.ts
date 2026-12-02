import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as bcrypt from 'bcryptjs';
import { PayoutStatus, Prisma } from '@lyeph/database';
import { MailService } from '../mail/mail.service';
import { EmailContent } from '../marketplace/marketplace.emails';
import { PrismaService } from '../prisma/prisma.service';
import { toKobo } from './payments.rules';
import { bankAccountChangedEmail, deliveryConfirmedEmail, payoutNeedsAccountEmail, payoutSentEmail } from './payouts.emails';
import {
  NO_ACCOUNT_NOTE,
  calcPayout,
  canConfirmDelivery,
  canRetry,
  friendlyTransferError,
  isValidAccountNumber,
  mapTransferStatus,
  maskAccount,
  payoutReference,
} from './payouts.rules';
import { BankInfo, PaystackClient, PaystackError } from './paystack.client';

const BANK_CACHE_MS = 24 * 60 * 60 * 1000;
const STUCK_AFTER_MS = 10 * 60 * 1000; // a transfer Paystack has never heard of, after this long, was never sent
const personSelect = { firstName: true, lastName: true, email: true } as const;
const fullName = (p: { firstName: string; lastName: string }) => `${p.firstName} ${p.lastName}`;

@Injectable()
export class PayoutsService {
  private readonly logger = new Logger(PayoutsService.name);
  private bankCache: { at: number; banks: BankInfo[] } | null = null;

  constructor(
    private prisma: PrismaService,
    private paystack: PaystackClient,
    private mail: MailService,
    private config: ConfigService,
  ) {}

  private get webUrl() {
    return this.config.get<string>('WEB_URL') ?? 'http://localhost:3000';
  }

  private get feePercent(): number {
    const value = Number(this.config.get<string>('PLATFORM_FEE_PERCENT') ?? 0);
    if (!Number.isFinite(value) || value < 0 || value >= 100) {
      this.logger.warn('PLATFORM_FEE_PERCENT is not valid, so no fee is being taken.');
      return 0;
    }
    return value;
  }

  // Fire and forget: a failed email is logged but never blocks a payout.
  private notify(to: string | null | undefined, firstName: string, content: EmailContent) {
    if (!to) return;
    this.mail.sendNotification(to, firstName, content, `${this.webUrl}${content.ctaPath}`).catch((err: Error) => {
      this.logger.error(`Failed to send "${content.subject}" to ${to}: ${err.message}`);
    });
  }

  private mask(account: { bankName: string; accountName: string; accountNumber: string }) {
    return { bankName: account.bankName, accountName: account.accountName, accountNumber: maskAccount(account.accountNumber) };
  }

  private get(id: string) {
    return this.prisma.payout.findUniqueOrThrow({ where: { id } });
  }

  // -------------------------------------------------------- bank account

  async banks(): Promise<BankInfo[]> {
    if (this.bankCache && Date.now() - this.bankCache.at < BANK_CACHE_MS) return this.bankCache.banks;
    const banks = (await this.paystack.listBanks()).sort((a, b) => a.name.localeCompare(b.name));
    this.bankCache = { at: Date.now(), banks };
    return banks;
  }

  private async checkBank(bankCode: string, accountNumber: string): Promise<BankInfo> {
    if (!isValidAccountNumber(accountNumber)) throw new BadRequestException('Enter the 10-digit account number.');
    const bank = (await this.banks()).find((b) => b.code === bankCode);
    if (!bank) throw new BadRequestException('Choose your bank from the list.');
    return bank;
  }

  private async lookupName(accountNumber: string, bankCode: string): Promise<string> {
    try {
      return (await this.paystack.resolveAccount(accountNumber, bankCode)).accountName;
    } catch (err) {
      if (err instanceof PaystackError && err.kind === 'API') {
        throw new BadRequestException('We could not find that account. Check the number and the bank.');
      }
      throw err;
    }
  }

  async resolveName(bankCode: string, accountNumber: string) {
    await this.checkBank(bankCode, accountNumber);
    return { accountName: await this.lookupName(accountNumber, bankCode) };
  }

  async getAccount(userId: string) {
    const account = await this.prisma.payoutAccount.findUnique({ where: { userId } });
    return account ? this.mask(account) : null;
  }

  async saveAccount(userId: string, dto: { bankCode: string; accountNumber: string; password: string }) {
    // Changing where the money goes needs the password again, so a stolen session cannot redirect payouts.
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { passwordHash: true, firstName: true, email: true },
    });
    // BadRequest, not Unauthorized: a 401 would make the web app think the session expired.
    if (!user || !(await bcrypt.compare(dto.password, user.passwordHash))) {
      throw new BadRequestException('Your password is incorrect.');
    }

    const bank = await this.checkBank(dto.bankCode, dto.accountNumber);
    const accountName = await this.lookupName(dto.accountNumber, dto.bankCode); // the name comes from the bank, never from the user
    const { recipientCode } = await this.paystack.createRecipient({
      name: accountName,
      accountNumber: dto.accountNumber,
      bankCode: dto.bankCode,
    });

    const existing = await this.prisma.payoutAccount.findUnique({ where: { userId } });
    const data = {
      bankCode: dto.bankCode,
      bankName: bank.name,
      accountNumber: dto.accountNumber,
      accountName,
      recipientCode,
    };
    const saved = await this.prisma.payoutAccount.upsert({
      where: { userId },
      create: { userId, ...data },
      update: data,
    });

    if (existing && (existing.accountNumber !== dto.accountNumber || existing.bankCode !== dto.bankCode)) {
      this.notify(
        user.email,
        user.firstName,
        bankAccountChangedEmail({ bankName: bank.name, last4: dto.accountNumber.slice(-4) }),
      );
    }

    // Payouts that were waiting for a bank account can go out now.
    try {
      await this.sendPendingFor(userId);
    } catch (err) {
      this.logger.error(`Could not send waiting payouts for ${userId}: ${(err as Error).message}`);
    }

    return this.mask(saved);
  }

  private async sendPendingFor(sellerId: string) {
    const waiting = await this.prisma.payout.findMany({
      where: { sellerId, status: PayoutStatus.PENDING },
      orderBy: { createdAt: 'asc' },
      select: { id: true },
    });
    for (const payout of waiting) await this.send(payout.id);
  }

  // ------------------------------------------------------ delivery -> payout

  async confirmDelivery(buyerId: string, requestId: string) {
    const request = await this.prisma.purchaseRequest.findFirst({
      where: { id: requestId, buyerId },
      include: {
        listing: { select: { cropName: true, unit: true, sellerId: true, seller: { select: personSelect } } },
        buyer: { select: { firstName: true, lastName: true } },
      },
    });
    if (!request) throw new NotFoundException('Request not found');

    const problem = canConfirmDelivery(request.paidAt, request.deliveredAt);
    if (problem) throw new BadRequestException(problem);

    const { gross, fee, net } = calcPayout(request.totalAmount, this.feePercent);

    // The update below acts as a lock: if two confirmations arrive together, only one passes.
    const payout = await this.prisma.$transaction(async (db) => {
      const claimed = await db.purchaseRequest.updateMany({
        where: { id: requestId, paidAt: { not: null }, deliveredAt: null },
        data: { deliveredAt: new Date() },
      });
      if (claimed.count === 0) throw new BadRequestException('You have already confirmed this delivery.');

      return db.payout.create({
        data: {
          requestId,
          sellerId: request.listing.sellerId,
          grossAmount: gross,
          feeAmount: fee,
          amount: net,
          reference: payoutReference(),
        },
      });
    });

    const seller = request.listing.seller;
    const hasAccount = !!(await this.prisma.payoutAccount.findUnique({
      where: { userId: request.listing.sellerId },
      select: { id: true },
    }));
    this.notify(
      seller.email,
      seller.firstName,
      hasAccount
        ? deliveryConfirmedEmail({ buyerName: fullName(request.buyer), cropName: request.listing.cropName, amount: net.toString() })
        : payoutNeedsAccountEmail({ cropName: request.listing.cropName, amount: net.toString() }),
    );

    let after;
    try {
      after = await this.send(payout.id);
    } catch (err) {
      this.logger.error(`Payout ${payout.reference} could not be started: ${(err as Error).message}`);
      after = await this.get(payout.id);
    }
    return { confirmed: true, payoutStatus: after.status };
  }

  // ------------------------------------------------------------- the core

  // Tries to send one payout. Safe to call any number of times: only a PENDING payout can be claimed.
  private async send(payoutId: string) {
    const claimed = await this.prisma.payout.updateMany({
      where: { id: payoutId, status: PayoutStatus.PENDING },
      data: { status: PayoutStatus.PROCESSING, failureReason: null },
    });
    if (claimed.count === 0) return this.get(payoutId);

    const payout = await this.prisma.payout.findUniqueOrThrow({
      where: { id: payoutId },
      include: {
        seller: { select: { payoutAccount: true } },
        request: { select: { listing: { select: { cropName: true } } } },
      },
    });

    const account = payout.seller.payoutAccount;
    if (!account) {
      await this.prisma.payout.update({
        where: { id: payoutId },
        data: { status: PayoutStatus.PENDING, failureReason: NO_ACCOUNT_NOTE },
      });
      return this.get(payoutId);
    }

    let result;
    try {
      result = await this.paystack.initiateTransfer({
        amountKobo: toKobo(payout.amount),
        recipientCode: account.recipientCode,
        reference: payout.reference,
        reason: `Payout for ${payout.request.listing.cropName}`.slice(0, 100),
      });
    } catch (err) {
      if (err instanceof PaystackError && err.kind === 'NETWORK') {
        // We do not know whether Paystack received it. Keep it PROCESSING and ask Paystack later.
        // Never send it again blindly, or the farmer could be paid twice.
        this.logger.error(`Payout ${payout.reference}: outcome unknown (${err.detail ?? err.message}). Will check with Paystack.`);
        return this.get(payoutId);
      }

      // Paystack said no (or payments are not configured): nothing was sent, so it is safe to try again later.
      const detail = err instanceof PaystackError ? err.detail : (err as Error).message;
      this.logger.error(`Payout ${payout.reference} was refused: ${detail}`);
      await this.prisma.payout.update({
        where: { id: payoutId },
        data: { status: PayoutStatus.PENDING, failureReason: friendlyTransferError(detail) },
      });
      return this.get(payoutId);
    }

    const outcome = mapTransferStatus(result.status);

    if (outcome === 'PAID') {
      await this.markPaid(payoutId);
    } else if (outcome === 'FAILED') {
      await this.prisma.payout.update({
        where: { id: payoutId },
        data: {
          status: PayoutStatus.FAILED,
          transferCode: result.transferCode,
          failureReason: 'The bank could not process this transfer. You can retry.',
        },
      });
    } else {
      // Queued at Paystack, or waiting for approval. The webhook or a status check settles it.
      const waitingForOtp = result.status === 'otp';
      if (waitingForOtp) {
        this.logger.warn(`Payout ${payout.reference} is waiting for OTP approval. Turn off "Confirm transfers before sending" in Paystack.`);
      }
      await this.prisma.payout.update({
        where: { id: payoutId },
        data: {
          transferCode: result.transferCode,
          failureReason: waitingForOtp ? 'Waiting for the transfer to be approved.' : null,
        },
      });
    }

    return this.get(payoutId);
  }

  private async markPaid(payoutId: string) {
    const claimed = await this.prisma.payout.updateMany({
      where: { id: payoutId, status: PayoutStatus.PROCESSING },
      data: { status: PayoutStatus.PAID, paidAt: new Date(), failureReason: null },
    });
    if (claimed.count === 0) return; // already handled by another request

    const payout = await this.prisma.payout.findUniqueOrThrow({
      where: { id: payoutId },
      include: {
        seller: { select: { firstName: true, email: true, payoutAccount: true } },
        request: { select: { listing: { select: { cropName: true } } } },
      },
    });
    const account = payout.seller.payoutAccount;
    this.notify(
      payout.seller.email,
      payout.seller.firstName,
      payoutSentEmail({
        cropName: payout.request.listing.cropName,
        amount: payout.amount.toString(),
        bankName: account?.bankName ?? 'bank',
        last4: account?.accountNumber.slice(-4) ?? '----',
      }),
    );
  }

  // Used by the transfer webhook and the "check status" button. Asks Paystack, never trusts the caller.
  async reconcile(reference: string) {
    const payout = await this.prisma.payout.findUnique({ where: { reference } });
    if (!payout) return null; // not one of ours
    if (payout.status !== PayoutStatus.PROCESSING) return payout;

    let tx;
    try {
      tx = await this.paystack.verifyTransfer(reference);
    } catch (err) {
      const unknownToPaystack =
        err instanceof PaystackError && err.kind === 'API' && /not found/i.test(err.detail ?? '');
      if (unknownToPaystack && Date.now() - payout.updatedAt.getTime() > STUCK_AFTER_MS) {
        // Paystack has no record of it, so it was never sent. Put it back so it can be sent.
        await this.prisma.payout.updateMany({
          where: { id: payout.id, status: PayoutStatus.PROCESSING },
          data: { status: PayoutStatus.PENDING, failureReason: null },
        });
        return this.get(payout.id);
      }
      throw err;
    }

    const outcome = mapTransferStatus(tx.status);
    if (outcome === 'PAID') {
      await this.markPaid(payout.id);
    } else if (outcome === 'FAILED') {
      await this.prisma.payout.updateMany({
        where: { id: payout.id, status: PayoutStatus.PROCESSING },
        data: { status: PayoutStatus.FAILED, failureReason: 'The bank could not process this transfer. You can retry.' },
      });
    }
    return this.get(payout.id);
  }

  // ----------------------------------------------------- farmer actions

  async mine(sellerId: string) {
    const [items, totals, account] = await Promise.all([
      this.prisma.payout.findMany({
        where: { sellerId },
        orderBy: { createdAt: 'desc' },
        take: 100,
        include: { request: { select: { quantity: true, listing: { select: { cropName: true, unit: true } } } } },
      }),
      this.prisma.payout.groupBy({ by: ['status'], where: { sellerId }, _sum: { amount: true } }),
      this.getAccount(sellerId),
    ]);

    const sum = (keep: (s: PayoutStatus) => boolean) =>
      totals
        .filter((t) => keep(t.status))
        .reduce((acc, t) => acc.plus(t._sum.amount ?? 0), new Prisma.Decimal(0))
        .toFixed(2);

    return {
      account,
      items,
      totals: {
        paid: sum((s) => s === PayoutStatus.PAID),
        onTheWay: sum((s) => s !== PayoutStatus.PAID),
      },
    };
  }

  private async ownPayout(sellerId: string, id: string) {
    const payout = await this.prisma.payout.findFirst({ where: { id, sellerId } });
    if (!payout) throw new NotFoundException('Payout not found');
    return payout;
  }

  async retry(sellerId: string, id: string) {
    const payout = await this.ownPayout(sellerId, id);
    if (!canRetry(payout.status)) throw new BadRequestException('This payout cannot be retried right now.');

    if (payout.status === PayoutStatus.FAILED) {
      // A failed transfer is over, so the retry gets a fresh reference.
      const reset = await this.prisma.payout.updateMany({
        where: { id, status: PayoutStatus.FAILED },
        data: { status: PayoutStatus.PENDING, reference: payoutReference(), transferCode: null, failureReason: null },
      });
      if (reset.count === 0) throw new BadRequestException('This payout was just updated. Refresh and try again.');
    }

    return this.send(id);
  }

  async refresh(sellerId: string, id: string) {
    const payout = await this.ownPayout(sellerId, id);
    try {
      await this.reconcile(payout.reference);
    } catch (err) {
      this.logger.warn(`Could not check payout ${payout.reference}: ${(err as Error).message}`);
    }
    return this.get(id);
  }
}