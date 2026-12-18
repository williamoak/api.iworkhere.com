import { describe, expect, test, vi } from 'vitest';

const { db } = vi.hoisted(() => ({
  db: {},
}));

vi.mock('@services/dbService', () => ({ db }));
vi.mock('@db/schema', async (importOriginal) => importOriginal());

import {
  appendMessageEvent,
  assertMessageActor,
  getMessageActor,
  nextMessageIndex,
} from '@middleware/joinaunion/messageAudit';

describe('JoinaUnion message audit middleware', () => {
  test('extracts authenticated user and only accepts a valid device UUID', () => {
    expect(
      getMessageActor({
        auth: { userId: 'user-id' },
        headers: { 'x-device-id': '550e8400-e29b-41d4-a716-446655440000' },
      }),
    ).toEqual({
      userId: 'user-id',
      deviceId: '550e8400-e29b-41d4-a716-446655440000',
    });

    expect(
      getMessageActor({
        headers: { 'x-device-id': 'not-a-device' },
      }),
    ).toEqual({ deviceId: undefined, userId: undefined });
  });

  test('requires at least one actor identity', () => {
    expect(() => assertMessageActor({})).toThrow('MESSAGE_ACTOR_REQUIRED');
    expect(() => assertMessageActor({ userId: 'user-id' })).not.toThrow();
    expect(() => assertMessageActor({ deviceId: 'device-id' })).not.toThrow();
  });

  test('allocates the next index after locking the message', async () => {
    const executor = {
      execute: vi.fn().mockResolvedValue(undefined),
      select: vi.fn().mockReturnValue({
        from: () => ({
          where: () => Promise.resolve([{ max: 4 }]),
        }),
      }),
    };

    await expect(nextMessageIndex('message-id', executor)).resolves.toBe(5);
    expect(executor.execute).toHaveBeenCalledTimes(1);
  });

  test('appends a reassign event with actor and target metadata', async () => {
    const event = { id: 'event-id', messageIndex: 2 };
    const insertBuilder = {
      values: vi.fn(),
      onConflictDoNothing: vi.fn(),
      returning: vi.fn().mockResolvedValue([event]),
    };
    insertBuilder.values.mockReturnValue(insertBuilder);
    insertBuilder.onConflictDoNothing.mockReturnValue(insertBuilder);
    const executor = {
      select: vi
        .fn()
        .mockReturnValueOnce({
          from: () => ({
            where: () =>
              Promise.resolve([{ conversationId: 'conversation-id' }]),
          }),
        })
        .mockReturnValueOnce({
          from: () => ({ where: () => Promise.resolve([{ max: 1 }]) }),
        }),
      execute: vi.fn().mockResolvedValue(undefined),
      insert: vi.fn().mockReturnValue(insertBuilder),
    };

    await expect(
      appendMessageEvent(
        executor,
        'message-id',
        'reassign',
        { userId: 'actor-id' },
        undefined,
        'target-id',
      ),
    ).resolves.toEqual(event);

    expect(executor.insert).toHaveBeenCalledTimes(2);
    expect(executor.execute).toHaveBeenCalledTimes(1);
  });
});
