DROP INDEX `theme_build_jobs_one_making`;--> statement-breakpoint
ALTER TABLE `theme_build_jobs` ADD `connection_id` text;--> statement-breakpoint
ALTER TABLE `theme_build_jobs` ADD `prompt_words` text;--> statement-breakpoint
ALTER TABLE `theme_build_jobs` ADD `reference_seq` integer;--> statement-breakpoint
ALTER TABLE `theme_build_jobs` ADD `reference_sha` text;--> statement-breakpoint
CREATE UNIQUE INDEX `theme_build_jobs_one_making` ON `theme_build_jobs` (`build_id`,`picture`) WHERE "theme_build_jobs"."state" = 'making';