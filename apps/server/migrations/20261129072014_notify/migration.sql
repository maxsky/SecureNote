CREATE TABLE `notify_marks` (
	`key` text PRIMARY KEY,
	`value` text NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT "notify_marks_key" CHECK("key" IS NOT NULL)
);
--> statement-breakpoint
ALTER TABLE `usage_daily` ADD `emails_sent` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `usage_daily` ADD `lockout_emails` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `usage_daily` ADD `emails_skipped` integer DEFAULT 0 NOT NULL;