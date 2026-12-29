CREATE TABLE `passkeys` (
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
CREATE TABLE `vault` (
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
CREATE TABLE `vault_keyslots` (
	`id` text PRIMARY KEY,
	`kind` text NOT NULL,
	`passkey_id` text,
	`prf_salt` text,
	`wrapped_vk` text NOT NULL,
	`created_at` integer NOT NULL,
	CONSTRAINT `fk_vault_keyslots_passkey_id_passkeys_id_fk` FOREIGN KEY (`passkey_id`) REFERENCES `passkeys`(`id`) ON DELETE CASCADE,
	CONSTRAINT "vault_keyslots_id" CHECK("id" IS NOT NULL)
);
--> statement-breakpoint
CREATE INDEX `vault_keyslots_passkey` ON `vault_keyslots` (`passkey_id`);