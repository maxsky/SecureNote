CREATE TABLE `folders` (
	`id` text PRIMARY KEY,
	`scope` text NOT NULL,
	`parent_id` text,
	`name` text,
	`meta_enc` text,
	`wrapped_dek` text,
	`sort_key` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`change_seq` integer NOT NULL,
	`mutation_id` text,
	CONSTRAINT "folders_id" CHECK("id" IS NOT NULL)
);
--> statement-breakpoint
CREATE TABLE `note_contents` (
	`note_id` text PRIMARY KEY,
	`doc` text,
	`markdown` text,
	`content_enc` text,
	CONSTRAINT `fk_note_contents_note_id_notes_id_fk` FOREIGN KEY (`note_id`) REFERENCES `notes`(`id`) ON DELETE CASCADE,
	CONSTRAINT "note_contents_note_id" CHECK("note_id" IS NOT NULL)
);
--> statement-breakpoint
CREATE TABLE `notes` (
	`id` text PRIMARY KEY,
	`scope` text NOT NULL,
	`folder_id` text,
	`title` text,
	`excerpt` text,
	`meta_enc` text,
	`wrapped_dek` text,
	`format` text NOT NULL,
	`pinned` integer DEFAULT 0 NOT NULL,
	`schema_version` integer NOT NULL,
	`content_version` integer NOT NULL,
	`content_size` integer NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`change_seq` integer NOT NULL,
	`mutation_id` text,
	CONSTRAINT "notes_id" CHECK("id" IS NOT NULL)
);
--> statement-breakpoint
CREATE TABLE `tombstones` (
	`scope` text NOT NULL,
	`entity_type` text NOT NULL,
	`id` text NOT NULL,
	`change_seq` integer NOT NULL,
	CONSTRAINT `tombstones_pk` PRIMARY KEY(`entity_type`, `id`)
);
--> statement-breakpoint
CREATE INDEX `folders_sync` ON `folders` (`scope`,`change_seq`,`id`);--> statement-breakpoint
CREATE INDEX `folders_parent` ON `folders` (`parent_id`);--> statement-breakpoint
CREATE INDEX `notes_sync` ON `notes` (`scope`,`change_seq`,`id`);--> statement-breakpoint
CREATE INDEX `notes_list` ON `notes` (`scope`,`folder_id`,`deleted_at`,"pinned" DESC,"updated_at" DESC,`id`);--> statement-breakpoint
CREATE INDEX `tombstones_sync` ON `tombstones` (`scope`,`change_seq`,`id`);