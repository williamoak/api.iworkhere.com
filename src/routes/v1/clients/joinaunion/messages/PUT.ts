/**
 * @myDocBlock v2.3
 * @file src/routes/v1/clients/joinaunion/messages/PUT.ts
 * @external
 * @module routes/v1/clients/joinaunion/messages/PUT
 * @tag route, joinaunion, messages
 * @version 1.1.0
 * @author william.r.oak@gmail.com
 * @path src/routes/v1/clients/joinaunion/messages/PUT.ts
 * @summary Appends an encrypted JoinaUnion message revision.
 * @description Keeps the original message immutable and records the revision as an edit event transactionally.
 * @requestExample {"body":{"id":"uuid","text":"updated"}}
 * @response {"status":200,"body":{"id":"uuid","text":"updated"}}
 * @requires {"auth":true,"clientSecret":"clients/joinaunion/MESSAGE_ENCRYPTION_KEY"}
 */

import type { Request, Response } from 'express';
import { z } from 'zod';
import { eq } from 'drizzle-orm';
import { db } from '@services/dbService';
import { messages } from '@db/schema';
import { appendMessageEvent, assertMessageActor, getMessageActor } from '@middleware/joinaunion/messageAudit';
import { decryptMessage, encryptMessage } from '@middleware/joinaunion/messageEncryption';

export const authRequired = true;
export const schema = { body: z.object({ id: z.string().uuid(), text: z.string().min(1).max(100_000) }) };

export default async function PUT(req: Request, res: Response) {
    const body = (req.validated?.body ?? req.body) as z.infer<typeof schema.body>;
    const actor = getMessageActor(req);
    try { assertMessageActor(actor); } catch { return res.status(401).json({ error: 'UNAUTHORIZED' }); }
    const encrypted = encryptMessage(body.text);
    const updated = await db.transaction(async (tx) => {
        const [message] = await tx.select().from(messages).where(eq(messages.id, body.id));
        if (!message) return null;
        const event = await appendMessageEvent(tx, message.id, 'edit', actor, encrypted);
        return { ...message, ...encrypted, editedAt: event.createdAt };
    });
    if (!updated) return res.status(404).json({ error: 'NOT_FOUND' });
    return res.json({ id: updated.id, text: decryptMessage(updated), createdAt: updated.createdAt, editedAt: updated.editedAt });
}