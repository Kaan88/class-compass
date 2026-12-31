CREATE TABLE `theme_designs` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`state` text NOT NULL,
	`result_json` text,
	`start_op_id` text,
	`failure` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `theme_designs_one_running` ON `theme_designs` (`user_id`) WHERE "theme_designs"."state" = 'designing';--> statement-breakpoint
ALTER TABLE `theme_builds` ADD `owner_user_id` text;--> statement-breakpoint
ALTER TABLE `theme_revisions` ADD `returned_note` text;