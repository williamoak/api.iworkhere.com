import { describe, expect, test, vi } from 'vitest';
import type { Request, Response } from 'express';

const ids = {
  actor: '550e8400-e29b-41d4-a716-446655440000',
  recipient: '550e8400-e29b-41d4-a716-446655440001',
  target: '550e8400-e29b-41d4-a716-446655440002',
  conversation: '550e8400-e29b-41d4-a716-446655440003',
  message: '550e8400-e29b-41d4-a716-446655440004',
  event: '550e8400-e29b-41d4-a716-446655440005',
};

const mocks = vi.hoisted(() => ({
  selectResults: [] as unknown[][],
  insertResults: [] as unknown[][],
  db: {} as Record<string, any>,
  appendMessageEvent: vi.fn(),
  encryptMessage: vi.fn(),
  decryptMessage: vi.fn(),
  clientSecretGet: vi.fn(),
}));

function builder(result: unknown[] = []) {
  const chain: Record<string, any> = {};
  for (const method of [
    'values',
    'from',
    'where',
    'orderBy',
    'limit',
    'onConflictDoNothing',
  ]) {
    chain[method] = vi.fn(() => chain);
  }
  chain.returning = vi.fn(() =>
    Promise.resolve(mocks.insertResults.shift() ?? []),
  );
  chain.then = (resolve: (value: unknown) => unknown) =>
    Promise.resolve(resolve(result));
  return chain;
}

function resetDb(
  selectResults: unknown[][] = [],
  insertResults: unknown[][] = [],
) {
  mocks.selectResults = [...selectResults];
  mocks.insertResults = [...insertResults];
  mocks.db.select = vi.fn(() => builder(mocks.selectResults.shift() ?? []));
  mocks.db.insert = vi.fn(() => builder());
  mocks.db.transaction = vi.fn((callback: (tx: typeof mocks.db) => unknown) =>
    callback(mocks.db),
  );
}

vi.mock('@services/dbService', () => ({ db: mocks.db }));
vi.mock('drizzle-orm', async (importOriginal) => ({
  ...(await importOriginal<typeof import('drizzle-orm')>()),
  exists: vi.fn(() => ({})),
}));
vi.mock('@db/schema', () => {
  const column = (name: string) => ({ name });
  const table = (names: string[]) =>
    Object.fromEntries(names.map((name) => [name, column(name)]));
  return {
    archivedMessages: table(['id']),
    conversationParticipants: table([
      'id',
      'conversationId',
      'userId',
      'deviceId',
    ]),
    conversations: table(['id', 'rbacId', 'createdAt']),
    messageConversationEvents: table([
      'id',
      'messageId',
      'messageIndex',
      'action',
      'actorUserId',
      'actorDeviceId',
      'targetUserId',
      'encryptedText',
      'encryptionIv',
      'encryptionTag',
      'createdAt',
    ]),
    messages: table(['id', 'conversationId', 'createdAt', 'editedAt']),
    users: table(['id']),
  };
});
vi.mock('@helpers/config', () => ({ clientSecretGet: mocks.clientSecretGet }));
vi.mock('@middleware/joinaunion/messageEncryption', () => ({
  encryptMessage: mocks.encryptMessage,
  decryptMessage: mocks.decryptMessage,
}));
vi.mock('@middleware/joinaunion/messageAudit', () => ({
  appendMessageEvent: mocks.appendMessageEvent,
  assertMessageActor: (actor: { userId?: string; deviceId?: string }) => {
    if (!actor.userId && !actor.deviceId)
      throw new Error('MESSAGE_ACTOR_REQUIRED');
  },
  getMessageActor: (req: Request) => ({
    userId: req.auth?.userId,
    deviceId:
      typeof req.headers['x-device-id'] === 'string'
        ? req.headers['x-device-id']
        : undefined,
  }),
}));

import POST from '@routes/v1/clients/joinaunion/messages/POST';
import GET from '@routes/v1/clients/joinaunion/messages/GET';
import PUT from '@routes/v1/clients/joinaunion/messages/PUT';
import AUDIT_GET from '@routes/v1/clients/joinaunion/messages/audit/GET';
import REASSIGN_POST from '@routes/v1/clients/joinaunion/messages/reassign/POST';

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
  return response as unknown as Response & { statusCode: number; body: any };
}

function request(options: Partial<Request> = {}) {
  return {
    body: {},
    headers: {},
    query: {},
    ...options,
  } as Request;
}

const encrypted = {
  encryptedText: 'ciphertext',
  encryptionIv: 'iv',
  encryptionTag: 'tag',
};

