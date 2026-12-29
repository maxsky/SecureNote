CREATE TABLE `attachments` (
	`id` text PRIMARY KEY,
	`scope` text NOT NULL,
	`status` text NOT NULL,
	`kind` text NOT NULL,
	`r2_key` text NOT NULL,
	`thumb_r2_key` text,
	`size` integer NOT NULL,
	`thumb_size` integer DEFAULT 0 NOT NULL,
	`name` text,
	`mime` text,
	`width` integer,
	`height` integer,
	`duration_ms` integer,
	`sha256` text,
	`meta_enc` text,
	`wrapped_dek` text,
	`nonce_prefix` text,
	`created_at` integer NOT NULL,
	`committed_at` integer,
	`unreferenced_at` integer,
	`change_seq` integer NOT NULL,
	CONSTRAINT "attachments_id" CHECK("id" IS NOT NULL)
);
--> statement-breakpoint
CREATE TABLE `note_attachments` (
	`note_id` text NOT NULL,
	`attachment_id` text NOT NULL,
	CONSTRAINT `note_attachments_pk` PRIMARY KEY(`note_id`, `attachment_id`),
	CONSTRAINT `fk_note_attachments_note_id_notes_id_fk` FOREIGN KEY (`note_id`) REFERENCES `notes`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_note_attachments_attachment_id_attachments_id_fk` FOREIGN KEY (`attachment_id`) REFERENCES `attachments`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `r2_garbage` (
	`key` text PRIMARY KEY,
	`size` integer NOT NULL,
	`deleted_at` integer NOT NULL,
	CONSTRAINT "r2_garbage_key" CHECK("key" IS NOT NULL)
);
--> statement-breakpoint
CREATE TABLE `uploads` (
	`attachment_id` text PRIMARY KEY,
	`r2_upload_id` text NOT NULL,
	`part_size` integer NOT NULL,
	`total_parts` integer NOT NULL,
	`parts` text DEFAULT '{}' NOT NULL,
	`created_at` integer NOT NULL,
	`expires_at` integer NOT NULL,
	CONSTRAINT `fk_uploads_attachment_id_attachments_id_fk` FOREIGN KEY (`attachment_id`) REFERENCES `attachments`(`id`) ON DELETE CASCADE,
	CONSTRAINT "uploads_attachment_id" CHECK("attachment_id" IS NOT NULL)
);
--> statement-breakpoint
CREATE INDEX `attachments_sync` ON `attachments` (`scope`,`change_seq`,`id`);--> statement-breakpoint
CREATE INDEX `attachments_sweep` ON `attachments` (`status`,`unreferenced_at`);--> statement-breakpoint
CREATE INDEX `note_attachments_rev` ON `note_attachments` (`attachment_id`);--> statement-breakpoint
CREATE INDEX `r2_garbage_due` ON `r2_garbage` (`deleted_at`);