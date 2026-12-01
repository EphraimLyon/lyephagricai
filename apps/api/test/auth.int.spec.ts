import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';
import { RoleCode } from '@lyeph/database';
import {
  TEST_PASSWORD,
  createTestPrisma,
  ensureRoles,
  makeServices,
  makeUser,
  resetDb,
  tokenFromLink,
} from './helpers';

const prisma = createTestPrisma();
let svc: ReturnType<typeof makeServices>;

const NEW_PASSWORD = 'NewPassw0rd!';

beforeAll(async () => {
  await ensureRoles(prisma);
});

beforeEach(async () => {
  await resetDb(prisma);
  svc = makeServices(prisma);
});

afterAll(async () => {
  await prisma.$disconnect();
});

const registerDto = (email: string) => ({
  firstName: 'Ada',
  lastName: 'Obi',
  email,
  password: TEST_PASSWORD,
  roles: [RoleCode.FARMER],
});

const loginAs = (user: { email: string | null }, password = TEST_PASSWORD) =>
  svc.auth.login({ identifier: user.email!, password });

const past = () => new Date(Date.now() - 60_000);

describe('registration and email verification', () => {
  it('creates an unverified account and emails a link', async () => {
    await svc.auth.register(registerDto('  ADA@Test.com '));

    const user = await prisma.user.findUniqueOrThrow({ where: { email: 'ada@test.com' } });
    expect(user.emailVerified).toBe(false);
    expect(svc.mail.verification).toHaveLength(1);
    expect(svc.mail.verification[0].to).toBe('ada@test.com');
  });

  it('stores only a hash of the verification token', async () => {
    await svc.auth.register(registerDto('ada@test.com'));
    const token = tokenFromLink(svc.mail.verification[0].link);

    const rows = await prisma.emailVerificationToken.findMany();
    expect(rows).toHaveLength(1);
    expect(rows[0].tokenHash).not.toBe(token);
    expect(rows[0].tokenHash).toHaveLength(64);
  });

  it('refuses a duplicate email, whatever the letter case', async () => {
    await svc.auth.register(registerDto('ada@test.com'));
    await expect(svc.auth.register(registerDto('ADA@test.com'))).rejects.toThrow(ConflictException);
  });

  it('blocks login until the email is verified', async () => {
    await svc.auth.register(registerDto('ada@test.com'));
    await expect(svc.auth.login({ identifier: 'ada@test.com', password: TEST_PASSWORD })).rejects.toThrow(
      ForbiddenException,
    );

    await svc.auth.verifyEmail(tokenFromLink(svc.mail.verification[0].link));

    const session = await svc.auth.login({ identifier: 'ada@test.com', password: TEST_PASSWORD });
    expect(session.accessToken).toBeTruthy();
  });

  it('accepts a verification link only once', async () => {
    await svc.auth.register(registerDto('ada@test.com'));
    const token = tokenFromLink(svc.mail.verification[0].link);

    await svc.auth.verifyEmail(token);
    await expect(svc.auth.verifyEmail(token)).rejects.toThrow(BadRequestException);
  });

  it('rejects an expired verification link', async () => {
    await svc.auth.register(registerDto('ada@test.com'));
    const token = tokenFromLink(svc.mail.verification[0].link);
    await prisma.emailVerificationToken.updateMany({ data: { expiresAt: past() } });

    await expect(svc.auth.verifyEmail(token)).rejects.toThrow(BadRequestException);
  });

  it('replaces the old link when a new one is requested', async () => {
    await svc.auth.register(registerDto('ada@test.com'));
    const oldToken = tokenFromLink(svc.mail.verification[0].link);

    await svc.auth.resendVerification('ada@test.com');
    expect(svc.mail.verification).toHaveLength(2);

    await expect(svc.auth.verifyEmail(oldToken)).rejects.toThrow(BadRequestException);
    await svc.auth.verifyEmail(tokenFromLink(svc.mail.verification[1].link));
  });

  it('gives the same answer for unknown emails and sends nothing', async () => {
    const known = await makeUser(prisma, { verified: false });
    const a = await svc.auth.resendVerification(known.email!);
    const b = await svc.auth.resendVerification('nobody@test.com');

    expect(a).toEqual(b);
    expect(svc.mail.verification).toHaveLength(1); // only the real, unverified account
  });

  it('sends nothing to an account that is already verified', async () => {
    const user = await makeUser(prisma, { verified: true });
    await svc.auth.resendVerification(user.email!);
    expect(svc.mail.verification).toHaveLength(0);
  });
});

