import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(config: ConfigService, private prisma: PrismaService) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      secretOrKey: config.getOrThrow<string>('JWT_SECRET'),
    });
  }

  // Runs on every protected request, so a suspended account or a changed
  // password takes effect immediately, not when the token expires.
  async validate(payload: { sub: string; roles: string[]; tv?: number }) {
    const user = await this.prisma.user.findUnique({
      where: { id: payload.sub },
      select: { status: true, tokenVersion: true },
    });

    if (!user || user.status !== 'ACTIVE' || user.tokenVersion !== (payload.tv ?? 0)) {
      throw new UnauthorizedException();
    }
    return { id: payload.sub, roles: payload.roles };
  }
}