describe('JoinaUnion message workflows', () => {
  test('creates a new conversation, participants, message, and create event', async () => {
    const createdAt = new Date('2026-01-01T10:00:00.000Z');
    mocks.clientSecretGet.mockReturnValue(ids.recipient);
    mocks.encryptMessage.mockReturnValue(encrypted);
    mocks.appendMessageEvent.mockResolvedValue({
      id: ids.event,
      messageIndex: 1,
    });
    resetDb(
      [],
      [
        [{ id: ids.conversation }],
        [
          {
            id: ids.message,
            conversationId: ids.conversation,
            createdAt,
            editedAt: null,
          },
        ],
      ],
    );

    const response = responseMock();
    await POST(
      request({
        auth: { userId: ids.actor },
        body: { text: 'Question' },
      }),
      response,
    );

    expect(response.statusCode).toBe(201);
    expect(response.body).toMatchObject({
      id: ids.message,
      conversationId: ids.conversation,
      text: 'Question',
      createdAt,
    });
    expect(mocks.appendMessageEvent).toHaveBeenCalledWith(
      mocks.db,
      ids.message,
      'create',
      { userId: ids.actor, deviceId: undefined },
      encrypted,
    );
  });

  test('returns service unavailable when the default recipient secret is invalid', async () => {
    mocks.clientSecretGet.mockReturnValue('not-a-uuid');
    mocks.encryptMessage.mockReturnValue(encrypted);
    resetDb();

    const response = responseMock();
    await POST(
      request({ auth: { userId: ids.actor }, body: { text: 'Question' } }),
      response,
    );

    expect(response.statusCode).toBe(503);
    expect(response.body).toEqual({
      error: 'DEFAULT_RECIPIENT_NOT_CONFIGURED',
    });
    expect(mocks.db.transaction).not.toHaveBeenCalled();
  });

  test('joins an existing conversation only when the actor is a member', async () => {
    mocks.clientSecretGet.mockReturnValue(ids.recipient);
    mocks.encryptMessage.mockReturnValue(encrypted);
    resetDb([[{ id: ids.conversation }], []]);

    const response = responseMock();
    await POST(
      request({
        auth: { userId: ids.actor },
        body: { conversationId: ids.conversation, text: 'Reply' },
      }),
      response,
    );

    expect(response.statusCode).toBe(403);
    expect(response.body).toEqual({ error: 'FORBIDDEN' });
  });

  test('returns not found when joining an unknown conversation', async () => {
    mocks.clientSecretGet.mockReturnValue(ids.recipient);
    mocks.encryptMessage.mockReturnValue(encrypted);
    resetDb([[]]);

    const response = responseMock();
    await POST(
      request({
        auth: { userId: ids.actor },
        body: { conversationId: ids.conversation, text: 'Reply' },
      }),
      response,
    );

    expect(response.statusCode).toBe(404);
    expect(response.body).toEqual({ error: 'CONVERSATION_NOT_FOUND' });
  });

  test('edits by appending an event and returns the decrypted revision', async () => {
    const createdAt = new Date('2026-01-02T10:00:00.000Z');
    const editedAt = new Date('2026-01-02T10:01:00.000Z');
    mocks.encryptMessage.mockReturnValue(encrypted);
    mocks.decryptMessage.mockReturnValue('Updated');
    mocks.appendMessageEvent.mockResolvedValue({ createdAt: editedAt });
    resetDb([[{ id: ids.message, createdAt, editedAt: null }]]);

    const response = responseMock();
    await PUT(
      request({
        auth: { userId: ids.actor },
        body: { id: ids.message, text: 'Updated' },
      }),
      response,
    );

    expect(response.statusCode).toBe(200);
    expect(response.body).toEqual({
      id: ids.message,
      text: 'Updated',
      createdAt,
      editedAt,
    });
    expect(mocks.appendMessageEvent).toHaveBeenCalledWith(
      mocks.db,
      ids.message,
      'edit',
      { userId: ids.actor, deviceId: undefined },
      encrypted,
    );
  });

  test('returns not found when editing an unknown message', async () => {
    mocks.encryptMessage.mockReturnValue(encrypted);
    resetDb([[]]);

    const response = responseMock();
    await PUT(
      request({
        auth: { userId: ids.actor },
        body: { id: ids.message, text: 'Updated' },
      }),
      response,
    );

    expect(response.statusCode).toBe(404);
    expect(response.body).toEqual({ error: 'NOT_FOUND' });
  });

  test('reads a member message, decrypts the latest revision, and records a view', async () => {
    const createdAt = new Date('2026-01-03T10:00:00.000Z');
    mocks.decryptMessage.mockReturnValue('Current text');
    mocks.appendMessageEvent.mockResolvedValue({ id: ids.event });
    resetDb([
      [{ id: 'membership' }],
      [],
      [{ id: ids.message, conversationId: ids.conversation, createdAt }],
      [{ id: 'membership' }],
      [
        {
          action: 'edit',
          encryptedText: encrypted.encryptedText,
          encryptionIv: encrypted.encryptionIv,
          encryptionTag: encrypted.encryptionTag,
          actorUserId: ids.actor,
          actorDeviceId: null,
        },
      ],
    ]);

    const response = responseMock();
    await GET(
      request({
        auth: { userId: ids.actor },
        query: { conversationId: ids.conversation },
      }),
      response,
    );

    expect(response.statusCode).toBe(200);
    expect(response.body).toEqual([
      {
        text: 'Current text',
        createdAt,
        actorUserId: ids.actor,
        actorDeviceId: null,
      },
    ]);
    expect(mocks.appendMessageEvent).toHaveBeenCalledWith(
      mocks.db,
      ids.message,
      'view',
      { userId: ids.actor, deviceId: undefined },
    );
  });

  test('forbids an explicit single-message lookup outside the actor conversation', async () => {
    resetDb([[], [{ id: ids.message, conversationId: ids.conversation }], []]);

    const response = responseMock();
    await GET(
      request({
        auth: { userId: ids.actor },
        query: { id: ids.message },
      }),
      response,
    );

    expect(response.statusCode).toBe(403);
    expect(response.body).toEqual({ error: 'FORBIDDEN' });
  });

  test('returns a null single-message result when no message matches', async () => {
    resetDb([[]]);

    const response = responseMock();
    await GET(
      request({
        auth: { userId: ids.actor },
        query: { id: ids.message },
      }),
      response,
    );

    expect(response.statusCode).toBe(200);
    expect(response.body).toBeNull();
  });

  test('returns an error when the latest revision has no encrypted payload', async () => {
    resetDb([
      [],
      [{ id: ids.message, conversationId: ids.conversation }],
      [{ id: 'membership' }],
      [{}],
    ]);

    await expect(
      GET(
        request({
          auth: { userId: ids.actor },
          query: {},
        }),
        responseMock(),
      ),
    ).rejects.toThrow(`MESSAGE_AUDIT_PAYLOAD_MISSING:${ids.message}`);
  });

  test('returns the complete decrypted audit history in timestamp order', async () => {
    const first = new Date('2026-01-04T10:00:00.000Z');
    const second = new Date('2026-01-04T10:01:00.000Z');
    const third = new Date('2026-01-04T10:02:00.000Z');
    mocks.decryptMessage
      .mockReturnValueOnce('Edited')
      .mockReturnValueOnce('Original');
    resetDb([
      [{ id: ids.conversation, rbacId: null, createdAt: first }],
      [{ id: 'participant', userId: ids.actor, deviceId: null }],
      [{ id: ids.message, createdAt: first }],
      [
        {
          id: 'edit-event',
          messageIndex: 2,
          action: 'edit',
          actorUserId: ids.actor,
          actorDeviceId: null,
          targetUserId: null,
          encryptedText: 'edit',
          encryptionIv: 'iv',
          encryptionTag: 'tag',
          createdAt: second,
        },
        {
          id: 'create-event',
          messageIndex: 1,
          action: 'create',
          actorUserId: ids.actor,
          actorDeviceId: null,
          targetUserId: null,
          encryptedText: 'create',
          encryptionIv: 'iv',
          encryptionTag: 'tag',
          createdAt: first,
        },
        {
          id: 'view-event',
          messageIndex: 3,
          action: 'view',
          actorUserId: ids.recipient,
          actorDeviceId: null,
          targetUserId: null,
          createdAt: third,
        },
      ],
    ]);
    (globalThis as typeof globalThis & { GetRBAC?: unknown }).GetRBAC = vi.fn(
      () => true,
    );

    const response = responseMock();
    await AUDIT_GET(
      request({
        auth: { userId: ids.actor },
        query: { conversationId: ids.conversation },
      }),
      response,
    );

    expect(response.statusCode).toBe(200);
    expect(response.body.events.map((event: any) => event.action)).toEqual([
      'create',
      'edit',
      'view',
    ]);
    expect(response.body.events.map((event: any) => event.text)).toEqual([
      'Original',
      'Edited',
      null,
    ]);
    delete (globalThis as typeof globalThis & { GetRBAC?: unknown }).GetRBAC;
  });

  test('returns not found for an authorized audit request with no conversation', async () => {
    resetDb([[]]);
    (globalThis as typeof globalThis & { GetRBAC?: unknown }).GetRBAC = vi.fn(
      () => true,
    );

    const response = responseMock();
    await AUDIT_GET(
      request({
        auth: { userId: ids.actor },
        query: { conversationId: ids.conversation },
      }),
      response,
    );

    expect(response.statusCode).toBe(404);
    expect(response.body).toEqual({ error: 'CONVERSATION_NOT_FOUND' });
    delete (globalThis as typeof globalThis & { GetRBAC?: unknown }).GetRBAC;
  });

  test('denies an audit request when RBAC does not grant access', async () => {
    (globalThis as typeof globalThis & { GetRBAC?: unknown }).GetRBAC = vi.fn(
      () => false,
    );

    const response = responseMock();
    await AUDIT_GET(
      request({
        auth: { userId: ids.actor },
        query: { conversationId: ids.conversation },
      }),
      response,
    );

    expect(response.statusCode).toBe(403);
    expect(response.body).toEqual({ error: 'FORBIDDEN' });
    delete (globalThis as typeof globalThis & { GetRBAC?: unknown }).GetRBAC;
  });

  test('fails closed when the audit RBAC check throws', async () => {
    (globalThis as typeof globalThis & { GetRBAC?: unknown }).GetRBAC = vi.fn(
      () => {
        throw new Error('RBAC unavailable');
      },
    );

    const response = responseMock();
    await AUDIT_GET(
      request({
        auth: { userId: ids.actor },
        query: { conversationId: ids.conversation },
      }),
      response,
    );

    expect(response.statusCode).toBe(403);
    expect(response.body).toEqual({ error: 'FORBIDDEN' });
    delete (globalThis as typeof globalThis & { GetRBAC?: unknown }).GetRBAC;
  });

  test('rejects an audit event with a missing encrypted payload', async () => {
    (globalThis as typeof globalThis & { GetRBAC?: unknown }).GetRBAC = vi.fn(
      () => true,
    );
    const createdAt = new Date('2026-01-01T10:00:00.000Z');
    const eventAt = new Date('2026-01-01T10:01:00.000Z');
    resetDb([
      [{ id: ids.conversation, rbacId: null, createdAt }],
      [],
      [{ id: ids.message, createdAt }],
      [
        {
          id: ids.event,
          messageIndex: 1,
          action: 'edit',
          actorUserId: ids.actor,
          actorDeviceId: null,
          targetUserId: null,
          encryptedText: null,
          encryptionIv: null,
          encryptionTag: null,
          createdAt: eventAt,
        },
      ],
    ]);

    const response = responseMock();
    await AUDIT_GET(
      request({
        auth: { userId: ids.actor },
        query: { conversationId: ids.conversation },
      }),
      response,
    );

    expect(response.statusCode).toBe(500);
    expect(response.body).toEqual({
      error: 'MESSAGE_AUDIT_PAYLOAD_MISSING',
      messageId: ids.message,
    });
    delete (globalThis as typeof globalThis & { GetRBAC?: unknown }).GetRBAC;
  });

  test('reassigns as the default recipient and records the target', async () => {
    mocks.clientSecretGet.mockReturnValue(ids.recipient);
    mocks.appendMessageEvent.mockResolvedValue({ id: ids.event });
    resetDb([
      [{ id: ids.conversation }],
      [{ id: 'membership' }],
      [{ id: ids.target }],
      [{ id: ids.message }],
    ]);

    const response = responseMock();
    await REASSIGN_POST(
      request({
        auth: { userId: ids.recipient },
        body: { conversationId: ids.conversation, targetUserId: ids.target },
      }),
      response,
    );

    expect(response.statusCode).toBe(201);
    expect(response.body).toEqual({
      conversationId: ids.conversation,
      targetUserId: ids.target,
      eventId: ids.event,
    });
    expect(mocks.appendMessageEvent).toHaveBeenCalledWith(
      mocks.db,
      ids.message,
      'reassign',
      { userId: ids.recipient, deviceId: undefined },
      undefined,
      ids.target,
    );
  });

  test('allows an RBAC-authorized reassignment without membership', async () => {
    mocks.clientSecretGet.mockReturnValue(ids.recipient);
    mocks.appendMessageEvent.mockResolvedValue({ id: ids.event });
    resetDb([
      [{ id: ids.conversation }],
      [{ id: ids.target }],
      [{ id: ids.message }],
    ]);
    (globalThis as typeof globalThis & { GetRBAC?: unknown }).GetRBAC = vi.fn(
      () => true,
    );

    const response = responseMock();
    await REASSIGN_POST(
      request({
        auth: { userId: ids.actor },
        body: { conversationId: ids.conversation, targetUserId: ids.target },
      }),
      response,
    );

    expect(response.statusCode).toBe(201);
    expect(
      (globalThis as typeof globalThis & { GetRBAC: ReturnType<typeof vi.fn> })
        .GetRBAC,
    ).toHaveBeenCalledWith(ids.actor, 'CAN_REASSIGN');
    delete (globalThis as typeof globalThis & { GetRBAC?: unknown }).GetRBAC;
  });

  test('rejects reassignment to the configured default recipient', async () => {
    mocks.clientSecretGet.mockReturnValue(ids.recipient);
    resetDb();

    const response = responseMock();
    await REASSIGN_POST(
      request({
        auth: { userId: ids.recipient },
        body: { conversationId: ids.conversation, targetUserId: ids.recipient },
      }),
      response,
    );

    expect(response.statusCode).toBe(400);
    expect(response.body).toEqual({ error: 'TARGET_ALREADY_ASSIGNED' });
  });

  test('returns unavailable when the default recipient secret is missing', async () => {
    mocks.clientSecretGet.mockImplementation(() => {
      throw new Error('missing secret');
    });
    resetDb();

    const response = responseMock();
    await REASSIGN_POST(
      request({
        auth: { userId: ids.actor },
        body: { conversationId: ids.conversation, targetUserId: ids.target },
      }),
      response,
    );

    expect(response.statusCode).toBe(503);
    expect(response.body).toEqual({
      error: 'DEFAULT_RECIPIENT_NOT_CONFIGURED',
    });
  });

  test('denies a non-recipient when RBAC is unavailable or fails', async () => {
    mocks.clientSecretGet.mockReturnValue(ids.recipient);
    (globalThis as typeof globalThis & { GetRBAC?: unknown }).GetRBAC = vi.fn(
      () => {
        throw new Error('RBAC unavailable');
      },
    );
    resetDb();

    const response = responseMock();
    await REASSIGN_POST(
      request({
        auth: { userId: ids.actor },
        body: { conversationId: ids.conversation, targetUserId: ids.target },
      }),
      response,
    );

    expect(response.statusCode).toBe(403);
    expect(response.body).toEqual({ error: 'FORBIDDEN' });
    delete (globalThis as typeof globalThis & { GetRBAC?: unknown }).GetRBAC;
  });

  test('requires default-recipient membership when RBAC does not authorize', async () => {
    mocks.clientSecretGet.mockReturnValue(ids.recipient);
    resetDb([[{ id: ids.conversation }], []]);

    const response = responseMock();
    await REASSIGN_POST(
      request({
        auth: { userId: ids.recipient },
        body: { conversationId: ids.conversation, targetUserId: ids.target },
      }),
      response,
    );

    expect(response.statusCode).toBe(403);
    expect(response.body).toEqual({ error: 'FORBIDDEN' });
  });

  test('returns bad request when the conversation has no messages', async () => {
    mocks.clientSecretGet.mockReturnValue(ids.recipient);
    resetDb([
      [{ id: ids.conversation }],
      [{ id: 'membership' }],
      [{ id: ids.target }],
      [],
    ]);

    const response = responseMock();
    await REASSIGN_POST(
      request({
        auth: { userId: ids.recipient },
        body: { conversationId: ids.conversation, targetUserId: ids.target },
      }),
      response,
    );

    expect(response.statusCode).toBe(400);
    expect(response.body).toEqual({ error: 'CONVERSATION_EMPTY' });
  });

  test('maps reassignment domain errors to endpoint responses', async () => {
    mocks.clientSecretGet.mockReturnValue(ids.recipient);
    resetDb([[]]);
    let response = responseMock();
    await REASSIGN_POST(
      request({
        auth: { userId: ids.recipient },
        body: { conversationId: ids.conversation, targetUserId: ids.target },
      }),
      response,
    );
    expect(response.statusCode).toBe(404);
    expect(response.body).toEqual({ error: 'CONVERSATION_NOT_FOUND' });

    resetDb([[{ id: ids.conversation }], [{ id: 'membership' }], []]);
    response = responseMock();
    await REASSIGN_POST(
      request({
        auth: { userId: ids.recipient },
        body: { conversationId: ids.conversation, targetUserId: ids.target },
      }),
      response,
    );
    expect(response.statusCode).toBe(404);
    expect(response.body).toEqual({ error: 'TARGET_NOT_FOUND' });
  });
});
