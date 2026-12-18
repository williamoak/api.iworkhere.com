/**
 * @myDocBlock v2.3
 * @file src/routes/v1/clients/joinaunion/messages/GET.ts
 * @external
 * @module routes/v1/clients/joinaunion/messages/GET
 * @tag route, joinaunion, messages
 * @version 1.1.0
 * @author william.r.oak@gmail.com
 * @path src/routes/v1/clients/joinaunion/messages/GET.ts
 * @summary Reads and decrypts visible JoinaUnion messages.
 * @description Fetches one message, all visible messages, or all final message versions in a conversation after verifying participant membership.
 * @query {"id":"uuid (optional)","conversationId":"uuid (optional)","from":"ISO date (optional)","to":"ISO date (optional)"}
 * @requestExample {"query":{"conversationId":"uuid","from":"2026-01-01T00:00:00.000Z","to":"2026-12-31T23:59:59.999Z"}}
 * @response {"status":200,"body":[{"text":"hello","actorUserId":"uuid","actorDeviceId":null,"createdAt":"2026-01-01T00:00:00.000Z"}]}
 * @requires {"auth":true,"clientSecret":"clients/joinaunion/MESSAGE_ENCRYPTION_KEY"}
 */

import type { Request, Response } from 'express';
import { z } from 'zod';
import { and, desc, eq, exists, gte, lte, not, or } from 'drizzle-orm';
import { db } from '@services/dbService';
import { archivedMessages, conversationParticipants, messageConversationEvents, messages } from '@db/schema';
import { appendMessageEvent, assertMessageActor, getMessageActor } from '@middleware/joinaunion/messageAudit';
import { decryptMessage } from '@middleware/joinaunion/messageEncryption';

export const authRequired = true;
export const schema = { query: z.object({
    id: z.string().uuid().optional(),
    conversationId: z.string().uuid().optional(),
    from: z.coerce.date().optional(),
    to: z.coerce.date().optional(),
}) };

export default async function GET(req: Request, res: Response) {
    const query = (req.validated?.query ?? req.query) as z.infer<typeof schema.query>;
    const actor = getMessageActor(req);
    try { assertMessageActor(actor); } catch { return res.status(401).json({ error: 'UNAUTHORIZED' }); }
    const actorMatch = or(
        actor.userId ? eq(conversationParticipants.userId, actor.userId) : undefined,
        actor.deviceId ? eq(conversationParticipants.deviceId, actor.deviceId) : undefined,
    );
    if (query.conversationId) {
        const [membership] = await db.select({ id: conversationParticipants.id })
            .from(conversationParticipants)
            .where(and(eq(conversationParticipants.conversationId, query.conversationId), actorMatch))
            .limit(1);
        if (!membership) return res.status(403).json({ error: 'FORBIDDEN' });
    }
    const archived = exists(db.select({ id: archivedMessages.id }).from(archivedMessages).where(eq(archivedMessages.id, messages.id)));
    const candidateRows = await db.select().from(messages).where(and(
        query.id ? eq(messages.id, query.id) : undefined,
        query.conversationId ? eq(messages.conversationId, query.conversationId) : undefined,
        query.from ? gte(messages.createdAt, query.from) : undefined,
        query.to ? lte(messages.createdAt, query.to) : undefined,
        not(archived),
    )).orderBy(messages.createdAt);
    const rows = [];
    for (const message of candidateRows) {
        if (!message.conversationId) continue;
        const [membership] = await db.select({ id: conversationParticipants.id })
            .from(conversationParticipants)
            .where(and(eq(conversationParticipants.conversationId, message.conversationId), actorMatch))
            .limit(1);
        if (membership) rows.push(message);
    }
    if (query.id && candidateRows.length > 0 && rows.length === 0) {
        return res.status(403).json({ error: 'FORBIDDEN' });
    }
    const result: Array<Record<string, unknown>> = [];
    for (const message of rows) {
        const current = await db.transaction(async (tx) => {
            const [latest] = await tx.select()
                .from(messageConversationEvents)
                .where(and(
                    eq(messageConversationEvents.messageId, message.id),
                    or(
                        eq(messageConversationEvents.action, 'create'),
                        eq(messageConversationEvents.action, 'edit'),
                    ),
                ))
                .orderBy(desc(messageConversationEvents.messageIndex))
                .limit(1);
            if (!latest?.encryptedText || !latest.encryptionIv || !latest.encryptionTag) {
                throw new Error(`MESSAGE_AUDIT_PAYLOAD_MISSING:${message.id}`);
            }
            await appendMessageEvent(tx, message.id, 'view', actor);
            const encryptedPayload = {
                encryptedText: latest.encryptedText,
                encryptionIv: latest.encryptionIv,
                encryptionTag: latest.encryptionTag,
            };
            return {
                text: decryptMessage(encryptedPayload),
                createdAt: message.createdAt,
                actorUserId: latest.actorUserId,
                actorDeviceId: latest.actorDeviceId,
            };
        });
        result.push(current);
    }
    return res.json(query.id ? result[0] ?? null : result);
}