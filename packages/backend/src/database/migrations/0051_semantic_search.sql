CREATE TABLE "semantic_emails" (
	"email_id" uuid PRIMARY KEY NOT NULL,
	"model" text NOT NULL,
	"state" text NOT NULL,
	"fingerprints" text[] DEFAULT '{}' NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "semantic_vectors" (
	"model" text NOT NULL,
	"fingerprint" text NOT NULL,
	"vector" real[] NOT NULL,
	CONSTRAINT "semantic_vectors_model_fingerprint_pk" PRIMARY KEY("model","fingerprint")
);
--> statement-breakpoint
ALTER TABLE "semantic_emails" ADD CONSTRAINT "semantic_emails_email_id_archived_emails_id_fk" FOREIGN KEY ("email_id") REFERENCES "public"."archived_emails"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "semantic_emails_state_idx" ON "semantic_emails" USING btree ("state");