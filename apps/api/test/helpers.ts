import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import { FarmType, Ownership, RoleCode } from '@lyeph/database';
import { AuthService } from '../src/auth/auth.service';
import { JwtStrategy } from '../src/auth/jwt.strategy';
import { MailService } from '../src/mail/mail.service';
import { MarketplaceService } from '../src/marketplace/marketplace.service';
import { PrismaService } from '../src/prisma/prisma.service';

export const TEST_PASSWORD = 'Passw0rd!';
export const JWT_SECRET = 'test-secret-not-for-production';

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

// ----------------------------------------------------------------- services

function fakeConfig(): ConfigService {
  const values: Record<string, string> = { WEB_URL: 'http://localhost:3000', JWT_SECRET };
  return {
    get: (key: string) => values[key],
    getOrThrow: (key: string) => {
      const value = values[key];
      if (value === undefined) throw new Error(`Missing config: ${key}`);
      return value;
    },
  } as unknown as ConfigService;
}

export function makeServices(prisma: PrismaService) {
  const mail = new FakeMail();
  const config = fakeConfig();
  const jwt = new JwtService({ secret: JWT_SECRET });
  const mailService = mail as unknown as MailService;

  return {
    mail,
    jwt,
    auth: new AuthService(prisma, jwt, mailService, config),
    market: new MarketplaceService(prisma, mailService, config),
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