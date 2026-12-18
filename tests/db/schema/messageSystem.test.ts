import { describe, expect, it } from 'vitest';
import { getTableConfig } from 'drizzle-orm/pg-core';
import { archivedMessages } from '../../../src/db/schema/archived_messages';
import { conversationParticipants } from '../../../src/db/schema/conversation_participants';
import { conversations } from '../../../src/db/schema/conversations';
import { messageConversationEvents } from '../../../src/db/schema/message_conversation_events';
import { messages } from '../../../src/db/schema/messages';

function indexNames(table: unknown) {
  return getTableConfig(
    table as Parameters<typeof getTableConfig>[0],
  ).indexes.map((index: any) => index.config?.name || index.name);
}

function foreignKeyNames(table: unknown) {
  return getTableConfig(
    table as Parameters<typeof getTableConfig>[0],
  ).foreignKeys.map((foreignKey: any) => foreignKey.getName());
}

function checkNames(table: unknown) {
  return getTableConfig(
    table as Parameters<typeof getTableConfig>[0],
  ).checks.map((check: any) => check.name);
}

describe('JoinaUnion message system schemas', () => {
  it('defines the conversation routing table and indexes', () => {
    const config = getTableConfig(conversations);

    expect(config.name).toBe('conversations');
    expect(config.schema).toBe('joinaunion');
    expect(conversations.id).toBeDefined();
    expect(conversations.rbacId).toBeDefined();
    expect(conversations.createdAt).toBeDefined();
    expect(indexNames(conversations)).toEqual([
      'conversations_rbac_idx',
      'conversations_created_at_idx',
    ]);
  });

  it('requires a user or device participant and prevents duplicate actors', () => {
    const config = getTableConfig(conversationParticipants);

    expect(config.name).toBe('conversation_participants');
    expect(conversationParticipants.conversationId).toBeDefined();
    expect(conversationParticipants.userId).toBeDefined();
    expect(conversationParticipants.deviceId).toBeDefined();
    expect(indexNames(conversationParticipants)).toEqual([
      'conversation_participants_conversation_idx',
      'conversation_participants_user_unique',
      'conversation_participants_device_unique',
    ]);
    expect(checkNames(conversationParticipants)).toContain(
      'conversation_participants_actor_check',
    );
    expect(foreignKeyNames(conversationParticipants)).toEqual([
      'conversation_participants_conversation_id_conversations_id_fk',
      'conversation_participants_user_id_users_id_fk',
    ]);
  });

  it('stores encrypted message revisions with conversation lookup indexes', () => {
    const config = getTableConfig(messages);

    expect(config.name).toBe('messages');
    expect(config.schema).toBe('joinaunion');
    expect(messages.encryptedText).toBeDefined();
    expect(messages.encryptionIv).toBeDefined();
    expect(messages.encryptionTag).toBeDefined();
    expect(messages.createdAt).toBeDefined();
    expect(messages.editedAt).toBeDefined();
    expect(indexNames(messages)).toEqual([
      'messages_conversation_created_at_idx',
      'messages_created_at_idx',
    ]);
    expect(foreignKeyNames(messages)).toContain(
      'messages_conversation_id_conversations_id_fk',
    );
  });

  it('defines immutable event ordering, actor, action, and payload constraints', () => {
    const config = getTableConfig(messageConversationEvents);

    expect(config.name).toBe('message_conversation_events');
    expect(messageConversationEvents.messageId).toBeDefined();
    expect(messageConversationEvents.messageIndex).toBeDefined();
    expect(messageConversationEvents.action).toBeDefined();
    expect(messageConversationEvents.targetUserId).toBeDefined();
    expect(messageConversationEvents.encryptedText).toBeDefined();
    expect(indexNames(messageConversationEvents)).toEqual([
      'message_conversation_events_message_index_unique',
      'message_conversation_events_message_created_at_idx',
      'message_conversation_events_actor_user_idx',
      'message_conversation_events_actor_device_idx',
      'message_conversation_events_target_user_idx',
    ]);
    expect(checkNames(messageConversationEvents)).toEqual([
      'message_conversation_events_action_check',
      'message_conversation_events_payload_check',
      'message_conversation_events_actor_check',
    ]);
    expect(foreignKeyNames(messageConversationEvents)).toEqual([
      'message_conversation_events_message_id_messages_id_fk',
      'message_conversation_events_actor_user_id_users_id_fk',
      'message_conversation_events_target_user_id_users_id_fk',
    ]);
  });

  it('keeps archived encrypted messages identifiable and timestamp-indexed', () => {
    const config = getTableConfig(archivedMessages);

    expect(config.name).toBe('archived_messages');
    expect(config.schema).toBe('joinaunion');
    expect(archivedMessages.id).toBeDefined();
    expect(archivedMessages.encryptedText).toBeDefined();
    expect(archivedMessages.archivedAt).toBeDefined();
    expect(archivedMessages.archivedByUserId).toBeDefined();
    expect(archivedMessages.archivedByDeviceId).toBeDefined();
    expect(indexNames(archivedMessages)).toEqual([
      'archived_messages_archived_at_idx',
    ]);
    expect(foreignKeyNames(archivedMessages)).toEqual([
      'archived_messages_archived_by_user_id_users_id_fk',
    ]);
  });
});
