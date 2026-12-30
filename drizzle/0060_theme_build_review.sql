PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_ai_connection_settings` (
	`id` integer PRIMARY KEY NOT NULL,
	`default_connection_id` text,
	`default_model` text,
	`teacher_connections_allowed` integer DEFAULT false NOT NULL,
	`picture_connection_id` text,
	`picture_model` text,
	`teacher_pictures_allowed` integer DEFAULT false NOT NULL,
	`picture_monthly_limit` integer DEFAULT 150 NOT NULL,
	`picture_daily_limit` integer DEFAULT 60 NOT NULL,
	`picture_build_limit` integer DEFAULT 60 NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
INSERT INTO `__new_ai_connection_settings`("id", "default_connection_id", "default_model", "teacher_connections_allowed", "picture_connection_id", "picture_model", "teacher_pictures_allowed", "picture_monthly_limit", "picture_daily_limit", "picture_build_limit", "updated_at") SELECT "id", "default_connection_id", "default_model", "teacher_connections_allowed", "picture_connection_id", "picture_model", "teacher_pictures_allowed", "picture_monthly_limit", "picture_daily_limit", "picture_build_limit", "updated_at" FROM `ai_connection_settings`;--> statement-breakpoint
DROP TABLE `ai_connection_settings`;--> statement-breakpoint
ALTER TABLE `__new_ai_connection_settings` RENAME TO `ai_connection_settings`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
ALTER TABLE `theme_build_jobs` ADD `maker_identity` text;--> statement-breakpoint
ALTER TABLE `theme_build_jobs` ADD `after_seq` integer;--> statement-breakpoint
ALTER TABLE `theme_build_pictures` ADD `refused_file` text;--> statement-breakpoint
-- Adopt the new default once, keeping every other stored allowance.
UPDATE `ai_connection_settings` SET `picture_daily_limit` = 60 WHERE `picture_daily_limit` = 20;