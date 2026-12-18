/**
 * @myDocBlock v2.3
 * @file src/routes/v1/clients/joinaunion/messages/reassign/POST.ts
 * @external
 * @module routes/v1/clients/joinaunion/messages/reassign/POST
 * @tag route, joinaunion, messages, audit
 * @version 1.0.0
 * @author william.r.oak@gmail.com
 * @path src/routes/v1/clients/joinaunion/messages/reassign/POST.ts
 * @summary Reassigns a JoinaUnion conversation to another user.
 * @description The configured default recipient or an RBAC-authorized user may add a target user and append an immutable reassign event.
 * @requestExample {"body":{"conversationId":"uuid","targetUserId":"uuid"}}
 * @response {"status":201,"body":{"conversationId":"uuid","targetUserId":"uuid","eventId":"uuid"}}
 * @requires {"auth":true,"clientSecret":"clients/joinaunion/DEFAULT_RECIPIENT","rbac":"CAN_REASSIGN (when implemented)"}
 */

import type { Request, Response } from 'express';
import { z } from 'zod';
import { and, asc, eq, or } from 'drizzle-orm';
import { db } from '@services/dbService';
import { clientSecretGet } from '@helpers/config';
import { conversationParticipants, conversations, messages, users } from '@db/schema';
import { appendMessageEvent, assertMessageActor, getMessageActor } from '@middleware/joinaunion/messageAudit';

export const authRequired = true;
export const schema = { body: z.object({
    conversationId: z.string().uuid(),
    targetUserId: z.string().uuid(),
}) };

type OptionalGetRBAC = (userId: string, permission: 'CAN_REASSIGN') => unknown | Promise<unknown>;

function getOptionalRBAC(): OptionalGetRBAC | undefined {
    const candidate = (globalThis as typeof globalThis & { GetRBAC?: unknown }).GetRBAC;
    return typeof candidate === 'function' ? candidate as OptionalGetRBAC : undefined;
}

export default async function POST(req: Request, res: Response) {
    const body = (req.validated?.body ?? req.body) as z.infer<typeof schema.body>;
    const actor = getMessageActor(req);
    try { assertMessageActor(actor); } catch { return res.status(401).json({ error: 'UNAUTHORIZED' }); }

    let defaultRecipient: string | undefined;
    try {
        defaultRecipient = z.string().uuid().parse(clientSecretGet('joinaunion', 'DEFAULT_RECIPIENT'));
    } catch {
        defaultRecipient = undefined;
    }
    const rbac = getOptionalRBAC();
    let rbacAllowed = false;
    if (actor.userId && rbac) {
        try {
            rbacAllowed = Boolean(await rbac(actor.userId, 'CAN_REASSIGN'));
        } catch {
            rbacAllowed = false;
        }
    }
    const isDefaultRecipient = actor.userId === defaultRecipient;
    if (!isDefaultRecipient && !rbacAllowed) {
        return defaultRecipient ? res.status(403).json({ error: 'FORBIDDEN' }) : res.status(503).json({ error: 'DEFAULT_RECIPIENT_NOT_CONFIGURED' });
    }
    if (body.targetUserId === defaultRecipient) return res.status(400).json({ error: 'TARGET_ALREADY_ASSIGNED' });

    const result = await db.transaction(async (tx) => {
        const [conversation] = await tx.select({ id: conversations.id })
            .from(conversations)
            .where(eq(conversations.id, body.conversationId));
        if (!conversation) return { error: 'CONVERSATION_NOT_FOUND' as const };

        if (!rbacAllowed) {
            const actorMatch = or(
                actor.userId ? eq(conversationParticipants.userId, actor.userId) : undefined,
                actor.deviceId ? eq(conversationParticipants.deviceId, actor.deviceId) : undefined,
            );
            const [membership] = await tx.select({ id: conversationParticipants.id })
                .from(conversationParticipants)
                .where(and(eq(conversationParticipants.conversationId, body.conversationId), actorMatch))
                .limit(1);
            if (!membership) return { error: 'FORBIDDEN' as const };
        }

        const [target] = await tx.select({ id: users.id }).from(users).where(eq(users.id, body.targetUserId));
        if (!target) return { error: 'TARGET_NOT_FOUND' as const };
        const [message] = await tx.select({ id: messages.id })
            .from(messages)
            .where(eq(messages.conversationId, body.conversationId))
            .orderBy(asc(messages.createdAt))
            .limit(1);
        if (!message) return { error: 'CONVERSATION_EMPTY' as const };

        await tx.insert(conversationParticipants)
            .values({ conversationId: body.conversationId, userId: body.targetUserId })
            .onConflictDoNothing();
        const event = await appendMessageEvent(tx, message.id, 'reassign', actor, undefined, body.targetUserId);
        return { eventId: event.id };
    });

    if ('error' in result) {
        const status = result.error === 'FORBIDDEN' ? 403 : result.error === 'TARGET_NOT_FOUND' ? 404 : result.error === 'CONVERSATION_NOT_FOUND' ? 404 : 400;
        return res.status(status).json({ error: result.error });
    }
    return res.status(201).json({ conversationId: body.conversationId, targetUserId: body.targetUserId, eventId: result.eventId });
}