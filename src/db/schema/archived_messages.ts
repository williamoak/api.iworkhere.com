import { pgSchema, text, timestamp, uuid, varchar, index } from 'drizzle-orm/pg-core';
import { users } from '@db/schema/users';

const joinaunion = pgSchema('joinaunion');

export const archivedMessages = joinaunion.table('archived_messages', {
    id: uuid('id').primaryKey(),
    encryptedText: text('encrypted_text').notNull(),
    encryptionIv: varchar('encryption_iv', { length: 64 }).notNull(),
    encryptionTag: varchar('encryption_tag', { length: 64 }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
    editedAt: timestamp('edited_at', { withTimezone: true }),
    archivedAt: timestamp('archived_at', { withTimezone: true }).notNull().defaultNow(),
    archivedByUserId: uuid('archived_by_user_id').references(() => users.id),
    archivedByDeviceId: uuid('archived_by_device_id'),
}, (table) => ({
    archivedAtIdx: index('archived_messages_archived_at_idx').on(table.archivedAt),
}));