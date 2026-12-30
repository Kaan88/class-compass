CREATE TABLE `theme_build_jobs` (
	`seq` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`build_id` text NOT NULL,
	`picture` text NOT NULL,
	`requested_by` text,
	`request_id` text NOT NULL,
	`op_id` text,
	`state` text NOT NULL,
	`model` text,
	`prompt` text,
	`reserved_day` text,
	`refunded` integer DEFAULT false NOT NULL,
	`failure` text,
	FOREIGN KEY (`build_id`) REFERENCES `theme_builds`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`requested_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `theme_build_jobs_op_id_unique` ON `theme_build_jobs` (`op_id`);--> statement-breakpoint
CREATE INDEX `theme_build_jobs_build_idx` ON `theme_build_jobs` (`build_id`,`seq`);--> statement-breakpoint
CREATE INDEX `theme_build_jobs_queue_idx` ON `theme_build_jobs` (`state`,`seq`);--> statement-breakpoint
CREATE UNIQUE INDEX `theme_build_jobs_one_making` ON `theme_build_jobs` (`build_id`) WHERE "theme_build_jobs"."state" = 'making';--> statement-breakpoint
CREATE TABLE `theme_build_pictures` (
	`build_id` text NOT NULL,
	`picture` text NOT NULL,
	`choice` text,
	`note` text DEFAULT '' NOT NULL,
	`uploaded_after_seq` integer DEFAULT 0 NOT NULL,
	`sha` text,
	`file` text,
	`origin` text,
	PRIMARY KEY(`build_id`, `picture`),
	FOREIGN KEY (`build_id`) REFERENCES `theme_builds`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `theme_builds` (
	`id` text PRIMARY KEY NOT NULL,
	`key` text NOT NULL,
	`package_json` text NOT NULL,
	`texts_json` text NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`saved_revision` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `theme_builds_key_unique` ON `theme_builds` (`key`);