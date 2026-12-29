-- 验证码器（M13，docs/08-data-model.md 第 13 节）：五张新表，会话和备份各加列，sync_meta 加 otp 一行。
-- sync_meta 的 CHECK 要放宽，SQLite 改不了约束，只能按它的办法重建（数据原样复制）。
-- drizzle-kit 生成的 PRAGMA foreign_keys=OFF/ON 删掉了：没有外键，D1 在事务里执行迁移，这条也不保证生效。
-- 最后给已经认领的实例补上 otp 那一行；没认领的在认领时插入（instance.repository.ts）。
CREATE TABLE `otp` (
	`id` integer PRIMARY KEY,
	`otp_id` text NOT NULL,
	`sign_alg` text NOT NULL,
	`root_public_key` text NOT NULL,
	`recovery_public_key` text NOT NULL,
	`recovery_slot` text NOT NULL,
	`created_at` integer NOT NULL,
	`rekeyed_at` integer,
	CONSTRAINT "otp_singleton" CHECK("id" = 1)
);
--> statement-breakpoint
CREATE TABLE `otp_items` (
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
CREATE TABLE `otp_rekey_items` (
	`rekey_id` text NOT NULL,
	`id` text NOT NULL,
	`version` integer NOT NULL,
	`data` text NOT NULL,
	`size` integer NOT NULL,
	`digest` text NOT NULL,
	CONSTRAINT `otp_rekey_items_pk` PRIMARY KEY(`rekey_id`, `id`)
);
--> statement-breakpoint
CREATE TABLE `otp_rekeys` (
	`id` text PRIMARY KEY,
	`session_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`expires_at` integer NOT NULL,
	CONSTRAINT "otp_rekeys_id" CHECK("id" IS NOT NULL)
);
--> statement-breakpoint
CREATE TABLE `otp_transfers` (
	`id` text PRIMARY KEY,
	`session_id` text NOT NULL,
	`content` text,
	`created_at` integer NOT NULL,
	`expires_at` integer NOT NULL,
	CONSTRAINT "otp_transfers_id" CHECK("id" IS NOT NULL)
);
--> statement-breakpoint
ALTER TABLE `backups` ADD `otp_seq` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `sessions` ADD `otp_unlocked_until` integer;--> statement-breakpoint
ALTER TABLE `sessions` ADD `otp_unlock_started` integer;--> statement-breakpoint
CREATE TABLE `__new_sync_meta` (
	`scope` text PRIMARY KEY,
	`seq` integer NOT NULL,
	`min_valid_seq` integer DEFAULT 0 NOT NULL,
	CONSTRAINT "sync_meta_scope" CHECK("scope" IS NOT NULL AND "scope" IN ('normal', 'vault', 'otp'))
);
--> statement-breakpoint
INSERT INTO `__new_sync_meta`(`scope`, `seq`, `min_valid_seq`) SELECT `scope`, `seq`, `min_valid_seq` FROM `sync_meta`;--> statement-breakpoint
DROP TABLE `sync_meta`;--> statement-breakpoint
ALTER TABLE `__new_sync_meta` RENAME TO `sync_meta`;--> statement-breakpoint
CREATE INDEX `otp_items_sync` ON `otp_items` (`change_seq`,`id`);--> statement-breakpoint
INSERT INTO `sync_meta` (`scope`, `seq`) SELECT 'otp', 0 WHERE EXISTS (SELECT 1 FROM `sync_meta` WHERE `scope` = 'normal');
