import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import { FarmType, Ownership, RoleCode } from '@lyeph/database';
import { AuthService } from '../src/auth/auth.service';
import { JwtStrategy } from '../src/auth/jwt.strategy';
import { MailService } from '../src/mail/mail.service';
import { MarketplaceService } from '../src/marketplace/marketplace.service';
import { PaymentsService } from '../src/payments/payments.service';
import { PayoutsService } from '../src/payments/payouts.service';
import { InitializeInput, PaystackClient, PaystackError, TransferInput } from '../src/payments/paystack.client';
import { PrismaService } from '../src/prisma/prisma.service';
import { DisputesService } from '../src/disputes/disputes.service';

export const TEST_PASSWORD = 'Passw0rd!';
export const JWT_SECRET = 'test-secret-not-for-production';
export const PAYSTACK_SECRET = 'sk_test_secret_for_tests';

// ---------------------------------------------------------------- database

export function createTestPrisma(): PrismaService {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) {
    throw new Error('TEST_DATABASE_URL is not set. Create apps/api/.env.test first.');
  }
  const dbName = new URL(url).pathname.replace('/', '');
  if (!dbName.endsWith('_test')) {
    // Safety guard: these tests delete every row, so they may only touch a *_test database.
    throw new Error(`Refusing to run: database "${dbName}" does not end in "_test".`);
  }
  return new PrismaService({ datasourceUrl: url });
}

export async function ensureRoles(prisma: PrismaService) {
  for (const code of Object.values(RoleCode)) {
    await prisma.role.upsert({
      where: { code },
      update: {},
      create: { code, name: code.replace(/_/g, ' ') },
    });
  }
}

// Wipes every user and everything that belongs to them. The Role table is kept.
export async function resetDb(prisma: PrismaService) {
  await prisma.$executeRawUnsafe('TRUNCATE TABLE "User" CASCADE');
}

// ----------------------------------------------------------- fake mail sender

type Mail = { to: string; link: string };

export class FakeMail {
  verification: Mail[] = [];
  reset: Mail[] = [];
  notifications: { to: string; subject: string; lines: string[]; link: string }[] = [];
  failNotifications = false;

  async sendVerificationEmail(to: string, _firstName: string, link: string) {
    this.verification.push({ to, link });
  }

  async sendPasswordResetEmail(to: string, _firstName: string, link: string) {
    this.reset.push({ to, link });
  }

  async sendNotification(
    to: string,
    _firstName: string,
    content: { subject: string; lines: string[] },
    link: string,
  ) {
    this.notifications.push({ to, subject: content.subject, lines: content.lines, link });
    if (this.failNotifications) throw new Error('SMTP server is down');
  }
}

export const tokenFromLink = (link: string) => new URL(link).searchParams.get('token')!;

// -------------------------------------------------------------- fake Paystack

type FakeResult = { status: string; amount: number; currency: string; gatewayResponse?: string };

// Stands in for the real Paystack. Tests decide what happens by calling pay(), fail(),
// setting transferBehaviour, or setTransferStatus().
export class FakePaystack {
  // payments
  initialized: InitializeInput[] = [];
  verifyCalls = 0;
  private results = new Map<string, FakeResult>();

  // payouts
  banks = [
    { name: 'Test Bank', code: '057' },
    { name: 'Other Bank', code: '058' },
  ];
  listBanksCalls = 0;
  failResolve = false;
  resolveName = 'TEST ACCOUNT HOLDER';
  recipients: { name: string; accountNumber: string; bankCode: string }[] = [];
  transfers: TransferInput[] = [];
  transferBehaviour: 'success' | 'pending' | 'otp' | 'api-error' | 'network-error' = 'success';
  transferVerifyCalls = 0;
  private transferStatuses = new Map<string, string>();

  // ---- payments ----

  async initialize(input: InitializeInput) {
    this.initialized.push(input);
    return {
      authorizationUrl: `https://checkout.paystack.test/${input.reference}`,
      accessCode: `ac_${input.reference}`,
      reference: input.reference,
    };
  }

  async verify(reference: string) {
    this.verifyCalls += 1;
    const result = this.results.get(reference);
    if (result) return { reference, ...result };
    // Default: the customer opened the checkout page but has not paid.
    return { reference, status: 'abandoned', amount: 0, currency: 'NGN' };
  }

  pay(reference: string, amountKobo: number, currency = 'NGN') {
    this.results.set(reference, { status: 'success', amount: amountKobo, currency, gatewayResponse: 'Successful' });
  }

