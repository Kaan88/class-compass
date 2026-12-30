CREATE TABLE `theme_assets` (
	`theme_key` text NOT NULL,
	`revision` integer NOT NULL,
	`slot` text NOT NULL,
	`file_id` text NOT NULL,
	`sha256` text NOT NULL,
	`lock_json` text NOT NULL,
	`origin` text NOT NULL,
	`created_by` text,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`theme_key`, `revision`, `slot`),
	FOREIGN KEY (`file_id`) REFERENCES `files`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`theme_key`,`revision`) REFERENCES `theme_revisions`(`theme_key`,`revision`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `theme_assets_file_idx` ON `theme_assets` (`file_id`);--> statement-breakpoint
CREATE INDEX `theme_assets_sha_idx` ON `theme_assets` (`sha256`);--> statement-breakpoint
CREATE TABLE `theme_revisions` (
	`theme_key` text NOT NULL,
	`revision` integer NOT NULL,
	`manifest_json` text NOT NULL,
	`retired_at` integer,
	PRIMARY KEY(`theme_key`, `revision`),
	FOREIGN KEY (`theme_key`) REFERENCES `custom_themes`(`key`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
ALTER TABLE `custom_themes` ADD `format_version` integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `custom_themes` ADD `manifest_json` text;--> statement-breakpoint
ALTER TABLE `custom_themes` ADD `revision` integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `custom_themes` ADD `published_revision` integer;