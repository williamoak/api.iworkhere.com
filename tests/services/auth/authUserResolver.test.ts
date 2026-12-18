import { describe, test, expect, vi, beforeEach } from 'vitest';

/**
 * ------------------------------------------------------------
 * MOCKS — MUST APPEAR BEFORE IMPORTS
 * ------------------------------------------------------------
 */

vi.mock('@services/dbService', async () => {
  const { createDbServiceMock } = await import('../../helpers/dbMock');
  return createDbServiceMock();
});

vi.mock('@db/schema', () => ({
  users: {
    id: 'id',
    username: 'username',
    email: 'email',
    statusCode: 'status_code',
  },
  userApplications: {
    userId: 'user_id',
    applicationId: 'application_id',
    role: 'role',
    isEnabled: 'is_enabled',
  },
}));

/**
 * ------------------------------------------------------------
 * IMPORTS (AFTER MOCKS)
 * ------------------------------------------------------------
 */

import { db } from '@services/dbService';
import {
  resolveUserForApplication,
  resolveUserIdForApplication,
} from '@services/auth/authUserResolver';

/**
 * ------------------------------------------------------------
 * HELPERS
 * ------------------------------------------------------------
 */

function mockDbResult(rows: any[]) {
  (db.select as any).mockReturnValue({
    from: () => ({
      innerJoin: () => ({
        where: () => ({
          limit: () => Promise.resolve(rows),
        }),
      }),
    }),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
});

/**
 * ------------------------------------------------------------
 * TESTS
 * ------------------------------------------------------------
 */

describe('resolveUserForApplication', () => {
  const applicationId = 'app-id';

  test('throws if identifier is missing', async () => {
    await expect(
      resolveUserForApplication(undefined as any, applicationId),
    ).rejects.toMatchObject({
      code: 'INVALID_CREDENTIALS',
      httpStatus: 401,
    });
  });

  test.each(['', '   '])(
    'throws if identifier is blank: %j',
    async (identifier) => {
      await expect(
        resolveUserForApplication(identifier, applicationId),
      ).rejects.toMatchObject({
        code: 'INVALID_CREDENTIALS',
        httpStatus: 401,
      });
      expect(db.select).not.toHaveBeenCalled();
    },
  );

  test('throws if user is not found', async () => {
    mockDbResult([]);

    await expect(
      resolveUserForApplication('missing', applicationId),
    ).rejects.toMatchObject({
      code: 'INVALID_CREDENTIALS',
      httpStatus: 401,
    });
  });

  test('throws if user is disabled', async () => {
    mockDbResult([
      {
        userId: 'user-id',
        username: 'bill',
        email: 'bill@example.com',
        status: 'disabled',
        role: 'user',
        appEnabled: true,
      },
    ]);

    await expect(
      resolveUserForApplication('bill', applicationId),
    ).rejects.toMatchObject({
      code: 'USER_DISABLED',
      httpStatus: 403,
    });
  });

  test('requires email verification for pending users', async () => {
    mockDbResult([
      {
        userId: 'user-id',
        username: 'bill',
        email: 'bill@example.com',
        status: 'pending',
        role: 'user',
        appEnabled: true,
      },
    ]);

    await expect(
      resolveUserForApplication('bill', applicationId),
    ).rejects.toMatchObject({
      code: 'USER_NOT_VERIFIED',
      httpStatus: 403,
    });
  });

  test('throws if application access is disabled', async () => {
    mockDbResult([
      {
        userId: 'user-id',
        username: 'bill',
        email: 'bill@example.com',
        status: 'active',
        role: 'user',
        appEnabled: false,
      },
    ]);

    await expect(
      resolveUserForApplication('bill', applicationId),
    ).rejects.toMatchObject({
      code: 'INVALID_CREDENTIALS',
      httpStatus: 401,
    });
  });

  test('rejects an active user without an email address', async () => {
    mockDbResult([
      {
        userId: 'user-id',
        username: 'bill',
        email: null,
        status: 'active',
        role: 'user',
        appEnabled: true,
      },
    ]);

    await expect(
      resolveUserForApplication('bill', applicationId),
    ).rejects.toMatchObject({
      code: 'USER_EMAIL_MISSING',
      httpStatus: 500,
    });
  });

  test('resolves user by username', async () => {
    mockDbResult([
      {
        userId: 'user-id',
        username: 'bill',
        email: 'bill@example.com',
        status: 'active',
        role: 'owner',
        appEnabled: true,
      },
    ]);

    const result = await resolveUserForApplication('bill', applicationId);

    expect(result).toEqual({
      userId: 'user-id',
      username: 'bill',
      email: 'bill@example.com',
      role: 'owner',
    });
  });

  test('resolves user by email', async () => {
    mockDbResult([
      {
        userId: 'user-id',
        username: 'bill',
        email: 'bill@example.com',
        status: 'active',
        role: 'owner',
        appEnabled: true,
      },
    ]);

    const result = await resolveUserForApplication(
      'bill@example.com',
      applicationId,
    );

    expect(result).toEqual({
      userId: 'user-id',
      username: 'bill',
      email: 'bill@example.com',
      role: 'owner',
    });
  });

  describe('resolveUserIdForApplication', () => {
    const user = {
      userId: 'user-id',
      username: 'bill',
      email: 'bill@example.com',
      status: 'active',
      role: 'owner',
      appEnabled: true,
    };

    test('resolves an active user with application access', async () => {
      mockDbResult([user]);

      await expect(
        resolveUserIdForApplication('user-id', applicationId),
      ).resolves.toEqual({
        userId: 'user-id',
        username: 'bill',
        email: 'bill@example.com',
        role: 'owner',
      });
    });

    test.each([
      { rows: [] },
      { rows: [{ ...user, email: null }] },
      { rows: [{ ...user, status: 'pending' }] },
      { rows: [{ ...user, appEnabled: false }] },
    ])('rejects unauthorized user row: $rows', async ({ rows }) => {
      mockDbResult(rows);

      await expect(
        resolveUserIdForApplication('user-id', applicationId),
      ).rejects.toMatchObject({
        code: 'UNAUTHORIZED',
        httpStatus: 401,
      });
    });
  });
});
