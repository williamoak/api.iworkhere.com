import { pgSchema, uuid, index, uniqueIndex, check } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { users } from '@db/schema/users';
import { conversations } from '@db/schema/conversations';

const joinaunion = pgSchema('joinaunion');

export const conversationParticipants = joinaunion.table('conversation_participants', {
    id: uuid('id').primaryKey().defaultRandom(),
    conversationId: uuid('conversation_id').notNull().references(() => conversations.id),
    userId: uuid('user_id').references(() => users.id),
    deviceId: uuid('device_id'),
}, (table) => ({
    conversationIdx: index('conversation_participants_conversation_idx').on(table.conversationId),
    userUnique: uniqueIndex('conversation_participants_user_unique').on(table.conversationId, table.userId),
    deviceUnique: uniqueIndex('conversation_participants_device_unique').on(table.conversationId, table.deviceId),
    actorCheck: check('conversation_participants_actor_check', sql`${table.userId} is not null or ${table.deviceId} is not null`),
}));