ALTER TABLE "joinaunion"."message_conversation_events" DROP CONSTRAINT "message_conversation_events_action_check";--> statement-breakpoint
ALTER TABLE "joinaunion"."message_conversation_events" ADD CONSTRAINT "message_conversation_events_payload_check" CHECK ((
            "joinaunion"."message_conversation_events"."action" = 'view'
            and "joinaunion"."message_conversation_events"."encrypted_text" is null
            and "joinaunion"."message_conversation_events"."encryption_iv" is null
            and "joinaunion"."message_conversation_events"."encryption_tag" is null
        ) or (
            "joinaunion"."message_conversation_events"."action" in ('create', 'edit')
            and "joinaunion"."message_conversation_events"."encrypted_text" is not null
            and "joinaunion"."message_conversation_events"."encryption_iv" is not null
            and "joinaunion"."message_conversation_events"."encryption_tag" is not null
        ));--> statement-breakpoint
ALTER TABLE "joinaunion"."message_conversation_events" ADD CONSTRAINT "message_conversation_events_action_check" CHECK ("joinaunion"."message_conversation_events"."action" in ('create', 'view', 'edit'));