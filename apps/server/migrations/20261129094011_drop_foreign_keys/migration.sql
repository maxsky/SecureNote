-- 去掉全部外键（docs/08-data-model.md 第 1 节）：五张子表按 SQLite 的办法重建，数据原样复制，索引最后重建。
-- drizzle-kit 生成的 PRAGMA foreign_keys=OFF/ON 删掉了：D1 在事务里执行迁移，这条不保证生效；
-- 而重建的都是子表，没有别的表引用它们，删表和改名都不会触发外键检查，不需要关。
CREATE TABLE `__new_note_attachments` (
	`note_id` text NOT NULL,
	`attachment_id` text NOT NULL,
	CONSTRAINT `note_attachments_pk` PRIMARY KEY(`note_id`, `attachment_id`)
);
--> statement-breakpoint
INSERT INTO `__new_note_attachments`(`note_id`, `attachment_id`) SELECT `note_id`, `attachment_id` FROM `note_attachments`;--> statement-breakpoint
DROP TABLE `note_attachments`;--> statement-breakpoint
ALTER TABLE `__new_note_attachments` RENAME TO `note_attachments`;--> statement-breakpoint
CREATE TABLE `__new_note_contents` (
	`note_id` text PRIMARY KEY,
	`doc` text,
	`markdown` text,
	`content_enc` text,
	CONSTRAINT "note_contents_note_id" CHECK("note_id" IS NOT NULL)
);
--> statement-breakpoint
INSERT INTO `__new_note_contents`(`note_id`, `doc`, `markdown`, `content_enc`) SELECT `note_id`, `doc`, `markdown`, `content_enc` FROM `note_contents`;--> statement-breakpoint
DROP TABLE `note_contents`;--> statement-breakpoint
ALTER TABLE `__new_note_contents` RENAME TO `note_contents`;--> statement-breakpoint
CREATE TABLE `__new_shares` (
	`id` text PRIMARY KEY,
	`note_id` text NOT NULL,
	`token_hash` text NOT NULL,
	`password_verifier` text,
	`expires_at` integer NOT NULL,
	`max_views` integer,
	`view_count` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	CONSTRAINT "shares_id" CHECK("id" IS NOT NULL)
);
--> statement-breakpoint
INSERT INTO `__new_shares`(`id`, `note_id`, `token_hash`, `password_verifier`, `expires_at`, `max_views`, `view_count`, `created_at`) SELECT `id`, `note_id`, `token_hash`, `password_verifier`, `expires_at`, `max_views`, `view_count`, `created_at` FROM `shares`;--> statement-breakpoint
DROP TABLE `shares`;--> statement-breakpoint
ALTER TABLE `__new_shares` RENAME TO `shares`;--> statement-breakpoint
CREATE TABLE `__new_uploads` (
	`attachment_id` text PRIMARY KEY,
	`r2_upload_id` text NOT NULL,
	`part_size` integer NOT NULL,
	`total_parts` integer NOT NULL,
	`parts` text DEFAULT '{}' NOT NULL,
	`created_at` integer NOT NULL,
	`expires_at` integer NOT NULL,
	CONSTRAINT "uploads_attachment_id" CHECK("attachment_id" IS NOT NULL)
);
--> statement-breakpoint
INSERT INTO `__new_uploads`(`attachment_id`, `r2_upload_id`, `part_size`, `total_parts`, `parts`, `created_at`, `expires_at`) SELECT `attachment_id`, `r2_upload_id`, `part_size`, `total_parts`, `parts`, `created_at`, `expires_at` FROM `uploads`;--> statement-breakpoint
DROP TABLE `uploads`;--> statement-breakpoint
ALTER TABLE `__new_uploads` RENAME TO `uploads`;--> statement-breakpoint
CREATE TABLE `__new_vault_keyslots` (
	`id` text PRIMARY KEY,
	`kind` text NOT NULL,
	`passkey_id` text,
	`prf_salt` text,
	`wrapped_vk` text NOT NULL,
	`created_at` integer NOT NULL,
	CONSTRAINT "vault_keyslots_id" CHECK("id" IS NOT NULL)
);
--> statement-breakpoint
INSERT INTO `__new_vault_keyslots`(`id`, `kind`, `passkey_id`, `prf_salt`, `wrapped_vk`, `created_at`) SELECT `id`, `kind`, `passkey_id`, `prf_salt`, `wrapped_vk`, `created_at` FROM `vault_keyslots`;--> statement-breakpoint
DROP TABLE `vault_keyslots`;--> statement-breakpoint
ALTER TABLE `__new_vault_keyslots` RENAME TO `vault_keyslots`;--> statement-breakpoint
CREATE INDEX `note_attachments_rev` ON `note_attachments` (`attachment_id`);--> statement-breakpoint
CREATE INDEX `shares_note` ON `shares` (`note_id`);--> statement-breakpoint
CREATE INDEX `shares_expires` ON `shares` (`expires_at`);--> statement-breakpoint
CREATE INDEX `vault_keyslots_passkey` ON `vault_keyslots` (`passkey_id`);