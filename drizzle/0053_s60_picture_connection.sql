ALTER TABLE `ai_connection_settings` ADD `picture_connection_id` text;--> statement-breakpoint
ALTER TABLE `ai_connection_settings` ADD `picture_model` text;--> statement-breakpoint
ALTER TABLE `ai_connection_settings` ADD `teacher_pictures_allowed` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `ai_connection_settings` ADD `picture_monthly_limit` integer DEFAULT 150 NOT NULL;--> statement-breakpoint
ALTER TABLE `ai_connection_settings` ADD `picture_daily_limit` integer DEFAULT 20 NOT NULL;--> statement-breakpoint
ALTER TABLE `ai_connection_settings` ADD `picture_build_limit` integer DEFAULT 60 NOT NULL;--> statement-breakpoint
ALTER TABLE `ai_connection_usage` ADD `images` integer DEFAULT 0 NOT NULL;