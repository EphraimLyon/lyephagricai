import { BadRequestException, ConflictException, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import { Prisma, RoleCode } from '@lyeph/database';
import { PrismaService } from '../prisma/prisma.service';
import { LoginDto, RegisterDto } from './dto';

type UserWithRoles = Prisma.UserGetPayload<{ include: { roles: { include: { role: true } } } }>;

@Injectable()
export class AuthService {
  constructor(private prisma: PrismaService, private jwt: JwtService) {}

  async register(dto: RegisterDto) {
    if (!dto.email && !dto.phone) {
      throw new BadRequestException('Provide an email or a phone number');
    }
    const roles = dto.roles.filter((r) => r !== RoleCode.ADMIN);
    if (!roles.length) throw new BadRequestException('Select at least one role');

    const conditions: Prisma.UserWhereInput[] = [];
    if (dto.email) conditions.push({ email: dto.email });
    if (dto.phone) conditions.push({ phone: dto.phone });
    const exists = await this.prisma.user.findFirst({ where: { OR: conditions } });
    if (exists) throw new ConflictException('Email or phone already registered');

    const user = await this.prisma.user.create({
      data: {
        firstName: dto.firstName,
        lastName: dto.lastName,
        email: dto.email,
        phone: dto.phone,
        passwordHash: await bcrypt.hash(dto.password, 12),
        roles: { create: roles.map((code) => ({ role: { connect: { code } } })) },
      },
      include: { roles: { include: { role: true } } },
    });
    return this.issueToken(user);
  }

  async login(dto: LoginDto) {
    const user = await this.prisma.user.findFirst({
      where: { OR: [{ email: dto.identifier }, { phone: dto.identifier }] },
      include: { roles: { include: { role: true } } },
    });
    if (!user || !(await bcrypt.compare(dto.password, user.passwordHash))) {
      throw new UnauthorizedException('Invalid credentials');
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