describe('logging in', () => {
  it('rejects a wrong password and an unknown account the same way', async () => {
    const user = await makeUser(prisma);
    await expect(loginAs(user, 'wrong-password')).rejects.toThrow(UnauthorizedException);
    await expect(svc.auth.login({ identifier: 'nobody@test.com', password: TEST_PASSWORD })).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('refuses a suspended account', async () => {
    const user = await makeUser(prisma);
    await prisma.user.update({ where: { id: user.id }, data: { status: 'SUSPENDED' } });
    await expect(loginAs(user)).rejects.toThrow(UnauthorizedException);
  });

  it('accepts the phone number as the identifier', async () => {
    const user = await makeUser(prisma);
    const session = await svc.auth.login({ identifier: user.phone!, password: TEST_PASSWORD });
    expect(session.user.id).toBe(user.id);
  });

  it('returns the roles of the user', async () => {
    const user = await makeUser(prisma, { roles: [RoleCode.FARMER, RoleCode.BUYER] });
    const session = await loginAs(user);
    expect([...session.user.roles].sort()).toEqual([RoleCode.BUYER, RoleCode.FARMER]);
  });

  it('issues access tokens that last 15 minutes', async () => {
    const user = await makeUser(prisma);
    const session = await loginAs(user);
    const payload = svc.jwt.verify(session.accessToken);
    expect(payload.exp - payload.iat).toBe(15 * 60);
  });

  it('stores only a hash of the refresh token', async () => {
    const user = await makeUser(prisma);
    const session = await loginAs(user);
    const rows = await prisma.refreshToken.findMany();
    expect(rows).toHaveLength(1);
    expect(rows[0].tokenHash).not.toBe(session.refreshToken);
  });
});

describe('refresh tokens', () => {
  it('rotates: each refresh retires the old token and issues a new one', async () => {
    const user = await makeUser(prisma);
    const s1 = await loginAs(user);
    const s2 = await svc.auth.refresh(s1.refreshToken);

    expect(s2.refreshToken).not.toBe(s1.refreshToken);

    const rows = await prisma.refreshToken.findMany({ orderBy: { createdAt: 'asc' } });
    expect(rows).toHaveLength(2);
    expect(rows[0].familyId).toBe(rows[1].familyId);
    expect(rows[0].revokedAt).not.toBeNull();
    expect(rows[1].revokedAt).toBeNull();
  });

  it('refuses a token replaced a moment ago, without ending the session', async () => {
    const user = await makeUser(prisma);
    const s1 = await loginAs(user);
    const s2 = await svc.auth.refresh(s1.refreshToken);

    // Looks like two browser tabs refreshing together: refuse it, but keep the session.
    await expect(svc.auth.refresh(s1.refreshToken)).rejects.toThrow(UnauthorizedException);
    await expect(svc.auth.refresh(s2.refreshToken)).resolves.toBeTruthy();
  });

  it('ends the whole session when an old token is reused later (possible theft)', async () => {
    const user = await makeUser(prisma);
    const s1 = await loginAs(user);
    const s2 = await svc.auth.refresh(s1.refreshToken);

    await prisma.refreshToken.updateMany({
      where: { revokedAt: { not: null } },
      data: { revokedAt: past() },
    });

    await expect(svc.auth.refresh(s1.refreshToken)).rejects.toThrow(UnauthorizedException);
    await expect(svc.auth.refresh(s2.refreshToken)).rejects.toThrow(UnauthorizedException);
    expect(await prisma.refreshToken.count()).toBe(0);
  });

  it('lets only one of two simultaneous refreshes succeed', async () => {
    const user = await makeUser(prisma);
    const s1 = await loginAs(user);

    const results = await Promise.allSettled([
      svc.auth.refresh(s1.refreshToken),
      svc.auth.refresh(s1.refreshToken),
    ]);

    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
  });

  it('refuses an expired refresh token', async () => {
    const user = await makeUser(prisma);
    const s1 = await loginAs(user);
    await prisma.refreshToken.updateMany({ data: { expiresAt: past() } });

    await expect(svc.auth.refresh(s1.refreshToken)).rejects.toThrow(UnauthorizedException);
  });

  it('refuses a missing or made-up token', async () => {
    await expect(svc.auth.refresh(undefined)).rejects.toThrow(UnauthorizedException);
    await expect(svc.auth.refresh('not-a-real-token')).rejects.toThrow(UnauthorizedException);
  });

  it('refuses to refresh for a suspended account', async () => {
    const user = await makeUser(prisma);
    const s1 = await loginAs(user);
    await prisma.user.update({ where: { id: user.id }, data: { status: 'SUSPENDED' } });

    await expect(svc.auth.refresh(s1.refreshToken)).rejects.toThrow(UnauthorizedException);
  });
});

describe('logging out', () => {
  it('ends the session, including tokens already rotated', async () => {
    const user = await makeUser(prisma);
    const s1 = await loginAs(user);
    const s2 = await svc.auth.refresh(s1.refreshToken);

    await svc.auth.logout(s2.refreshToken);

    await expect(svc.auth.refresh(s2.refreshToken)).rejects.toThrow(UnauthorizedException);
    expect(await prisma.refreshToken.count()).toBe(0);
  });

  it('only ends that device, not the others', async () => {
    const user = await makeUser(prisma);
    const phone = await loginAs(user);
    const laptop = await loginAs(user);

    await svc.auth.logout(phone.refreshToken);

    await expect(svc.auth.refresh(laptop.refreshToken)).resolves.toBeTruthy();
  });

  it('does nothing for an unknown token', async () => {
    await expect(svc.auth.logout('not-a-real-token')).resolves.toBeUndefined();
    await expect(svc.auth.logout(undefined)).resolves.toBeUndefined();
  });

  it('logs out everywhere and invalidates access tokens straight away', async () => {
    const user = await makeUser(prisma);
    const phone = await loginAs(user);
    await loginAs(user);
    const payload = svc.jwt.verify(phone.accessToken);

    await expect(svc.strategy.validate(payload)).resolves.toMatchObject({ id: user.id });

    await svc.auth.logoutAll(user.id);

    expect(await prisma.refreshToken.count()).toBe(0);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).tokenVersion).toBe(1);
    await expect(svc.strategy.validate(payload)).rejects.toThrow(UnauthorizedException);
  });
});

