import { pgSchema, text, timestamp, uuid, bigserial, index, uniqueIndex, varchar, check } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { users } from '@db/schema/users';
import { messages } from '@db/schema/messages';

const joinaunion = pgSchema('joinaunion');

export const messageConversationEvents = joinaunion.table('message_conversation_events', {
    id: uuid('id').primaryKey().defaultRandom(),
    messageId: uuid('message_id').notNull().references(() => messages.id),
    messageIndex: bigserial('message_index', { mode: 'number' }).notNull(),
    action: varchar('action', { length: 16 }).notNull(),
    actorUserId: uuid('actor_user_id').references(() => users.id),
    actorDeviceId: uuid('actor_device_id'),
    targetUserId: uuid('target_user_id').references(() => users.id),
    encryptedText: text('encrypted_text'),
    encryptionIv: varchar('encryption_iv', { length: 64 }),
    encryptionTag: varchar('encryption_tag', { length: 64 }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
    messageIndexUnique: uniqueIndex('message_conversation_events_message_index_unique')
        .on(table.messageId, table.messageIndex),
    messageCreatedAtIdx: index('message_conversation_events_message_created_at_idx')
        .on(table.messageId, table.createdAt),
    actorUserIdx: index('message_conversation_events_actor_user_idx').on(table.actorUserId),
    actorDeviceIdx: index('message_conversation_events_actor_device_idx').on(table.actorDeviceId),
    targetUserIdx: index('message_conversation_events_target_user_idx').on(table.targetUserId),
    actionCheck: check('message_conversation_events_action_check', sql`${table.action} in ('create', 'view', 'edit', 'reassign')`),
    payloadCheck: check(
        'message_conversation_events_payload_check',
        sql`(
            ${table.action} = 'view'
            and ${table.encryptedText} is null
            and ${table.encryptionIv} is null
            and ${table.encryptionTag} is null
        ) or (
            ${table.action} in ('create', 'edit')
            and ${table.encryptedText} is not null
            and ${table.encryptionIv} is not null
            and ${table.encryptionTag} is not null
        ) or (
            ${table.action} = 'reassign'
            and ${table.encryptedText} is null
            and ${table.encryptionIv} is null
            and ${table.encryptionTag} is null
            and ${table.targetUserId} is not null
        )`,
    ),
    actorCheck: check('message_conversation_events_actor_check', sql`${table.actorUserId} is not null or ${table.actorDeviceId} is not null`),
}));