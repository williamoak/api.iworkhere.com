import { describe, test, expect, vi, beforeEach } from 'vitest';

/**
 * ------------------------------------------------------------
 * MOCKS — MUST APPEAR BEFORE IMPORTS
 * ------------------------------------------------------------
 */

vi.mock('crypto', () => ({
  default: {
    randomBytes: vi.fn(() => ({
      toString: () => 'raw-token',
    })),
    createHash: vi.fn(() => ({
      update: () => ({
        digest: () => 'hashed-token',
      }),
    })),
  },
}));

vi.mock('@helpers/config', () => ({
  configGet: vi.fn((key: string) => {
    if (key === 'DEBUG') return 'true';
    if (key === 'ACCESS_TOKEN_TTL_SECONDS') return '900';
    if (key === 'REFRESH_TOKEN_TTL_SECONDS') return '3600';
    return undefined;
  }),
  configGetNumber: vi.fn((key: string) => {
    if (key === 'ACCESS_TOKEN_TTL_SECONDS') return 900;
    if (key === 'REFRESH_TOKEN_TTL_SECONDS') return 3600;
    throw new Error('Unexpected key');
  }),
  config: {
    DEBUG: 'true',
  },
}));

vi.mock('@services/dbService', async () => {
  const { createDbServiceMock } = await import('../../helpers/dbMock');
  return createDbServiceMock();
});

vi.mock('@db/schema', () => ({
  authTokens: {
    id: 'id',
    userId: 'user_id',
    applicationId: 'application_id',
    tokenType: 'token_type',
    tokenHash: 'token_hash',
    expiresAt: 'expires_at',
    revokedAt: 'revoked_at',
    replacedByTokenId: 'replaced_by_token_id',
  },
}));

vi.mock('@cache/cacheStore', () => ({
  cacheStore: {
    del: vi.fn().mockResolvedValue(undefined),
  },
}));

vi.mock('@middleware/tenantResolver', () => ({
  clearTenantCache: vi.fn(),
}));

/**
 * ------------------------------------------------------------
 * IMPORTS (AFTER MOCKS)
 * ------------------------------------------------------------
 */

import { db } from '@services/dbService';
import {
  issueLoginTokens,
  refreshTokens,
  revokeToken,
  revokeUserTokens,
} from '@services/auth/tokenService';
import { cacheStore } from '@cache/cacheStore';
import { clearTenantCache } from '@middleware/tenantResolver';

/**
 * ------------------------------------------------------------
 * HELPERS
 * ------------------------------------------------------------
 */

beforeEach(() => {
  vi.clearAllMocks();
});

/**
 * ------------------------------------------------------------
 * TESTS
 * ------------------------------------------------------------
 */

describe('tokenService', () => {
  const userId = 'user-id';
  const applicationId = 'app-id';

  describe('issueLoginTokens', () => {
    test('issues access and refresh tokens', async () => {
      (db.insert as any).mockReturnValue({
        values: () => Promise.resolve(),
      });

      const result = await issueLoginTokens(userId, applicationId);

      expect(result.access.token).toBe('raw-token');
      expect(result.refresh.token).toBe('raw-token');

      expect(db.insert).toHaveBeenCalledOnce();
    });
  });

  describe('refreshTokens', () => {
    test('throws if refresh token is invalid', async () => {
      await expect(refreshTokens(undefined as any)).rejects.toMatchObject({
        code: 'INVALID_TOKEN',
        httpStatus: 401,
      });
    });

    test('throws if refresh token is empty', async () => {
      await expect(refreshTokens('')).rejects.toMatchObject({
        code: 'INVALID_TOKEN',
        httpStatus: 401,
      });
    });

    test('throws if refresh token is not found', async () => {
      (db.select as any).mockReturnValueOnce({
        from: () => ({
          where: () => ({
            limit: () => Promise.resolve([]),
          }),
        }),
      });

      await expect(refreshTokens('missing-token')).rejects.toMatchObject({
        code: 'INVALID_TOKEN',
        httpStatus: 401,
      });
    });

    test('rotates refresh token and issues new tokens', async () => {
      (db.select as any).mockReturnValueOnce({
        from: () => ({
          where: () => ({
            limit: () =>
              Promise.resolve([
                {
                  id: 'old-token-id',
                  userId,
                  applicationId,
                  tokenHash: 'old-token-hash',
                },
              ]),
          }),
        }),
      });
      (db.transaction as any).mockImplementation(async (fn: any) => {
        await fn({
          update: () => ({
            set: () => ({
              where: () => Promise.resolve(),
            }),
          }),
          insert: () => ({
            values: () => ({
              returning: () => Promise.resolve([{ id: 'new-refresh-id' }]),
            }),
          }),
        });
      });

      const result = await refreshTokens('old-refresh');

      expect(result.access.token).toBe('raw-token');
      expect(result.refresh.token).toBe('raw-token');
      expect(cacheStore.del).toHaveBeenCalledWith('auth:token:old-token-hash');
    });
  });

  describe('revokeToken', () => {
    test('ignores invalid input', async () => {
      await expect(revokeToken(undefined as any)).resolves.toBeUndefined();
    });

    test('revokes matching token', async () => {
      (db.update as any).mockReturnValue({
        set: () => ({
          where: () => Promise.resolve(),
        }),
      });

      await expect(revokeToken('some-token')).resolves.toBeUndefined();

      expect(db.update).toHaveBeenCalledOnce();
      expect(cacheStore.del).toHaveBeenCalledWith('auth:token:hashed-token');
      expect(clearTenantCache).toHaveBeenCalledOnce();
    });
  });

  describe('revokeUserTokens', () => {
    test('revokes active tokens and clears each token cache entry', async () => {
      (db.select as any).mockReturnValueOnce({
        from: () => ({
          where: () =>
            Promise.resolve([
              { tokenHash: 'access-hash' },
              { tokenHash: 'refresh-hash' },
            ]),
        }),
      });
      (db.update as any).mockReturnValue({
        set: () => ({
          where: () => Promise.resolve(),
        }),
      });

      await revokeUserTokens(userId);

      expect(db.update).toHaveBeenCalledOnce();
      expect(cacheStore.del).toHaveBeenCalledWith('auth:token:access-hash');
      expect(cacheStore.del).toHaveBeenCalledWith('auth:token:refresh-hash');
      expect(clearTenantCache).toHaveBeenCalledOnce();
    });

    test('does nothing when the user has no active tokens', async () => {
      (db.select as any).mockReturnValueOnce({
        from: () => ({
          where: () => Promise.resolve([]),
        }),
      });

      await revokeUserTokens(userId);

      expect(db.update).not.toHaveBeenCalled();
      expect(cacheStore.del).not.toHaveBeenCalled();
      expect(clearTenantCache).not.toHaveBeenCalled();
    });
  });
});
