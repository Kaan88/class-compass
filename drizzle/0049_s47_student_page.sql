CREATE TABLE `student_page_settings` (
	`class_id` text NOT NULL,
	`subject_id` text NOT NULL,
	`layout` text NOT NULL,
	`simple_json` text NOT NULL,
	`full_json` text NOT NULL,
	`faces` integer NOT NULL,
	`own_goal` integer NOT NULL,
	`ways_json` text NOT NULL,
	`listen` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	PRIMARY KEY(`class_id`, `subject_id`),
	FOREIGN KEY (`class_id`) REFERENCES `classes`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`subject_id`) REFERENCES `subjects`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
ALTER TABLE `classes` ADD `student_page_start_layout` text DEFAULT 'full' NOT NULL;--> statement-breakpoint
ALTER TABLE `goals` ADD `pinned_at` integer;--> statement-breakpoint
ALTER TABLE `goals` ADD `pinned_by` text;