/**
 * @myDocBlock v2.3
 * @file src/routes/v1/clients/joinaunion/messages/audit/GET.ts
 * @external
 * @module routes/v1/clients/joinaunion/messages/audit/GET
 * @tag route, joinaunion, messages, audit
 * @version 1.0.0
 * @author william.r.oak@gmail.com
 * @path src/routes/v1/clients/joinaunion/messages/audit/GET.ts
 * @summary Returns the complete audited history of a JoinaUnion conversation.
 * @description Requires CAN_VIEW_AUDIT and returns every revision, view, reassignment, actor, participant, and timestamp.
 * @query {"conversationId":"uuid"}
 * @requestExample {"query":{"conversationId":"uuid"}}
 * @response {"status":200,"body":{"conversationId":"uuid","participants":[],"events":[]}}
 * @requires {"auth":true,"rbac":"CAN_VIEW_AUDIT","clientSecret":"clients/joinaunion/MESSAGE_ENCRYPTION_KEY"}
 */

import type { Request, Response } from 'express';
import { z } from 'zod';
import { asc, eq } from 'drizzle-orm';
import { db } from '@services/dbService';
import { conversationParticipants, conversations, messageConversationEvents, messages } from '@db/schema';
import { decryptMessage } from '@middleware/joinaunion/messageEncryption';

export const authRequired = true;
export const schema = { query: z.object({ conversationId: z.string().uuid() }) };

type GetRBAC = (userId: string, permission: 'CAN_VIEW_AUDIT') => unknown | Promise<unknown>;

function getOptionalRBAC(): GetRBAC | undefined {
    const candidate = (globalThis as typeof globalThis & { GetRBAC?: unknown }).GetRBAC;
    return typeof candidate === 'function' ? candidate as GetRBAC : undefined;
}

export default async function GET(req: Request, res: Response) {
    const query = (req.validated?.query ?? req.query) as z.infer<typeof schema.query>;
    const userId = req.auth?.userId;
    if (!userId) return res.status(401).json({ error: 'UNAUTHORIZED' });

    const rbac = getOptionalRBAC();
    if (!rbac) return res.status(403).json({ error: 'FORBIDDEN' });
    try {
        if (!Boolean(await rbac(userId, 'CAN_VIEW_AUDIT'))) {
            return res.status(403).json({ error: 'FORBIDDEN' });
        }
    } catch {
        return res.status(403).json({ error: 'FORBIDDEN' });
    }

    const [conversation] = await db.select({
        id: conversations.id,
        rbacId: conversations.rbacId,
        createdAt: conversations.createdAt,
    }).from(conversations).where(eq(conversations.id, query.conversationId));
    if (!conversation) return res.status(404).json({ error: 'CONVERSATION_NOT_FOUND' });

    const participants = await db.select({
        id: conversationParticipants.id,
        userId: conversationParticipants.userId,
        deviceId: conversationParticipants.deviceId,
    }).from(conversationParticipants)
        .where(eq(conversationParticipants.conversationId, query.conversationId));

    const messageRows = await db.select({
        id: messages.id,
        createdAt: messages.createdAt,
    }).from(messages)
        .where(eq(messages.conversationId, query.conversationId));

    const events: Array<Record<string, unknown>> = [];
    for (const message of messageRows) {
        const messageEvents = await db.select()
            .from(messageConversationEvents)
            .where(eq(messageConversationEvents.messageId, message.id))
            .orderBy(asc(messageConversationEvents.createdAt), asc(messageConversationEvents.messageIndex));

        for (const event of messageEvents) {
            let text: string | null = null;
            if (event.action === 'create' || event.action === 'edit') {
                if (!event.encryptedText || !event.encryptionIv || !event.encryptionTag) {
                    return res.status(500).json({ error: 'MESSAGE_AUDIT_PAYLOAD_MISSING', messageId: message.id });
                }
                text = decryptMessage({
                    encryptedText: event.encryptedText,
                    encryptionIv: event.encryptionIv,
                    encryptionTag: event.encryptionTag,
                });
            }
            events.push({
                messageId: message.id,
                messageCreatedAt: message.createdAt,
                eventId: event.id,
                messageIndex: event.messageIndex,
                action: event.action,
                actorUserId: event.actorUserId,
                actorDeviceId: event.actorDeviceId,
                targetUserId: event.targetUserId,
                text,
                createdAt: event.createdAt,
            });
        }
    }

    events.sort((left, right) => {
        const leftTime = (left.createdAt as Date).getTime();
        const rightTime = (right.createdAt as Date).getTime();
        return leftTime - rightTime || Number(left.messageIndex) - Number(right.messageIndex);
    });

    return res.json({
        conversation,
        participants,
        events,
    });
}