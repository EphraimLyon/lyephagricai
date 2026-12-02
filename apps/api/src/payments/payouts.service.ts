
import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as bcrypt from 'bcryptjs';
import { PayoutStatus, Prisma } from '@lyeph/database';
import { MailService } from '../mail/mail.service';
import { EmailContent } from '../marketplace/marketplace.emails';
import { PrismaService } from '../prisma/prisma.service';
import { toKobo } from './payments.rules';
import {
  bankAccountChangedEmail,
  deliveryConfirmedEmail,
  payoutNeedsAccountEmail,
  payoutSentEmail,
} from './payouts.emails';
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
const STUCK_AFTER_MS = 10 * 60 * 1000;
const INSPECTION_HOURS = 48;
const MAX_SCHEDULED_BATCH = 50;

const personSelect = {
  firstName: true,
  lastName: true,
  email: true,
} as const;

const fullName = (person: { firstName: string; lastName: string }) =>
  `${person.firstName} ${person.lastName}`;

@Injectable()
export class PayoutsService {
  private readonly logger = new Logger(PayoutsService.name);

  private bankCache: {
    at: number;
    banks: BankInfo[];
  } | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly paystack: PaystackClient,
    private readonly mail: MailService,
    private readonly config: ConfigService,
  ) {}

  private get webUrl(): string {
    return this.config.get<string>('WEB_URL') ?? 'http://localhost:3000';
  }

  private get feePercent(): number {
    const value = Number(
      this.config.get<string>('PLATFORM_FEE_PERCENT') ?? 0,
    );

    if (!Number.isFinite(value) || value < 0 || value >= 100) {
      this.logger.warn(
        'PLATFORM_FEE_PERCENT is invalid. No platform fee will be taken.',
      );
      return 0;
    }

    return value;
  }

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
      .catch((error: Error) => {
        this.logger.error(
          `Failed to send "${content.subject}" to ${to}: ${error.message}`,
        );
      });
  }

  private mask(account: {
    bankName: string;
    accountName: string;
    accountNumber: string;
  }) {
    return {
      bankName: account.bankName,
      accountName: account.accountName,
      accountNumber: maskAccount(account.accountNumber),
    };
  }

  private get(id: string) {
    return this.prisma.payout.findUniqueOrThrow({
      where: { id },
    });
  }

  private inspectionReleaseAt(deliveredAt: Date): Date {
    return new Date(
      deliveredAt.getTime() + INSPECTION_HOURS * 60 * 60 * 1000,
    );
  }

  // ---------------------------------------------------------
  // BANK ACCOUNT
  // ---------------------------------------------------------

  async banks(): Promise<BankInfo[]> {
    if (
      this.bankCache &&
      Date.now() - this.bankCache.at < BANK_CACHE_MS
    ) {
      return this.bankCache.banks;
    }

    const banks = (await this.paystack.listBanks()).sort((a, b) =>
      a.name.localeCompare(b.name),
    );

    this.bankCache = {
      at: Date.now(),
      banks,
    };

    return banks;
  }

  private async checkBank(
    bankCode: string,
    accountNumber: string,
  ): Promise<BankInfo> {
    if (!isValidAccountNumber(accountNumber)) {
      throw new BadRequestException(
        'Enter the 10-digit account number.',
      );
    }

    const bank = (await this.banks()).find(
      (item) => item.code === bankCode,
    );

    if (!bank) {
      throw new BadRequestException(
        'Choose your bank from the list.',
      );
    }

    return bank;
  }

  private async lookupName(
    accountNumber: string,
    bankCode: string,
  ): Promise<string> {
    try {
      return (
        await this.paystack.resolveAccount(accountNumber, bankCode)
      ).accountName;
    } catch (error) {
      if (
        error instanceof PaystackError &&
        error.kind === 'API'
      ) {
        throw new BadRequestException(
          'We could not find that account. Check the number and the bank.',
        );
      }

      throw error;
    }
  }

  async resolveName(bankCode: string, accountNumber: string) {
    await this.checkBank(bankCode, accountNumber);

    return {
      accountName: await this.lookupName(
        accountNumber,
        bankCode,
      ),
    };
  }

  async getAccount(userId: string) {
    const account = await this.prisma.payoutAccount.findUnique({
      where: { userId },
    });

    return account ? this.mask(account) : null;
  }

  async saveAccount(
    userId: string,
    dto: {
      bankCode: string;
      accountNumber: string;
      password: string;
    },
  ) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        passwordHash: true,
        firstName: true,
        email: true,
      },
    });

    if (
      !user ||
      !(await bcrypt.compare(dto.password, user.passwordHash))
    ) {
      throw new BadRequestException(
        'Your password is incorrect.',
      );
    }

    const bank = await this.checkBank(
      dto.bankCode,
      dto.accountNumber,
    );

    const accountName = await this.lookupName(
      dto.accountNumber,
      dto.bankCode,
    );

    const { recipientCode } =
      await this.paystack.createRecipient({
        name: accountName,
        accountNumber: dto.accountNumber,
        bankCode: dto.bankCode,
      });

    const existing = await this.prisma.payoutAccount.findUnique({
      where: { userId },
    });

    const data = {
      bankCode: dto.bankCode,
      bankName: bank.name,
      accountNumber: dto.accountNumber,
      accountName,
      recipientCode,
    };

    const saved = await this.prisma.payoutAccount.upsert({
      where: { userId },
      create: {
        userId,
        ...data,
      },
      update: data,
    });

    if (
      existing &&
      (existing.accountNumber !== dto.accountNumber ||
        existing.bankCode !== dto.bankCode)
    ) {
      this.notify(
        user.email,
        user.firstName,
        bankAccountChangedEmail({
          bankName: bank.name,
          last4: dto.accountNumber.slice(-4),
        }),
      );
    }

    // This method still checks the 48-hour release time and
    // any dispute hold before attempting a transfer.
    try {
      await this.sendPendingFor(userId);
    } catch (error) {
      this.logger.error(
        `Could not process waiting payouts for ${userId}: ${
          (error as Error).message
        }`,
      );
    }

    return this.mask(saved);
  }

  private async sendPendingFor(sellerId: string) {
    const waiting = await this.prisma.payout.findMany({
      where: {
        sellerId,
        status: PayoutStatus.PENDING,
      },
      orderBy: {
        createdAt: 'asc',
      },
      select: {
        id: true,
      },
    });

    for (const payout of waiting) {
      await this.send(payout.id);
    }
  }

  // ---------------------------------------------------------
  // DELIVERY CONFIRMATION AND PAYOUT CREATION
  // ---------------------------------------------------------

  async confirmDelivery(
    buyerId: string,
    requestId: string,
  ) {
    const request = await this.prisma.purchaseRequest.findFirst({
      where: {
        id: requestId,
        buyerId,
      },
      include: {
        listing: {
          select: {
            cropName: true,
            unit: true,
            sellerId: true,
            seller: {
              select: personSelect,
            },
          },
        },
        buyer: {
          select: {
            firstName: true,
            lastName: true,
          },
        },
      },
    });

    if (!request) {
      throw new NotFoundException('Request not found.');
    }

    const problem = canConfirmDelivery(
      request.paidAt,
      request.deliveredAt,
    );

    if (problem) {
      throw new BadRequestException(problem);
    }

    const deliveredAt = new Date();
    const releaseAt = this.inspectionReleaseAt(deliveredAt);

    const { gross, fee, net } = calcPayout(
      request.totalAmount,
      this.feePercent,
    );

    // Claim delivery confirmation exactly once.
    // The payout is created but is NOT sent immediately.
    const payout = await this.prisma.$transaction(
      async (db) => {
        const claimed = await db.purchaseRequest.updateMany({
          where: {
            id: requestId,
            buyerId,
            paidAt: { not: null },
            deliveredAt: null,
          },
          data: {
            deliveredAt,
          },
        });

        if (claimed.count === 0) {
          throw new BadRequestException(
            'You have already confirmed this delivery.',
          );
        }

        return db.payout.create({
          data: {
            requestId,
            sellerId: request.listing.sellerId,
            grossAmount: gross,
            feeAmount: fee,
            amount: net,
            reference: payoutReference(),
            releaseAt,
          },
        });
      },
    );

    const seller = request.listing.seller;

    const hasAccount =
      !!(await this.prisma.payoutAccount.findUnique({
        where: {
          userId: request.listing.sellerId,
        },
        select: {
          id: true,
        },
      }));

    this.notify(
      seller.email,
      seller.firstName,
      hasAccount
        ? deliveryConfirmedEmail({
            buyerName: fullName(request.buyer),
            cropName: request.listing.cropName,
            amount: net.toString(),
          })
        : payoutNeedsAccountEmail({
            cropName: request.listing.cropName,
            amount: net.toString(),
          }),
    );

    return {
      confirmed: true,
      payoutStatus: payout.status,
      releaseAt: payout.releaseAt,
      inspectionHours: INSPECTION_HOURS,
      message:
        'Delivery confirmed. The seller payout will be considered for release after the 48-hour inspection period, provided no dispute hold is active.',
    };
  }

  // ---------------------------------------------------------
  // PAYOUT RELEASE
  // ---------------------------------------------------------

  /**
   * Attempts to claim and send one payout.
   *
   * Before claiming it, the service:
   * 1. Locks the associated PurchaseRequest row.
   * 2. Checks the payout is still PENDING.
   * 3. Checks that releaseAt exists and has passed.
   * 4. Checks that no dispute payoutHold is active.
   *
   * Dispute creation must lock the same PurchaseRequest row.
   */
  private async send(payoutId: string) {
    const claim = await this.prisma.$transaction(
      async (db) => {
        const requestRows = await db.$queryRaw<
          Array<{ id: string }>
        >`
          SELECT "id"
          FROM "PurchaseRequest"
          WHERE "id" = (
            SELECT "requestId"
            FROM "Payout"
            WHERE "id" = ${payoutId}
          )
          FOR UPDATE
        `;

        if (requestRows.length === 0) {
          throw new NotFoundException(
            'Payout request not found.',
          );
        }

        const payout = await db.payout.findUnique({
          where: {
            id: payoutId,
          },
          include: {
            request: {
              include: {
                dispute: {
                  select: {
                    payoutHold: true,
                  },
                },
              },
            },
          },
        });

        if (!payout) {
          throw new NotFoundException('Payout not found.');
        }

        if (payout.status !== PayoutStatus.PENDING) {
          return {
            claimed: false,
          };
        }

        const now = new Date();

        // Missing releaseAt must never be treated as eligible.
        if (!payout.releaseAt || payout.releaseAt > now) {
          return {
            claimed: false,
          };
        }

        if (payout.request.dispute?.payoutHold) {
          return {
            claimed: false,
          };
        }

        const updated = await db.payout.updateMany({
          where: {
            id: payoutId,
            status: PayoutStatus.PENDING,
          },
          data: {
            status: PayoutStatus.PROCESSING,
            failureReason: null,
          },
        });

        return {
          claimed: updated.count === 1,
        };
      },
    );

    if (!claim.claimed) {
      return this.get(payoutId);
    }

    const payout = await this.prisma.payout.findUniqueOrThrow({
      where: {
        id: payoutId,
      },
      include: {
        seller: {
          select: {
            payoutAccount: true,
          },
        },
        request: {
          select: {
            listing: {
              select: {
                cropName: true,
              },
            },
          },
        },
      },
    });

    const account = payout.seller.payoutAccount;

    if (!account) {
      await this.prisma.payout.update({
        where: {
          id: payoutId,
        },
        data: {
          status: PayoutStatus.PENDING,
          failureReason: NO_ACCOUNT_NOTE,
        },
      });

      return this.get(payoutId);
    }

    let result;

    try {
      result = await this.paystack.initiateTransfer({
        amountKobo: toKobo(payout.amount),
        recipientCode: account.recipientCode,
        reference: payout.reference,
        reason: `Payout for ${payout.request.listing.cropName}`.slice(
          0,
          100,
        ),
      });
    } catch (error) {
      if (
        error instanceof PaystackError &&
        error.kind === 'NETWORK'
      ) {
        // The outcome is unknown. Do not blindly send again.
        this.logger.error(
          `Payout ${payout.reference}: Paystack outcome unknown. It will be reconciled.`,
        );

        return this.get(payoutId);
      }

      const detail =
        error instanceof PaystackError
          ? error.detail
          : (error as Error).message;

      this.logger.error(
        `Payout ${payout.reference} was refused: ${detail}`,
      );

      await this.prisma.payout.update({
        where: {
          id: payoutId,
        },
        data: {
          status: PayoutStatus.PENDING,
          failureReason: friendlyTransferError(detail),
        },
      });

      return this.get(payoutId);
    }

    const outcome = mapTransferStatus(result.status);

    if (outcome === 'PAID') {
      await this.markPaid(payoutId);
    } else if (outcome === 'FAILED') {
      await this.prisma.payout.update({
        where: {
          id: payoutId,
        },
        data: {
          status: PayoutStatus.FAILED,
          transferCode: result.transferCode,
          failureReason:
            'The bank could not process this transfer. You can retry.',
        },
      });
    } else {
      const waitingForOtp = result.status === 'otp';

      if (waitingForOtp) {
        this.logger.warn(
          `Payout ${payout.reference} is waiting for OTP approval. Check the Paystack transfer approval settings.`,
        );
      }

      await this.prisma.payout.update({
        where: {
          id: payoutId,
        },
        data: {
          transferCode: result.transferCode,
          failureReason: waitingForOtp
            ? 'Waiting for the transfer to be approved.'
            : null,
        },
      });
    }

    return this.get(payoutId);
  }

  /**
   * Called by the scheduled processor.
   * The send() method independently verifies every payout again.
   */
  async processDuePayouts() {
    const now = new Date();

    const duePayouts = await this.prisma.payout.findMany({
      where: {
        status: PayoutStatus.PENDING,
        releaseAt: {
          lte: now,
        },
      },
      orderBy: {
        releaseAt: 'asc',
      },
      take: MAX_SCHEDULED_BATCH,
      select: {
        id: true,
      },
    });

    let attempted = 0;

    for (const payout of duePayouts) {
      attempted += 1;

      try {
        await this.send(payout.id);
      } catch (error) {
        this.logger.error(
          `Scheduled payout ${payout.id} failed: ${
            (error as Error).message
          }`,
        );
      }
    }

    return {
      found: duePayouts.length,
      attempted,
    };
  }

  // ---------------------------------------------------------
  // MARK PAYOUT AS PAID
  // ---------------------------------------------------------

  private async markPaid(payoutId: string) {
    const claimed = await this.prisma.payout.updateMany({
      where: {
        id: payoutId,
        status: PayoutStatus.PROCESSING,
      },
      data: {
        status: PayoutStatus.PAID,
        paidAt: new Date(),
        failureReason: null,
      },
    });

    if (claimed.count === 0) {
      return;
    }

    const payout = await this.prisma.payout.findUniqueOrThrow({
      where: {
        id: payoutId,
      },
      include: {
        seller: {
          select: {
            firstName: true,
            email: true,
            payoutAccount: true,
          },
        },
        request: {
          select: {
            listing: {
              select: {
                cropName: true,
              },
            },
          },
        },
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

  // ---------------------------------------------------------
  // PAYSTACK RECONCILIATION
  // ---------------------------------------------------------

  async reconcile(reference: string) {
    const payout = await this.prisma.payout.findUnique({
      where: {
        reference,
      },
    });

    if (!payout) {
      return null;
    }

    if (payout.status !== PayoutStatus.PROCESSING) {
      return payout;
    }

    let transaction;

    try {
      transaction = await this.paystack.verifyTransfer(reference);
    } catch (error) {
      const unknownToPaystack =
        error instanceof PaystackError &&
        error.kind === 'API' &&
        /not found/i.test(error.detail ?? '');

      if (
        unknownToPaystack &&
        Date.now() - payout.updatedAt.getTime() > STUCK_AFTER_MS
      ) {
        // Paystack confirms it has no record of this reference.
        // It is safe to return the payout to PENDING.
        await this.prisma.payout.updateMany({
          where: {
            id: payout.id,
            status: PayoutStatus.PROCESSING,
          },
          data: {
            status: PayoutStatus.PENDING,
            failureReason: null,
          },
        });

        return this.get(payout.id);
      }

      throw error;
    }

    const outcome = mapTransferStatus(transaction.status);

    if (outcome === 'PAID') {
      await this.markPaid(payout.id);
    } else if (outcome === 'FAILED') {
      await this.prisma.payout.updateMany({
        where: {
          id: payout.id,
          status: PayoutStatus.PROCESSING,
        },
        data: {
          status: PayoutStatus.FAILED,
          failureReason:
            'The bank could not process this transfer. You can retry.',
        },
      });
    }

    return this.get(payout.id);
  }

  // ---------------------------------------------------------
  // FARMER PAYOUTS
  // ---------------------------------------------------------

  async mine(sellerId: string) {
    const [items, totals, account] = await Promise.all([
      this.prisma.payout.findMany({
        where: {
          sellerId,
        },
        orderBy: {
          createdAt: 'desc',
        },
        take: 100,
        include: {
          request: {
            select: {
              quantity: true,
              listing: {
                select: {
                  cropName: true,
                  unit: true,
                },
              },
              dispute: {
                select: {
                  status: true,
                  payoutHold: true,
                },
              },
            },
          },
        },
      }),

      this.prisma.payout.groupBy({
        by: ['status'],
        where: {
          sellerId,
        },
        _sum: {
          amount: true,
        },
      }),

      this.getAccount(sellerId),
    ]);

    const sum = (keep: (status: PayoutStatus) => boolean) =>
      totals
        .filter((item) => keep(item.status))
        .reduce(
          (acc, item) =>
            acc.plus(item._sum.amount ?? 0),
          new Prisma.Decimal(0),
        )
        .toFixed(2);

    return {
      account,
      items,
      totals: {
        paid: sum(
          (status) => status === PayoutStatus.PAID,
        ),
        onTheWay: sum(
          (status) => status !== PayoutStatus.PAID,
        ),
      },
    };
  }

  private async ownPayout(
    sellerId: string,
    id: string,
  ) {
    const payout = await this.prisma.payout.findFirst({
      where: {
        id,
        sellerId,
      },
    });

    if (!payout) {
      throw new NotFoundException('Payout not found.');
    }

    return payout;
  }

  async retry(sellerId: string, id: string) {
    const payout = await this.ownPayout(sellerId, id);

    if (!canRetry(payout.status)) {
      throw new BadRequestException(
        'This payout cannot be retried right now.',
      );
    }

    if (payout.status === PayoutStatus.FAILED) {
      const reset = await this.prisma.payout.updateMany({
        where: {
          id,
          sellerId,
          status: PayoutStatus.FAILED,
        },
        data: {
          status: PayoutStatus.PENDING,
          reference: payoutReference(),
          transferCode: null,
          failureReason: null,
        },
      });

      if (reset.count === 0) {
        throw new BadRequestException(
          'This payout was just updated. Refresh and try again.',
        );
      }
    }

    // send() checks releaseAt and dispute payoutHold again.
    return this.send(id);
  }

  async refresh(sellerId: string, id: string) {
    const payout = await this.ownPayout(sellerId, id);

    try {
      await this.reconcile(payout.reference);
    } catch (error) {
      this.logger.warn(
        `Could not check payout ${payout.reference}: ${
          (error as Error).message
        }`,
      );
    }

    return this.get(id);
  }
}
