CREATE TABLE "joinaunion"."messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"encrypted_text" text NOT NULL,
	"encryption_iv" varchar(64) NOT NULL,
	"encryption_tag" varchar(64) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"edited_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "joinaunion"."message_conversation_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"message_id" uuid NOT NULL,
	"message_index" bigserial NOT NULL,
	"action" varchar(16) NOT NULL,
	"actor_user_id" uuid,
	"actor_device_id" uuid,
	"encrypted_text" text,
	"encryption_iv" varchar(64),
	"encryption_tag" varchar(64),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "message_conversation_events_action_check" CHECK ("joinaunion"."message_conversation_events"."action" in ('create', 'view', 'edit', 'delete')),
	CONSTRAINT "message_conversation_events_actor_check" CHECK ("joinaunion"."message_conversation_events"."actor_user_id" is not null or "joinaunion"."message_conversation_events"."actor_device_id" is not null)
);
--> statement-breakpoint
CREATE TABLE "joinaunion"."archived_messages" (
	"id" uuid PRIMARY KEY NOT NULL,
	"encrypted_text" text NOT NULL,
	"encryption_iv" varchar(64) NOT NULL,
	"encryption_tag" varchar(64) NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"edited_at" timestamp with time zone,
	"archived_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_by_user_id" uuid,
	"archived_by_device_id" uuid
);
--> statement-breakpoint
ALTER TABLE "joinaunion"."message_conversation_events" ADD CONSTRAINT "message_conversation_events_message_id_messages_id_fk" FOREIGN KEY ("message_id") REFERENCES "joinaunion"."messages"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "joinaunion"."message_conversation_events" ADD CONSTRAINT "message_conversation_events_actor_user_id_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "joinaunion"."archived_messages" ADD CONSTRAINT "archived_messages_archived_by_user_id_users_id_fk" FOREIGN KEY ("archived_by_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "messages_created_at_idx" ON "joinaunion"."messages" USING btree ("created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "message_conversation_events_message_index_unique" ON "joinaunion"."message_conversation_events" USING btree ("message_id","message_index");--> statement-breakpoint
CREATE INDEX "message_conversation_events_message_created_at_idx" ON "joinaunion"."message_conversation_events" USING btree ("message_id","created_at");--> statement-breakpoint
CREATE INDEX "message_conversation_events_actor_user_idx" ON "joinaunion"."message_conversation_events" USING btree ("actor_user_id");--> statement-breakpoint
CREATE INDEX "message_conversation_events_actor_device_idx" ON "joinaunion"."message_conversation_events" USING btree ("actor_device_id");--> statement-breakpoint
CREATE INDEX "archived_messages_archived_at_idx" ON "joinaunion"."archived_messages" USING btree ("archived_at");