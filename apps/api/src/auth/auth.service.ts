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
import { createHash, randomBytes } from 'crypto';
import { Prisma, RoleCode } from '@lyeph/database';
import { MailService } from '../mail/mail.service';
import { PrismaService } from '../prisma/prisma.service';
import { LoginDto, RegisterDto } from './dto';
import { generateToken, hashToken } from './tokens';

type UserWithRoles = Prisma.UserGetPayload<{ include: { roles: { include: { role: true } } } }>;

const TOKEN_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const RESET_TTL_MS = 60 * 60 * 1000; // 1 hour

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private prisma: PrismaService,
    private jwt: JwtService,
    private mail: MailService,
    private config: ConfigService,
  ) {}

  private hash(token: string) {
    return createHash('sha256').update(token).digest('hex');
  }

  private async sendVerification(user: { id: string; email: string; firstName: string }) {
    // Only one active link per user
    await this.prisma.emailVerificationToken.deleteMany({ where: { userId: user.id } });

    const token = randomBytes(32).toString('hex');
    await this.prisma.emailVerificationToken.create({
      data: {
        userId: user.id,
        tokenHash: this.hash(token),
        expiresAt: new Date(Date.now() + TOKEN_TTL_MS),
      },
    });

    const webUrl = this.config.get<string>('WEB_URL') ?? 'http://localhost:3000';
    const link = `${webUrl}/verify-email?token=${token}`;

    try {
      await this.mail.sendVerificationEmail(user.email, user.firstName, link);
    } catch (err) {
      // Account is created; the user can request another email.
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

    return {
      message: 'Account created. Check your email to verify your account.',
      email,
    };
  }

  async verifyEmail(token: string) {
    const record = await this.prisma.emailVerificationToken.findUnique({
      where: { tokenHash: this.hash(token) },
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
    async forgotPassword(rawEmail: string) {
    const email = rawEmail.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({ where: { email } });

    if (user && user.status === 'ACTIVE') {
      // Only one active reset link per user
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

    // Same answer whether or not the email exists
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
        data: { passwordHash, emailVerified: true }, // they proved they own the inbox
      });
      await tx.passwordResetToken.deleteMany({ where: { userId: record.userId } });
      await tx.emailVerificationToken.deleteMany({ where: { userId: record.userId } });
    });

    return { reset: true };
  }

  async login(dto: LoginDto) {
    const id = dto.identifier.trim();
    const user = await this.prisma.user.findFirst({
      where: { OR: [{ email: id.toLowerCase() }, { phone: id }] },
      include: { roles: { include: { role: true } } },
    });

    if (!user || !(await bcrypt.compare(dto.password, user.passwordHash))) {
      throw new UnauthorizedException('Invalid credentials');
    }
    if (!user.emailVerified) {
      throw new ForbiddenException('Please verify your email before logging in.');
    }
    if (user.status !== 'ACTIVE') throw new UnauthorizedException('Account is not active');

    return this.issueToken(user);
  }

  private issueToken(user: UserWithRoles) {
    const roles = user.roles.map((r) => r.role.code);
    return {
      accessToken: this.jwt.sign({ sub: user.id, roles }),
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
}