  fail(reference: string) {
    this.results.set(reference, { status: 'failed', amount: 0, currency: 'NGN', gatewayResponse: 'Declined' });
  }

  // ---- payouts ----

  async listBanks() {
    this.listBanksCalls += 1;
    return [...this.banks];
  }

  async resolveAccount(accountNumber: string, _bankCode: string) {
    if (this.failResolve) {
      throw new PaystackError('The payment provider could not process this request.', 'API', 'Could not resolve account name');
    }
    return { accountName: this.resolveName, accountNumber };
  }

  async createRecipient(input: { name: string; accountNumber: string; bankCode: string }) {
    this.recipients.push(input);
    return { recipientCode: `RCP_test_${this.recipients.length}` };
  }

  async initiateTransfer(input: TransferInput) {
    this.transfers.push(input);

    if (this.transferBehaviour === 'api-error') {
      throw new PaystackError(
        'The payment provider could not process this request.',
        'API',
        'Your balance is not enough to fulfil this request',
      );
    }
    if (this.transferBehaviour === 'network-error') {
      // Paystack may or may not have received it. The test decides later with setTransferStatus().
      throw new PaystackError('Could not reach the payment provider. Please try again.', 'NETWORK', 'timeout');
    }

    const status = this.transferBehaviour; // 'success' | 'pending' | 'otp'
    this.transferStatuses.set(input.reference, status);
    return { transferCode: `TRF_test_${this.transfers.length}`, status, reference: input.reference };
  }

  async verifyTransfer(reference: string) {
    this.transferVerifyCalls += 1;
    const status = this.transferStatuses.get(reference);
    if (status === undefined) {
      throw new PaystackError('The payment provider could not process this request.', 'API', 'Transfer not found');
    }
    return { reference, status, amount: 0 };
  }

  setTransferStatus(reference: string, status: string) {
    this.transferStatuses.set(reference, status);
  }
}

// ----------------------------------------------------------------- services

function fakeConfig(overrides: Record<string, string>): ConfigService {
  const values: Record<string, string> = {
    WEB_URL: 'http://localhost:3000',
    JWT_SECRET,
    PAYSTACK_SECRET_KEY: PAYSTACK_SECRET,
    ...overrides,
  };
  return {
    get: (key: string) => values[key],
    getOrThrow: (key: string) => {
      const value = values[key];
      if (value === undefined) throw new Error(`Missing config: ${key}`);
      return value;
    },
  } as unknown as ConfigService;
}


export function makeServices(
  prisma: PrismaService,
  configOverrides: Record<string, string> = {},
) {
  const mail = new FakeMail();
  const paystack = new FakePaystack();
  const config = fakeConfig(configOverrides);
  const jwt = new JwtService({ secret: JWT_SECRET });
  

  const mailService = mail as unknown as MailService;
  const paystackClient = paystack as unknown as PaystackClient;

  const payouts = new PayoutsService(
    prisma,
    paystackClient,
    mailService,
    config,
  );

  const payments = new PaymentsService(
    prisma,
    paystackClient,
    mailService,
    config,
    payouts,
  );

  const disputes = new DisputesService(prisma, payments);

  return {
    mail,
    paystack,
    jwt,
    auth: new AuthService(prisma, jwt, mailService, config),
    market: new MarketplaceService(prisma, mailService, config),
    payments,
    payouts,
    disputes,
    strategy: new JwtStrategy(config, prisma),
  };
}


// --------------------------------------------------------------- test data

let counter = 0;
const PASSWORD_HASH = bcrypt.hashSync(TEST_PASSWORD, 4); // cheap hash so the tests stay fast

export async function makeUser(
  prisma: PrismaService,
  opts: { roles?: RoleCode[]; email?: string; verified?: boolean; firstName?: string } = {},
) {
  counter += 1;
  const roles = opts.roles ?? [RoleCode.FARMER];
  return prisma.user.create({
    data: {
      email: opts.email ?? `user${counter}@test.com`,
      phone: `0800000${String(counter).padStart(4, '0')}`,
      passwordHash: PASSWORD_HASH,
      firstName: opts.firstName ?? `User${counter}`,
      lastName: 'Tester',
      emailVerified: opts.verified ?? true,
      roles: { create: roles.map((code) => ({ role: { connect: { code } } })) },
    },
  });
}

export const makeFarm = (prisma: PrismaService, ownerId: string) =>
  prisma.farm.create({
    data: {
      ownerId,
      name: 'Test Farm',
      state: 'Osun',
      sizeHectares: 5,
      farmType: FarmType.CROP,
      ownership: Ownership.OWNED,
    },
  });