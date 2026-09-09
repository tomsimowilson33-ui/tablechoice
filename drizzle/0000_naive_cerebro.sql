CREATE TABLE `events` (
	`id` text PRIMARY KEY NOT NULL,
	`party_name` text NOT NULL,
	`party_key` text NOT NULL,
	`event_date` text NOT NULL,
	`venue_name` text NOT NULL,
	`menu_url` text,
	`starters` text NOT NULL,
	`mains` text NOT NULL,
	`desserts` text NOT NULL,
	`hot_drinks` text NOT NULL,
	`access_salt` text NOT NULL,
	`access_hash` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_events_party_date` ON `events` (`party_key`,`event_date`);--> statement-breakpoint
CREATE TABLE `orders` (
	`id` text PRIMARY KEY NOT NULL,
	`event_id` text NOT NULL,
	`guest_name` text NOT NULL,
	`guest_key` text NOT NULL,
	`starter` text NOT NULL,
	`main` text NOT NULL,
	`dessert` text NOT NULL,
	`hot_drink` text NOT NULL,
	`dietary_notes` text NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_orders_event_guest` ON `orders` (`event_id`,`guest_key`);--> statement-breakpoint
CREATE INDEX `idx_orders_event_id` ON `orders` (`event_id`);--> statement-breakpoint
PRAGMA optimize;
