import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import { randomUUID } from 'crypto';
import { Prisma, RoleCode } from '@lyeph/database';
import { MailService } from '../mail/mail.service';
import { PrismaService } from '../prisma/prisma.service';
import { LoginDto, RegisterDto } from './dto';
import { ACCESS_TTL_SECONDS, REFRESH_TTL_MS, checkRefresh } from './sessions';
import { generateToken, hashToken } from './tokens';

const withRoles = { roles: { include: { role: true } } } satisfies Prisma.UserInclude;
type UserWithRoles = Prisma.UserGetPayload<{ include: typeof withRoles }>;

const TOKEN_TTL_MS = 24 * 60 * 60 * 1000; // email verification links: 24 hours
const RESET_TTL_MS = 60 * 60 * 1000; // password reset links: 1 hour

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private prisma: PrismaService,
    private jwt: JwtService,
    private mail: MailService,
    private config: ConfigService,
  ) {}

  // ------------------------- email verification -------------------------

  private async sendVerification(user: { id: string; email: string; firstName: string }) {
    // Only one active link per user
    await this.prisma.emailVerificationToken.deleteMany({ where: { userId: user.id } });

    const { token, tokenHash } = generateToken();
    await this.prisma.emailVerificationToken.create({
      data: { userId: user.id, tokenHash, expiresAt: new Date(Date.now() + TOKEN_TTL_MS) },
    });

    const webUrl = this.config.get<string>('WEB_URL') ?? 'http://localhost:3000';
    const link = `${webUrl}/verify-email?token=${token}`;

    try {
      await this.mail.sendVerificationEmail(user.email, user.firstName, link);
    } catch (err) {
      // The account exists; the user can ask for another email.
      this.logger.error(`Failed to send verification email to ${user.email}: ${(err as Error).message}`);
    }
  }

  async register(dto: RegisterDto) {
    const email = dto.email.trim().toLowerCase();
    const phone = dto.phone?.trim() || undefined;

    const roles = dto.roles.filter((r) => r !== RoleCode.ADMIN);
    if (!roles.length) throw new BadRequestException('Select at least one role');

    const conditions: Prisma.UserWhereInput[] = [{ email }];
    if (phone) conditions.push({ phone });
    const exists = await this.prisma.user.findFirst({ where: { OR: conditions } });
    if (exists) throw new ConflictException('Email or phone already registered');

    const user = await this.prisma.user.create({
      data: {
        firstName: dto.firstName,
        lastName: dto.lastName,
        email,
        phone,
        passwordHash: await bcrypt.hash(dto.password, 12),
        roles: { create: roles.map((code) => ({ role: { connect: { code } } })) },
      },
    });

    await this.sendVerification({ id: user.id, email, firstName: user.firstName });

    return { message: 'Account created. Check your email to verify your account.', email };
  }

  async verifyEmail(token: string) {
    const record = await this.prisma.emailVerificationToken.findUnique({
      where: { tokenHash: hashToken(token) },
    });

    if (!record || record.expiresAt < new Date()) {
      throw new BadRequestException('This verification link is invalid or has expired.');
    }

    await this.prisma.$transaction([
      this.prisma.user.update({ where: { id: record.userId }, data: { emailVerified: true } }),
      this.prisma.emailVerificationToken.deleteMany({ where: { userId: record.userId } }),
    ]);

    return { verified: true };
  }

  async resendVerification(rawEmail: string) {
    const email = rawEmail.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({ where: { email } });

    if (user && !user.emailVerified) {
      await this.sendVerification({ id: user.id, email, firstName: user.firstName });
    }

    // Same answer either way, so nobody can discover which emails are registered
    return { message: 'If that email needs verification, a new link has been sent.' };
  }

  // ----------------------------- password reset -----------------------------

  async forgotPassword(rawEmail: string) {
    const email = rawEmail.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({ where: { email } });

    if (user && user.status === 'ACTIVE') {
      await this.prisma.passwordResetToken.deleteMany({ where: { userId: user.id } });

      const { token, tokenHash } = generateToken();
      await this.prisma.passwordResetToken.create({
        data: { userId: user.id, tokenHash, expiresAt: new Date(Date.now() + RESET_TTL_MS) },
      });

      const webUrl = this.config.get<string>('WEB_URL') ?? 'http://localhost:3000';
      const link = `${webUrl}/reset-password?token=${token}`;

      try {
        await this.mail.sendPasswordResetEmail(email, user.firstName, link);
      } catch (err) {
        this.logger.error(`Failed to send reset email to ${email}: ${(err as Error).message}`);
      }
    }

    return { message: 'If an account exists for that email, a reset link has been sent.' };
  }

  async resetPassword(token: string, newPassword: string) {
    const record = await this.prisma.passwordResetToken.findUnique({
      where: { tokenHash: hashToken(token) },
    });
    if (!record || record.expiresAt < new Date()) {
      throw new BadRequestException('This reset link is invalid or has expired.');
    }

    const passwordHash = await bcrypt.hash(newPassword, 12);

    await this.prisma.$transaction(async (tx) => {
      // Claim the link: deleting it is what makes it single-use, even with two requests at once.
      const claimed = await tx.passwordResetToken.deleteMany({
        where: { id: record.id, expiresAt: { gt: new Date() } },
      });
      if (claimed.count === 0) {
        throw new BadRequestException('This reset link is invalid or has expired.');
      }

      await tx.user.update({
        where: { id: record.userId },
        data: {
          passwordHash,
          emailVerified: true, // they proved they own the inbox
          tokenVersion: { increment: 1 }, // every existing access token stops working
        },
      });
      await tx.refreshToken.deleteMany({ where: { userId: record.userId } }); // every session ends
      await tx.passwordResetToken.deleteMany({ where: { userId: record.userId } });
      await tx.emailVerificationToken.deleteMany({ where: { userId: record.userId } });
    });

    return { reset: true };
  }

  // -------------------------------- sessions --------------------------------

  private issueAccessToken(user: UserWithRoles) {
    const roles = user.roles.map((r) => r.role.code);
    return {
      accessToken: this.jwt.sign(
        { sub: user.id, roles, tv: user.tokenVersion },
        { expiresIn: ACCESS_TTL_SECONDS },
      ),
      user: {
        id: user.id,
        firstName: user.firstName,
        lastName: user.lastName,
        email: user.email,
        phone: user.phone,
        roles,
      },
    };
  }

  // Creates an access token and a new refresh token (the controller puts the latter in a cookie).
  private async createSession(user: UserWithRoles, familyId: string = randomUUID()) {
    const { token, tokenHash } = generateToken();
    await this.prisma.refreshToken.create({
      data: {
        userId: user.id,
        tokenHash,
        familyId,
        expiresAt: new Date(Date.now() + REFRESH_TTL_MS),
      },
    });
    return { ...this.issueAccessToken(user), refreshToken: token };
  }

  async login(dto: LoginDto) {
    const id = dto.identifier.trim();
    const user = await this.prisma.user.findFirst({
      where: { OR: [{ email: id.toLowerCase() }, { phone: id }] },
      include: withRoles,
    });

    if (!user || !(await bcrypt.compare(dto.password, user.passwordHash))) {
      throw new UnauthorizedException('Invalid credentials');
    }
    if (!user.emailVerified) {
      throw new ForbiddenException('Please verify your email before logging in.');
    }
    if (user.status !== 'ACTIVE') throw new UnauthorizedException('Account is not active');

    // Tidy up this user's expired refresh tokens
    await this.prisma.refreshToken.deleteMany({
      where: { userId: user.id, expiresAt: { lt: new Date() } },
    });

    return this.createSession(user);
  }

  async refresh(rawToken?: string) {
    if (!rawToken) throw new UnauthorizedException('No session');

    const record = await this.prisma.refreshToken.findUnique({
      where: { tokenHash: hashToken(rawToken) },
    });

    switch (checkRefresh(record)) {
      case 'OK':
        break;
      case 'REUSED':
        // A retired token came back: end every session in this family.
        await this.prisma.refreshToken.deleteMany({ where: { familyId: record!.familyId } });
        throw new UnauthorizedException('Session expired');
      default: // INVALID, EXPIRED, RACE
        throw new UnauthorizedException('Session expired');
    }

    const user = await this.prisma.user.findUnique({ where: { id: record!.userId }, include: withRoles });
    if (!user || user.status !== 'ACTIVE') {
      await this.prisma.refreshToken.deleteMany({ where: { familyId: record!.familyId } });
      throw new UnauthorizedException('Session expired');
    }

    // Retire the old token. If another request got there first, this one loses.
    const claimed = await this.prisma.refreshToken.updateMany({
      where: { id: record!.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (claimed.count === 0) throw new UnauthorizedException('Session expired');

    return this.createSession(user, record!.familyId);
  }

  async logout(rawToken?: string) {
    if (!rawToken) return;
    const record = await this.prisma.refreshToken.findUnique({
      where: { tokenHash: hashToken(rawToken) },
      select: { familyId: true },
    });
    if (record) await this.prisma.refreshToken.deleteMany({ where: { familyId: record.familyId } });
  }

  async logoutAll(userId: string) {
    await this.prisma.$transaction([
      this.prisma.user.update({ where: { id: userId }, data: { tokenVersion: { increment: 1 } } }),
      this.prisma.refreshToken.deleteMany({ where: { userId } }),
    ]);
    return { loggedOut: true };
  }

  async changePassword(userId: string, currentPassword: string, newPassword: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });

    // BadRequest, not Unauthorized: a 401 would make the web app think the session expired.
    if (!user || !(await bcrypt.compare(currentPassword, user.passwordHash))) {
      throw new BadRequestException('Your current password is incorrect.');
    }
    if (await bcrypt.compare(newPassword, user.passwordHash)) {
      throw new BadRequestException('Choose a password different from your current one.');
    }

    const passwordHash = await bcrypt.hash(newPassword, 12);

    const [updated] = await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: userId },
        data: { passwordHash, tokenVersion: { increment: 1 } },
        include: withRoles,
      }),
      this.prisma.refreshToken.deleteMany({ where: { userId } }),
    ]);

    // Every other device is now signed out. This one gets a fresh session.
    return this.createSession(updated);
  }
}