describe('access token checks', () => {
  it('accepts a valid token', async () => {
    const user = await makeUser(prisma);
    const session = await loginAs(user);
    const result = await svc.strategy.validate(svc.jwt.verify(session.accessToken));
    expect(result.id).toBe(user.id);
  });

  it('rejects the token of a suspended account at once', async () => {
    const user = await makeUser(prisma);
    const session = await loginAs(user);
    const payload = svc.jwt.verify(session.accessToken);

    await prisma.user.update({ where: { id: user.id }, data: { status: 'SUSPENDED' } });

    await expect(svc.strategy.validate(payload)).rejects.toThrow(UnauthorizedException);
  });

  it('rejects the token of a deleted account', async () => {
    const user = await makeUser(prisma);
    const session = await loginAs(user);
    const payload = svc.jwt.verify(session.accessToken);

    await prisma.user.delete({ where: { id: user.id } });

    await expect(svc.strategy.validate(payload)).rejects.toThrow(UnauthorizedException);
  });
});

describe('changing the password', () => {
  it('refuses a wrong current password and leaves everything as it was', async () => {
    const user = await makeUser(prisma);
    await loginAs(user);

    await expect(svc.auth.changePassword(user.id, 'wrong-password', NEW_PASSWORD)).rejects.toThrow(
      BadRequestException,
    );

    expect(await prisma.refreshToken.count()).toBe(1);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).tokenVersion).toBe(0);
  });

  it('refuses the same password again', async () => {
    const user = await makeUser(prisma);
    await expect(svc.auth.changePassword(user.id, TEST_PASSWORD, TEST_PASSWORD)).rejects.toThrow(
      BadRequestException,
    );
  });

  it('signs out other devices but gives this one a fresh session', async () => {
    const user = await makeUser(prisma);
    const other = await loginAs(user);
    const otherPayload = svc.jwt.verify(other.accessToken);

    const fresh = await svc.auth.changePassword(user.id, TEST_PASSWORD, NEW_PASSWORD);

    // The other device is out, both its refresh token and its access token.
    await expect(svc.auth.refresh(other.refreshToken)).rejects.toThrow(UnauthorizedException);
    await expect(svc.strategy.validate(otherPayload)).rejects.toThrow(UnauthorizedException);

    // This device keeps working.
    await expect(svc.strategy.validate(svc.jwt.verify(fresh.accessToken))).resolves.toMatchObject({
      id: user.id,
    });
    await expect(svc.auth.refresh(fresh.refreshToken)).resolves.toBeTruthy();
  });

  it('switches to the new password for logging in', async () => {
    const user = await makeUser(prisma);
    await svc.auth.changePassword(user.id, TEST_PASSWORD, NEW_PASSWORD);

    await expect(loginAs(user, NEW_PASSWORD)).resolves.toBeTruthy();
    await expect(loginAs(user, TEST_PASSWORD)).rejects.toThrow(UnauthorizedException);
  });
});

