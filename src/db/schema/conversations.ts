import { pgSchema, timestamp, uuid, index } from 'drizzle-orm/pg-core';

const joinaunion = pgSchema('joinaunion');

export const conversations = joinaunion.table('conversations', {
    id: uuid('id').primaryKey().defaultRandom(),
    rbacId: uuid('rbac_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
    rbacIdx: index('conversations_rbac_idx').on(table.rbacId),
    createdAtIdx: index('conversations_created_at_idx').on(table.createdAt),
}));