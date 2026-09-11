CREATE TABLE IF NOT EXISTS `menu_document_chunks` (
	`document_id` text NOT NULL,
	`chunk_index` integer NOT NULL,
	`data` text NOT NULL,
	PRIMARY KEY(`document_id`, `chunk_index`)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `menu_documents` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_user_id` text NOT NULL,
	`file_name` text NOT NULL,
	`content_type` text NOT NULL,
	`byte_size` integer NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_menu_documents_owner_user_id` ON `menu_documents` (`owner_user_id`);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `provider_daily_usage` (
	`id` text PRIMARY KEY NOT NULL,
	`usage_date` text NOT NULL,
	`request_count` integer DEFAULT 0 NOT NULL
);
