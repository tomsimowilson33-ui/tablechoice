ALTER TABLE `events` ADD `response_deadline` text;--> statement-breakpoint
ALTER TABLE `events` ADD `organizer_user_id` text;--> statement-breakpoint
ALTER TABLE `events` ADD `organizer_email` text;--> statement-breakpoint
ALTER TABLE `events` ADD `brand_color` text DEFAULT '#173f32' NOT NULL;--> statement-breakpoint
ALTER TABLE `events` ADD `logo_url` text;--> statement-breakpoint
CREATE INDEX `idx_events_organizer_user_id` ON `events` (`organizer_user_id`);--> statement-breakpoint
ALTER TABLE `orders` ADD `guest_email` text;