CREATE TABLE `provider_state` (
	`id` text PRIMARY KEY NOT NULL,
	`last_request_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `venue_cache` (
	`query_key` text PRIMARY KEY NOT NULL,
	`response_json` text NOT NULL,
	`cached_at` integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE `events` ADD `venue_address` text;--> statement-breakpoint
ALTER TABLE `events` ADD `osm_place_id` text;