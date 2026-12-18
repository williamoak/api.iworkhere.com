CREATE TABLE "joinaunion"."conversations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "joinaunion"."conversation_participants" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"conversation_id" uuid NOT NULL,
	"user_id" uuid,
	"device_id" uuid,
	CONSTRAINT "conversation_participants_actor_check" CHECK ("joinaunion"."conversation_participants"."user_id" is not null or "joinaunion"."conversation_participants"."device_id" is not null)
);
--> statement-breakpoint
ALTER TABLE "joinaunion"."messages" ADD COLUMN "conversation_id" uuid;--> statement-breakpoint
ALTER TABLE "joinaunion"."conversation_participants" ADD CONSTRAINT "conversation_participants_conversation_id_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "joinaunion"."conversations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "joinaunion"."conversation_participants" ADD CONSTRAINT "conversation_participants_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "conversations_created_at_idx" ON "joinaunion"."conversations" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "conversation_participants_conversation_idx" ON "joinaunion"."conversation_participants" USING btree ("conversation_id");--> statement-breakpoint
CREATE UNIQUE INDEX "conversation_participants_user_unique" ON "joinaunion"."conversation_participants" USING btree ("conversation_id","user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "conversation_participants_device_unique" ON "joinaunion"."conversation_participants" USING btree ("conversation_id","device_id");--> statement-breakpoint
ALTER TABLE "joinaunion"."messages" ADD CONSTRAINT "messages_conversation_id_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "joinaunion"."conversations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "messages_conversation_created_at_idx" ON "joinaunion"."messages" USING btree ("conversation_id","created_at");