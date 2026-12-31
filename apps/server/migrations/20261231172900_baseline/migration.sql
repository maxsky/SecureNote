-- 1.1.0 的完整表结构，所有实例都从这里开始（docs/16-deployment.md 第 6.2 节）。
-- 已经有这些表的实例（1.1.0）执行它什么都不改，所以都写 IF NOT EXISTS。
CREATE TABLE IF NOT EXISTS `auth_throttle` (
	`bucket` text PRIMARY KEY,
	`fail_count` integer NOT NULL,
	`locked_until` integer,
	`updated_at` integer NOT NULL,
	CONSTRAINT "auth_throttle_bucket" CHECK("bucket" IS NOT NULL)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `_cas_guard` (
	`ok` integer NOT NULL,
	CONSTRAINT "cas_guard" CHECK("ok" = 1)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `instance` (
	`id` integer PRIMARY KEY,
	`instance_id` text NOT NULL,
	`canonical_origin` text NOT NULL,
	`claimed_at` integer NOT NULL,
	`login_salt` text NOT NULL,
	`login_kdf` text NOT NULL,
	`login_verifier` text NOT NULL,
	`login_changed_at` integer NOT NULL,
	`reset_token_used` text,
	`sync_epoch` integer DEFAULT 1 NOT NULL,
	`r2_bytes_used` integer DEFAULT 0 NOT NULL,
	`r2_bytes_reserved` integer DEFAULT 0 NOT NULL,
	`r2_quota_bytes` integer NOT NULL,
	`settings` text DEFAULT '{}' NOT NULL,
	CONSTRAINT "instance_singleton" CHECK("id" = 1)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `sessions` (
	`id` text PRIMARY KEY,
	`token_hash` text NOT NULL UNIQUE,
	`kind` text NOT NULL,
	`device_name` text NOT NULL,
	`created_at` integer NOT NULL,
	`last_seen_at` integer NOT NULL,
	`expires_at` integer NOT NULL,
	`reauth_at` integer,
	`vault_unlocked_until` integer,
	`vault_unlock_started` integer,
	`device_unlock_verifier` text,
	`locked_at` integer,
	`device_id` text,
	`active_at` integer,
	`otp_unlocked_until` integer,
	`otp_unlock_started` integer,
	CONSTRAINT "sessions_id" CHECK("id" IS NOT NULL)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `usage_daily` (
	`day` text PRIMARY KEY,
	`requests` integer DEFAULT 0 NOT NULL,
	`share_requests` integer DEFAULT 0 NOT NULL,
	`rows_read` integer DEFAULT 0 NOT NULL,
	`rows_written` integer DEFAULT 0 NOT NULL,
	`anon_writes` integer DEFAULT 0 NOT NULL,
	`emails_sent` integer DEFAULT 0 NOT NULL,
	`lockout_emails` integer DEFAULT 0 NOT NULL,
	`emails_skipped` integer DEFAULT 0 NOT NULL,
	CONSTRAINT "usage_daily_day" CHECK("day" IS NOT NULL)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `folders` (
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
CREATE TABLE IF NOT EXISTS `notes` (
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
CREATE TABLE IF NOT EXISTS `tombstones` (
	`scope` text NOT NULL,
	`entity_type` text NOT NULL,
	`id` text NOT NULL,
	`change_seq` integer NOT NULL,
	`created_at` integer DEFAULT 0 NOT NULL,
	CONSTRAINT `tombstones_pk` PRIMARY KEY(`entity_type`, `id`)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `attachments` (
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
CREATE TABLE IF NOT EXISTS `r2_garbage` (
	`key` text PRIMARY KEY,
	`size` integer NOT NULL,
	`deleted_at` integer NOT NULL,
	CONSTRAINT "r2_garbage_key" CHECK("key" IS NOT NULL)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `backups` (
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
	`otp_seq` integer DEFAULT 0 NOT NULL,
	CONSTRAINT "backups_id" CHECK("id" IS NOT NULL)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `passkeys` (
	`id` text PRIMARY KEY,
	`credential_id` text NOT NULL UNIQUE,
	`public_key` text NOT NULL,
	`sign_count` integer NOT NULL,
	`transports` text,
	`name` text NOT NULL,
	`prf_capable` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	`last_used_at` integer,
	CONSTRAINT "passkeys_id" CHECK("id" IS NOT NULL)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `vault` (
	`id` integer PRIMARY KEY,
	`vk_id` text NOT NULL,
	`kdf_salt` text NOT NULL,
	`kdf_params` text NOT NULL,
	`password_verifier` text NOT NULL,
	`recovery_verifier` text NOT NULL,
	`created_at` integer NOT NULL,
	`password_changed_at` integer NOT NULL,
	CONSTRAINT "vault_singleton" CHECK("id" = 1)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `notify_marks` (
	`key` text PRIMARY KEY,
	`value` text NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT "notify_marks_key" CHECK("key" IS NOT NULL)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `known_devices` (
	`id` text PRIMARY KEY,
	`created_at` integer NOT NULL,
	`last_seen_at` integer NOT NULL,
	CONSTRAINT "known_devices_id" CHECK("id" IS NOT NULL)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `note_attachments` (
	`note_id` text NOT NULL,
	`attachment_id` text NOT NULL,
	CONSTRAINT `note_attachments_pk` PRIMARY KEY(`note_id`, `attachment_id`)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `note_contents` (
	`note_id` text PRIMARY KEY,
	`doc` text,
	`markdown` text,
	`content_enc` text,
	CONSTRAINT "note_contents_note_id" CHECK("note_id" IS NOT NULL)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `shares` (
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
CREATE TABLE IF NOT EXISTS `uploads` (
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
CREATE TABLE IF NOT EXISTS `vault_keyslots` (
	`id` text PRIMARY KEY,
	`kind` text NOT NULL,
	`passkey_id` text,
	`prf_salt` text,
	`wrapped_vk` text NOT NULL,
	`created_at` integer NOT NULL,
	CONSTRAINT "vault_keyslots_id" CHECK("id" IS NOT NULL)
);
--> statement-breakpoint
-- WITHOUT ROWID 是手工加的（Drizzle 写不出来）：主键就是表本身，插入、删除各算 1 行写入（src/db/schema.ts）
CREATE TABLE IF NOT EXISTS `applied_mutations` (
	`mutation_id` text PRIMARY KEY,
	`scope` text NOT NULL,
	`entity_type` text NOT NULL,
	`entity_id` text NOT NULL,
	`status` text NOT NULL,
	`change_seq` integer NOT NULL,
	`content_version` integer,
	`created_at` integer NOT NULL,
	CONSTRAINT "applied_mutations_mutation_id" CHECK("mutation_id" IS NOT NULL)
) WITHOUT ROWID;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `otp` (
	`id` integer PRIMARY KEY,
	`otp_id` text NOT NULL,
	`sign_alg` text NOT NULL,
	`root_public_key` text NOT NULL,
	`recovery_public_key` text NOT NULL,
	`recovery_slot` text NOT NULL,
	`created_at` integer NOT NULL,
	`rekeyed_at` integer,
	`recovery_slot_signature` text,
	CONSTRAINT "otp_singleton" CHECK("id" = 1)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `otp_items` (
	`id` text PRIMARY KEY,
	`version` integer NOT NULL,
	`data` text NOT NULL,
	`size` integer NOT NULL,
	`change_seq` integer NOT NULL,
	`mutation_id` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT "otp_items_id" CHECK("id" IS NOT NULL)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `otp_rekey_items` (
	`rekey_id` text NOT NULL,
	`id` text NOT NULL,
	`version` integer NOT NULL,
	`data` text NOT NULL,
	`size` integer NOT NULL,
	`digest` text NOT NULL,
	CONSTRAINT `otp_rekey_items_pk` PRIMARY KEY(`rekey_id`, `id`)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `otp_rekeys` (
	`id` text PRIMARY KEY,
	`session_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`expires_at` integer NOT NULL,
	CONSTRAINT "otp_rekeys_id" CHECK("id" IS NOT NULL)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `otp_transfers` (
	`id` text PRIMARY KEY,
	`session_id` text NOT NULL,
	`content` text,
	`created_at` integer NOT NULL,
	`expires_at` integer NOT NULL,
	CONSTRAINT "otp_transfers_id" CHECK("id" IS NOT NULL)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `sync_meta` (
	`scope` text PRIMARY KEY,
	`seq` integer NOT NULL,
	`min_valid_seq` integer DEFAULT 0 NOT NULL,
	CONSTRAINT "sync_meta_scope" CHECK("scope" IS NOT NULL AND "scope" IN ('normal', 'vault', 'otp'))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `sessions_expires` ON `sessions` (`expires_at`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `folders_sync` ON `folders` (`scope`,`change_seq`,`id`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `folders_parent` ON `folders` (`parent_id`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `notes_sync` ON `notes` (`scope`,`change_seq`,`id`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `notes_list` ON `notes` (`scope`,`folder_id`,`deleted_at`,"pinned" DESC,"updated_at" DESC,`id`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `tombstones_sync` ON `tombstones` (`scope`,`change_seq`,`id`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `attachments_sync` ON `attachments` (`scope`,`change_seq`,`id`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `attachments_sweep` ON `attachments` (`status`,`unreferenced_at`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `r2_garbage_due` ON `r2_garbage` (`deleted_at`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `backups_started` ON `backups` (`started_at`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `note_attachments_rev` ON `note_attachments` (`attachment_id`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `shares_note` ON `shares` (`note_id`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `shares_expires` ON `shares` (`expires_at`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `vault_keyslots_passkey` ON `vault_keyslots` (`passkey_id`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `otp_items_sync` ON `otp_items` (`change_seq`,`id`);
--> statement-breakpoint
-- 核对：1.1.0 最后加的一列要在。表是更早的结构时在这里报错，整个迁移撤回
SELECT `recovery_slot_signature` FROM `otp` LIMIT 0;
