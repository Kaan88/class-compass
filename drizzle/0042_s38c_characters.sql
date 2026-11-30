CREATE TABLE `class_point_characters` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_user_id` text NOT NULL,
	`name_json` text NOT NULL,
	FOREIGN KEY (`owner_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `class_point_characters_owner_idx` ON `class_point_characters` (`owner_user_id`);--> statement-breakpoint
CREATE TABLE `class_point_choices` (
	`context_id` text NOT NULL,
	`student_id` text NOT NULL,
	`picture_id` text NOT NULL,
	`chosen_at` integer NOT NULL,
	PRIMARY KEY(`context_id`, `student_id`),
	FOREIGN KEY (`context_id`) REFERENCES `teaching_contexts`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`student_id`) REFERENCES `students`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`picture_id`) REFERENCES `class_point_pictures`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `class_point_choices_student_idx` ON `class_point_choices` (`student_id`);--> statement-breakpoint
CREATE INDEX `class_point_choices_picture_idx` ON `class_point_choices` (`picture_id`);--> statement-breakpoint
CREATE TABLE `class_point_pictures` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_user_id` text NOT NULL,
	`file_id` text,
	`starter_key` text,
	`name_json` text NOT NULL,
	`character_id` text,
	`stage` integer,
	`starting` integer NOT NULL,
	`archived_at` integer,
	`removed_at` integer,
	FOREIGN KEY (`owner_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`file_id`) REFERENCES `files`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`character_id`) REFERENCES `class_point_characters`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "class_point_pictures_source_ck" CHECK(("class_point_pictures"."file_id" is null) != ("class_point_pictures"."starter_key" is null)),
	CONSTRAINT "class_point_pictures_stage_ck" CHECK(("class_point_pictures"."character_id" is null and "class_point_pictures"."stage" is null) or ("class_point_pictures"."character_id" is not null and "class_point_pictures"."stage" is not null and "class_point_pictures"."stage" >= 1))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `class_point_pictures_file_idx` ON `class_point_pictures` (`file_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `class_point_pictures_starter_idx` ON `class_point_pictures` (`owner_user_id`,`starter_key`);--> statement-breakpoint
CREATE TABLE `class_point_step_pictures` (
	`step_id` text NOT NULL,
	`picture_id` text NOT NULL,
	PRIMARY KEY(`step_id`, `picture_id`),
	FOREIGN KEY (`picture_id`) REFERENCES `class_point_pictures`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `class_point_step_pictures_picture_idx` ON `class_point_step_pictures` (`picture_id`);