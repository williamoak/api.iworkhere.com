/**
 * @myDocBlock v2.3
 * @file src/middleware/joinaunion/messageAudit.ts
 * @internal
 * @module middleware/joinaunion/messageAudit
 * @tag middleware, joinaunion, audit
 * @version 1.1.0
 * @author william.r.oak@gmail.com
 * @path src/middleware/joinaunion/messageAudit.ts
 * @summary Records auditable JoinaUnion message actions.
 * @description Resolves the authenticated user or device actor and appends ordered message events.
 * @requestExample {}
 * @response {}
 * @requires {}
 */

import { eq, sql } from 'drizzle-orm';
import { db } from '@services/dbService';
import { conversationParticipants, messageConversationEvents, messages } from '@db/schema';

export type MessageActor = { userId?: string; deviceId?: string };

export function getMessageActor(req: { auth?: { userId: string }; headers: Record<string, unknown> }): MessageActor {
    const device = req.headers['x-device-id'];
    const deviceId = typeof device === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(device.trim())
        ? device.trim()
        : undefined;
    return { userId: req.auth?.userId, deviceId };
}

export function assertMessageActor(actor: MessageActor): asserts actor is { userId?: string; deviceId?: string } {
    if (!actor.userId && !actor.deviceId) {
        throw new Error('MESSAGE_ACTOR_REQUIRED');
    }
}

export async function nextMessageIndex(messageId: string, executor: any = db): Promise<number> {
    await executor.execute(sql`
        select id
        from joinaunion.messages
        where id = ${messageId}
        for update
    `);
    const [row] = await executor
        .select({ max: sql<number>`coalesce(max(${messageConversationEvents.messageIndex}), 0)` })
        .from(messageConversationEvents)
        .where(eq(messageConversationEvents.messageId, messageId));
    return Number(row?.max ?? 0) + 1;
}

export async function appendMessageEvent(
    executor: any,
    messageId: string,
    action: 'create' | 'view' | 'edit' | 'reassign',
    actor: MessageActor,
    payload?: { encryptedText: string; encryptionIv: string; encryptionTag: string },
    targetUserId?: string,
) {
    const [message] = await executor.select({ conversationId: messages.conversationId })
        .from(messages)
        .where(eq(messages.id, messageId));
    if (message?.conversationId) {
        if (actor.userId) {
            await executor.insert(conversationParticipants)
                .values({ conversationId: message.conversationId, userId: actor.userId })
                .onConflictDoNothing();
        }
        if (actor.deviceId) {
            await executor.insert(conversationParticipants)
                .values({ conversationId: message.conversationId, deviceId: actor.deviceId })
                .onConflictDoNothing();
        }
    }
    const messageIndex = await nextMessageIndex(messageId, executor);
    const [event] = await executor.insert(messageConversationEvents).values({
        messageId,
        messageIndex,
        action,
        actorUserId: actor.userId,
        actorDeviceId: actor.deviceId,
        targetUserId,
        encryptedText: payload?.encryptedText,
        encryptionIv: payload?.encryptionIv,
        encryptionTag: payload?.encryptionTag,
    }).returning();
    return event;
}