describe('password reset', () => {
  it('emails a one-hour link and stores only a hash of it', async () => {
    const user = await makeUser(prisma);
    await svc.auth.forgotPassword(user.email!.toUpperCase());

    expect(svc.mail.reset).toHaveLength(1);
    expect(svc.mail.reset[0].to).toBe(user.email);

    const token = tokenFromLink(svc.mail.reset[0].link);
    const row = await prisma.passwordResetToken.findFirstOrThrow();
    expect(row.tokenHash).not.toBe(token);
    expect(row.expiresAt.getTime() - Date.now()).toBeLessThanOrEqual(60 * 60 * 1000);
    expect(row.expiresAt.getTime() - Date.now()).toBeGreaterThan(55 * 60 * 1000);
  });

  it('gives the same answer for unknown emails and sends nothing', async () => {
    const user = await makeUser(prisma);
    const real = await svc.auth.forgotPassword(user.email!);
    const unknown = await svc.auth.forgotPassword('nobody@test.com');

    expect(real).toEqual(unknown);
    expect(svc.mail.reset).toHaveLength(1);
  });

  it('sends nothing to a suspended account', async () => {
    const user = await makeUser(prisma);
    await prisma.user.update({ where: { id: user.id }, data: { status: 'SUSPENDED' } });

    await svc.auth.forgotPassword(user.email!);
    expect(svc.mail.reset).toHaveLength(0);
  });

  it('changes the password and ends every existing session', async () => {
    const user = await makeUser(prisma);
    const session = await loginAs(user);
    const payload = svc.jwt.verify(session.accessToken);

    await svc.auth.forgotPassword(user.email!);
    await svc.auth.resetPassword(tokenFromLink(svc.mail.reset[0].link), NEW_PASSWORD);

    await expect(loginAs(user, NEW_PASSWORD)).resolves.toBeTruthy();
    await expect(loginAs(user, TEST_PASSWORD)).rejects.toThrow(UnauthorizedException);
    await expect(svc.auth.refresh(session.refreshToken)).rejects.toThrow(UnauthorizedException);
    await expect(svc.strategy.validate(payload)).rejects.toThrow(UnauthorizedException);
  });

  it('marks the email as verified, since they proved they own it', async () => {
    const user = await makeUser(prisma, { verified: false });
    await svc.auth.forgotPassword(user.email!);
    await svc.auth.resetPassword(tokenFromLink(svc.mail.reset[0].link), NEW_PASSWORD);

    expect((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).emailVerified).toBe(true);
  });

  it('works only once', async () => {
    const user = await makeUser(prisma);
    await svc.auth.forgotPassword(user.email!);
    const token = tokenFromLink(svc.mail.reset[0].link);

    await svc.auth.resetPassword(token, NEW_PASSWORD);
    await expect(svc.auth.resetPassword(token, 'AnotherPassw0rd!')).rejects.toThrow(BadRequestException);
  });

  it('rejects an expired link', async () => {
    const user = await makeUser(prisma);
    await svc.auth.forgotPassword(user.email!);
    const token = tokenFromLink(svc.mail.reset[0].link);
    await prisma.passwordResetToken.updateMany({ data: { expiresAt: past() } });

    await expect(svc.auth.resetPassword(token, NEW_PASSWORD)).rejects.toThrow(BadRequestException);
  });

  it('lets only one of two simultaneous uses of the same link succeed', async () => {
    const user = await makeUser(prisma);
    await svc.auth.forgotPassword(user.email!);
    const token = tokenFromLink(svc.mail.reset[0].link);

    const results = await Promise.allSettled([
      svc.auth.resetPassword(token, 'FirstNewPassw0rd!'),
      svc.auth.resetPassword(token, 'SecondNewPassw0rd!'),
    ]);

    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
  });

  it('keeps only the newest link when another is requested', async () => {
    const user = await makeUser(prisma);
    await svc.auth.forgotPassword(user.email!);
    await svc.auth.forgotPassword(user.email!);
    const [first, second] = svc.mail.reset;

    await expect(svc.auth.resetPassword(tokenFromLink(first.link), NEW_PASSWORD)).rejects.toThrow(
      BadRequestException,
    );
    await expect(svc.auth.resetPassword(tokenFromLink(second.link), NEW_PASSWORD)).resolves.toBeTruthy();
  });
});