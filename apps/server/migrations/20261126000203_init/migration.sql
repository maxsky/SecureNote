CREATE TABLE `auth_throttle` (
	`bucket` text PRIMARY KEY,
	`fail_count` integer NOT NULL,
	`locked_until` integer,
	`updated_at` integer NOT NULL,
	CONSTRAINT "auth_throttle_bucket" CHECK("bucket" IS NOT NULL)
);
--> statement-breakpoint
CREATE TABLE `_cas_guard` (
	`ok` integer NOT NULL,
	CONSTRAINT "cas_guard" CHECK("ok" = 1)
);
--> statement-breakpoint
CREATE TABLE `instance` (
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
CREATE TABLE `sessions` (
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
	CONSTRAINT "sessions_id" CHECK("id" IS NOT NULL)
);
--> statement-breakpoint
CREATE TABLE `sync_meta` (
	`scope` text PRIMARY KEY,
	`seq` integer NOT NULL,
	`min_valid_seq` integer DEFAULT 0 NOT NULL,
	CONSTRAINT "sync_meta_scope" CHECK("scope" IS NOT NULL AND "scope" IN ('normal', 'vault'))
);
--> statement-breakpoint
CREATE TABLE `usage_daily` (
	`day` text PRIMARY KEY,
	`requests` integer DEFAULT 0 NOT NULL,
	`share_requests` integer DEFAULT 0 NOT NULL,
	`rows_read` integer DEFAULT 0 NOT NULL,
	`rows_written` integer DEFAULT 0 NOT NULL,
	`anon_writes` integer DEFAULT 0 NOT NULL,
	CONSTRAINT "usage_daily_day" CHECK("day" IS NOT NULL)
);
--> statement-breakpoint
CREATE INDEX `sessions_expires` ON `sessions` (`expires_at`);