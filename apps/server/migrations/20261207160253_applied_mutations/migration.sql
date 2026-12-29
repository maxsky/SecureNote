-- WITHOUT ROWID 是手工加的（Drizzle 写不出来）：主键就是表本身，插入、删除各算 1 行写入（src/db/schema.ts）
CREATE TABLE `applied_mutations` (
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
