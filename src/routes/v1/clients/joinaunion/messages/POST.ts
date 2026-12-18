/**
 * @myDocBlock v2.3
 * @file src/routes/v1/clients/joinaunion/messages/POST.ts
 * @external
 * @module routes/v1/clients/joinaunion/messages/POST
 * @tag route, joinaunion, messages
 * @version 1.1.0
 * @author william.r.oak@gmail.com
 * @path src/routes/v1/clients/joinaunion/messages/POST.ts
 * @summary Creates an encrypted JoinaUnion message.
 * @description Stores the encrypted message and its create audit event in one transaction.
 * @requestExample {"body":{"text":"hello","rbacId":"uuid (optional)","conversationId":"uuid (optional)"}}
 * @response {"status":201,"body":{"id":"uuid","conversationId":"uuid","text":"hello"}}
 * @requires {"auth":true,"clientSecret":"clients/joinaunion/MESSAGE_ENCRYPTION_KEY"}
 */

import type { Request, Response } from 'express';
import { z } from 'zod';
import { and, eq, or } from 'drizzle-orm';
import { db } from '@services/dbService';
import { conversationParticipants, conversations, messages } from '@db/schema';
import { clientSecretGet } from '@helpers/config';
import { appendMessageEvent, assertMessageActor, getMessageActor } from '@middleware/joinaunion/messageAudit';
import { encryptMessage } from '@middleware/joinaunion/messageEncryption';

export const authRequired = true;
export const schema = { body: z.object({
    text: z.string().min(1).max(100_000),
    conversationId: z.string().uuid().optional(),
    rbacId: z.string().uuid().optional(),
}) };

export default async function POST(req: Request, res: Response) {
    const body = (req.validated?.body ?? req.body) as z.infer<typeof schema.body>;
    const actor = getMessageActor(req);
    try { assertMessageActor(actor); } catch { return res.status(401).json({ error: 'UNAUTHORIZED' }); }
    const encrypted = encryptMessage(body.text);
    let defaultRecipient: string;
    try {
        defaultRecipient = z.string().uuid().parse(clientSecretGet('joinaunion', 'DEFAULT_RECIPIENT'));
    } catch {
        return res.status(503).json({ error: 'DEFAULT_RECIPIENT_NOT_CONFIGURED' });
    }
    const result = await db.transaction(async (tx) => {
        let conversationId = body.conversationId;
        if (conversationId) {
            const [conversation] = await tx.select({ id: conversations.id }).from(conversations).where(eq(conversations.id, conversationId));
            if (!conversation) return { error: 'CONVERSATION_NOT_FOUND' as const };
            const actorMatch = or(
                actor.userId ? eq(conversationParticipants.userId, actor.userId) : undefined,
                actor.deviceId ? eq(conversationParticipants.deviceId, actor.deviceId) : undefined,
            );
            const [membership] = await tx.select({ id: conversationParticipants.id })
                .from(conversationParticipants)
                .where(and(eq(conversationParticipants.conversationId, conversationId), actorMatch))
                .limit(1);
            if (!membership) return { error: 'FORBIDDEN' as const };
        } else {
            const [conversation] = await tx.insert(conversations).values({ rbacId: body.rbacId }).returning({ id: conversations.id });
            conversationId = conversation.id;
        }
        if (actor.userId) {
            await tx.insert(conversationParticipants).values({ conversationId, userId: actor.userId }).onConflictDoNothing();
        }
        if (actor.deviceId) {
            await tx.insert(conversationParticipants).values({ conversationId, deviceId: actor.deviceId }).onConflictDoNothing();
        }
        if (!body.conversationId) {
            await tx.insert(conversationParticipants)
                .values({ conversationId, userId: defaultRecipient })
                .onConflictDoNothing();
        }
        const [created] = await tx.insert(messages).values({ ...encrypted, conversationId }).returning();
        await appendMessageEvent(tx, created.id, 'create', actor, encrypted);
        return { message: created };
    });
    if ('error' in result) return res.status(result.error === 'FORBIDDEN' ? 403 : 404).json({ error: result.error });
    const message = result.message;
    return res.status(201).json({ id: message.id, conversationId: message.conversationId, text: body.text, createdAt: message.createdAt, editedAt: message.editedAt });
}