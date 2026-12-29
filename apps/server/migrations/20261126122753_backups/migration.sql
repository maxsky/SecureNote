CREATE TABLE `backups` (
	`id` text PRIMARY KEY,
	`status` text NOT NULL,
	`triggered_by` text NOT NULL,
	`started_at` integer NOT NULL,
	`completed_at` integer,
	`normal_seq` integer NOT NULL,
	`vault_seq` integer NOT NULL,
	`cursor` text,
	`chunk_count` integer DEFAULT 0 NOT NULL,
	`bytes` integer DEFAULT 0 NOT NULL,
	`note_count` integer DEFAULT 0 NOT NULL,
	`error` text,
	CONSTRAINT "backups_id" CHECK("id" IS NOT NULL)
);
--> statement-breakpoint
CREATE INDEX `backups_started` ON `backups` (`started_at`);