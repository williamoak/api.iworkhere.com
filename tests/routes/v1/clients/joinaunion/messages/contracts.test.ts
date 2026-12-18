import { describe, expect, test, vi } from 'vitest';
import type { Request, Response } from 'express';

vi.mock('@services/dbService', () => ({
  db: { transaction: vi.fn(), select: vi.fn() },
}));
vi.mock('@helpers/config', () => ({
  clientSecretGet: vi.fn(() => '550e8400-e29b-41d4-a716-446655440000'),
}));
vi.mock('@middleware/joinaunion/messageEncryption', () => ({
  encryptMessage: vi.fn(),
  decryptMessage: vi.fn(),
}));
vi.mock('@middleware/joinaunion/messageAudit', () => ({
  appendMessageEvent: vi.fn(),
  assertMessageActor: (actor: { userId?: string; deviceId?: string }) => {
    if (!actor.userId && !actor.deviceId)
      throw new Error('MESSAGE_ACTOR_REQUIRED');
  },
  getMessageActor: (req: Request) => ({
    userId: req.auth?.userId,
    deviceId: undefined,
  }),
}));

import POST, {
  schema as postSchema,
} from '@routes/v1/clients/joinaunion/messages/POST';
import GET, {
  schema as getSchema,
} from '@routes/v1/clients/joinaunion/messages/GET';
import PUT, {
  schema as putSchema,
} from '@routes/v1/clients/joinaunion/messages/PUT';
import AUDIT_GET, {
  schema as auditSchema,
} from '@routes/v1/clients/joinaunion/messages/audit/GET';
import REASSIGN_POST, {
  schema as reassignSchema,
} from '@routes/v1/clients/joinaunion/messages/reassign/POST';

function responseMock() {
  const response = {
    statusCode: 200,
    body: undefined as unknown,
    status(code: number) {
      response.statusCode = code;
      return response;
    },
    json(body: unknown) {
      response.body = body;
      return response;
    },
  };
  return response as unknown as Response & {
    statusCode: number;
    body: unknown;
  };
}

function request(options: Partial<Request> = {}) {
  return {
    body: {},
    headers: {},
    query: {},
    ...options,
  } as Request;
}

describe('JoinaUnion message route contracts', () => {
  test('create, edit, view, reassignment, and audit require an actor or authenticated user', async () => {
    for (const handler of [POST, PUT, GET, REASSIGN_POST]) {
      const response = responseMock();
      await handler(request(), response);
      expect(response.statusCode).toBe(401);
      expect(response.body).toEqual({ error: 'UNAUTHORIZED' });
    }

    const response = responseMock();
    await AUDIT_GET(
      request({
        query: { conversationId: '550e8400-e29b-41d4-a716-446655440000' },
      }),
      response,
    );
    expect(response.statusCode).toBe(401);
    expect(response.body).toEqual({ error: 'UNAUTHORIZED' });
  });

  test('normal route schemas reject empty edits and malformed identifiers', () => {
    expect(postSchema.body.safeParse({ text: '' }).success).toBe(false);
    expect(
      putSchema.body.safeParse({ id: 'bad', text: 'updated' }).success,
    ).toBe(false);
    expect(getSchema.query.safeParse({ id: 'bad' }).success).toBe(false);
    expect(
      reassignSchema.body.safeParse({
        conversationId: 'bad',
        targetUserId: 'bad',
      }).success,
    ).toBe(false);
    expect(auditSchema.query.safeParse({ conversationId: 'bad' }).success).toBe(
      false,
    );
  });

  test('audit access fails closed when GetRBAC is unavailable or denies access', async () => {
    const original = (globalThis as typeof globalThis & { GetRBAC?: unknown })
      .GetRBAC;
    try {
      delete (globalThis as typeof globalThis & { GetRBAC?: unknown }).GetRBAC;
      const unavailable = responseMock();
      await AUDIT_GET(
        request({
          auth: { userId: '550e8400-e29b-41d4-a716-446655440000' },
          query: { conversationId: '550e8400-e29b-41d4-a716-446655440000' },
        }),
        unavailable,
      );
      expect(unavailable.statusCode).toBe(403);

      (globalThis as typeof globalThis & { GetRBAC?: unknown }).GetRBAC = vi.fn(
        () => false,
      );
      const denied = responseMock();
      await AUDIT_GET(
        request({
          auth: { userId: '550e8400-e29b-41d4-a716-446655440000' },
          query: { conversationId: '550e8400-e29b-41d4-a716-446655440000' },
        }),
        denied,
      );
      expect(denied.statusCode).toBe(403);
    } finally {
      if (original === undefined)
        delete (globalThis as typeof globalThis & { GetRBAC?: unknown })
          .GetRBAC;
      else
        (globalThis as typeof globalThis & { GetRBAC?: unknown }).GetRBAC =
          original;
    }
  });
});
