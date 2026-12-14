import { UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { AuthService } from './auth.service';
import { PrismaService } from '../../prisma/prisma.service';
import { GamificationService } from '../gamification/gamification.service';
import { PresenceService } from '../presence/presence.service';
import { hashRefreshToken } from './refresh-token.util';

function makeConfigService(): ConfigService {
  const values: Record<string, unknown> = {
    JWT_ACCESS_SECRET: 'test-access-secret-with-at-least-32-chars',
    JWT_ACCESS_TTL: '15m',
    JWT_REFRESH_TTL_DAYS: 30,
  };
  return { get: (key: string) => values[key] } as unknown as ConfigService;
}

describe('AuthService.refresh', () => {
  let prisma: {
    db: {
      refreshToken: {
        findUnique: ReturnType<typeof vi.fn>;
        updateMany: ReturnType<typeof vi.fn>;
        update: ReturnType<typeof vi.fn>;
        create: ReturnType<typeof vi.fn>;
      };
      user: {
        findUnique: ReturnType<typeof vi.fn>;
        findUniqueOrThrow: ReturnType<typeof vi.fn>;
      };
    };
  };
  let jwtService: JwtService;
  let service: AuthService;

  const rawToken = 'a-raw-refresh-token';
  const user = { id: 'user_1', email: 'u@example.com' };

  beforeEach(() => {
    prisma = {
      db: {
        refreshToken: {
          findUnique: vi.fn(),
          updateMany: vi.fn(),
          update: vi.fn(),
          create: vi.fn().mockResolvedValue({ id: 'rt_new' }),
        },
        user: {
          findUnique: vi.fn().mockResolvedValue(user),
          findUniqueOrThrow: vi.fn().mockResolvedValue({
            ...user,
            fullName: 'Test User',
            avatarUrl: null,
            locale: 'vi',
            themePref: 'system',
            mascotCharacter: 'fox',
            createdAt: new Date(),
          }),
        },
      },
    };
    jwtService = new JwtService({});
    service = new AuthService(
      prisma as unknown as PrismaService,
      jwtService,
      makeConfigService() as never,
      { recordLogin: vi.fn() } as unknown as GamificationService,
      { recordLogin: vi.fn() } as unknown as PresenceService,
    );
  });

  it('rejects an unknown refresh token', async () => {
    prisma.db.refreshToken.findUnique.mockResolvedValue(null);

    await expect(service.refresh(rawToken)).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('revokes every active session when a revoked (already-rotated) token is reused', async () => {
    prisma.db.refreshToken.findUnique.mockResolvedValue({
      id: 'rt_1',
      userId: user.id,
      tokenHash: hashRefreshToken(rawToken),
      expiresAt: new Date(Date.now() + 100_000),
      revokedAt: new Date(),
    });

    await expect(service.refresh(rawToken)).rejects.toThrow(
      UnauthorizedException,
    );

    expect(prisma.db.refreshToken.updateMany).toHaveBeenCalledWith({
      where: { userId: user.id, revokedAt: null },
      data: { revokedAt: expect.any(Date) },
    });
  });

  it('rejects an expired refresh token', async () => {
    prisma.db.refreshToken.findUnique.mockResolvedValue({
      id: 'rt_1',
      userId: user.id,
      tokenHash: hashRefreshToken(rawToken),
      expiresAt: new Date(Date.now() - 1000),
      revokedAt: null,
    });

    await expect(service.refresh(rawToken)).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('rotates a valid token: issues a new session and revokes the old one', async () => {
    prisma.db.refreshToken.findUnique.mockResolvedValue({
      id: 'rt_1',
      userId: user.id,
      tokenHash: hashRefreshToken(rawToken),
      expiresAt: new Date(Date.now() + 100_000),
      revokedAt: null,
    });

    const result = await service.refresh(rawToken);

    expect(result.tokens.user.id).toBe(user.id);
    expect(prisma.db.refreshToken.update).toHaveBeenCalledWith({
      where: { id: 'rt_1' },
      data: { revokedAt: expect.any(Date), replacedByTokenId: 'rt_new' },
    });
  });

  it('keeps "remember me" off when it rotates a session token', async () => {
    prisma.db.refreshToken.findUnique.mockResolvedValue({
      id: 'rt_1',
      userId: user.id,
      tokenHash: hashRefreshToken(rawToken),
      expiresAt: new Date(Date.now() + 100_000),
      revokedAt: null,
      persistent: false,
    });

    const result = await service.refresh(rawToken);

    expect(result.refreshToken.persistent).toBe(false);
    expect(prisma.db.refreshToken.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ persistent: false }),
    });
  });
});

describe('AuthService.issueSession', () => {
  function serviceWith(create: ReturnType<typeof vi.fn>) {
    const prisma = {
      db: {
        refreshToken: { create },
        user: {
          findUniqueOrThrow: vi.fn().mockResolvedValue({
            id: 'u1',
            email: 'u@example.com',
            fullName: 'U',
            avatarUrl: null,
            locale: 'vi',
            themePref: 'system',
            mascotCharacter: 'fox',
            createdAt: new Date(),
          }),
        },
      },
    };
    return new AuthService(
      prisma as unknown as PrismaService,
      new JwtService({}),
      makeConfigService() as never,
      {} as GamificationService,
      {} as PresenceService,
    );
  }
  const hours = (d: Date) => (d.getTime() - Date.now()) / 3_600_000;

  it('remembers the sign-in for 30 days by default', async () => {
    const create = vi.fn().mockResolvedValue({ id: 'rt' });
    const { refreshToken } = await serviceWith(create).issueSession(
      'u1',
      'u@example.com',
    );
    expect(refreshToken.persistent).toBe(true);
    expect(hours(refreshToken.expiresAt)).toBeGreaterThan(30 * 24 - 1);
  });

  it('without "remember me" the session lapses after a day unused', async () => {
    const create = vi.fn().mockResolvedValue({ id: 'rt' });
    const { refreshToken } = await serviceWith(create).issueSession(
      'u1',
      'u@example.com',
      undefined,
      false,
    );
    expect(refreshToken.persistent).toBe(false);
    expect(hours(refreshToken.expiresAt)).toBeLessThanOrEqual(24);
    expect(create).toHaveBeenCalledWith({
      data: expect.objectContaining({ persistent: false }),
    });
  });
});
