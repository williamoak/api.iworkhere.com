ALTER TABLE "joinaunion"."message_conversation_events" DROP CONSTRAINT "message_conversation_events_action_check";--> statement-breakpoint
ALTER TABLE "joinaunion"."message_conversation_events" DROP CONSTRAINT "message_conversation_events_payload_check";--> statement-breakpoint
ALTER TABLE "joinaunion"."message_conversation_events" ADD COLUMN "target_user_id" uuid;--> statement-breakpoint
ALTER TABLE "joinaunion"."conversations" ADD COLUMN "rbac_id" uuid;--> statement-breakpoint
ALTER TABLE "joinaunion"."message_conversation_events" ADD CONSTRAINT "message_conversation_events_target_user_id_users_id_fk" FOREIGN KEY ("target_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "message_conversation_events_target_user_idx" ON "joinaunion"."message_conversation_events" USING btree ("target_user_id");--> statement-breakpoint
CREATE INDEX "conversations_rbac_idx" ON "joinaunion"."conversations" USING btree ("rbac_id");--> statement-breakpoint
ALTER TABLE "joinaunion"."message_conversation_events" ADD CONSTRAINT "message_conversation_events_action_check" CHECK ("joinaunion"."message_conversation_events"."action" in ('create', 'view', 'edit', 'reassign'));--> statement-breakpoint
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
        ) or (
            "joinaunion"."message_conversation_events"."action" = 'reassign'
            and "joinaunion"."message_conversation_events"."encrypted_text" is null
            and "joinaunion"."message_conversation_events"."encryption_iv" is null
            and "joinaunion"."message_conversation_events"."encryption_tag" is null
            and "joinaunion"."message_conversation_events"."target_user_id" is not null
        ));