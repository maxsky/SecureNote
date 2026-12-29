CREATE TABLE `known_devices` (
	`id` text PRIMARY KEY,
	`created_at` integer NOT NULL,
	`last_seen_at` integer NOT NULL,
	CONSTRAINT "known_devices_id" CHECK("id" IS NOT NULL)
);
--> statement-breakpoint
ALTER TABLE `sessions` ADD `device_id` text;