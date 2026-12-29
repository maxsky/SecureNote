CREATE TABLE `shares` (
	`id` text PRIMARY KEY,
	`note_id` text NOT NULL,
	`token_hash` text NOT NULL,
	`password_verifier` text,
	`expires_at` integer NOT NULL,
	`max_views` integer,
	`view_count` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	CONSTRAINT `fk_shares_note_id_notes_id_fk` FOREIGN KEY (`note_id`) REFERENCES `notes`(`id`) ON DELETE CASCADE,
	CONSTRAINT "shares_id" CHECK("id" IS NOT NULL)
);
--> statement-breakpoint
CREATE INDEX `shares_note` ON `shares` (`note_id`);--> statement-breakpoint
CREATE INDEX `shares_expires` ON `shares` (`expires_at`);