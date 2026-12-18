import { pgSchema, text, timestamp, uuid, varchar, index } from 'drizzle-orm/pg-core';
import { conversations } from '@db/schema/conversations';

const joinaunion = pgSchema('joinaunion');

export const messages = joinaunion.table('messages', {
    id: uuid('id').primaryKey().defaultRandom(),
    conversationId: uuid('conversation_id').references(() => conversations.id),
    encryptedText: text('encrypted_text').notNull(),
    encryptionIv: varchar('encryption_iv', { length: 64 }).notNull(),
    encryptionTag: varchar('encryption_tag', { length: 64 }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    editedAt: timestamp('edited_at', { withTimezone: true }),
}, (table) => ({
    conversationCreatedAtIdx: index('messages_conversation_created_at_idx').on(table.conversationId, table.createdAt),
    createdAtIdx: index('messages_created_at_idx').on(table.createdAt),
}));