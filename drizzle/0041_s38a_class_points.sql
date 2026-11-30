CREATE TABLE `class_point_events` (
	`id` text PRIMARY KEY NOT NULL,
	`batch_id` text NOT NULL,
	`context_id` text NOT NULL,
	`lesson_id` text,
	`student_id` text NOT NULL,
	`rule_id` text NOT NULL,
	`seq` integer NOT NULL,
	`value` integer NOT NULL,
	`label_snapshot_json` text NOT NULL,
	`icon_snapshot` text NOT NULL,
	`occurred_at` integer NOT NULL,
	`local_date` text NOT NULL,
	`given_by` text NOT NULL,
	`voided_at` integer,
	`voided_by` text,
	`void_reason` text,
	FOREIGN KEY (`context_id`) REFERENCES `teaching_contexts`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`lesson_id`) REFERENCES `lessons`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`student_id`) REFERENCES `students`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`rule_id`) REFERENCES `class_point_rules`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `class_point_events_batch_student_idx` ON `class_point_events` (`batch_id`,`student_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `class_point_events_context_seq_idx` ON `class_point_events` (`context_id`,`seq`);--> statement-breakpoint
CREATE INDEX `class_point_events_student_idx` ON `class_point_events` (`student_id`,`occurred_at`);--> statement-breakpoint
CREATE INDEX `class_point_events_lesson_idx` ON `class_point_events` (`lesson_id`);--> statement-breakpoint
CREATE TABLE `class_point_resets` (
	`id` text PRIMARY KEY NOT NULL,
	`batch_id` text NOT NULL,
	`context_id` text NOT NULL,
	`student_id` text NOT NULL,
	`after_seq` integer NOT NULL,
	`reset_at` integer NOT NULL,
	`reset_by` text NOT NULL,
	`undone_at` integer,
	`undone_by` text,
	FOREIGN KEY (`context_id`) REFERENCES `teaching_contexts`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`student_id`) REFERENCES `students`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `class_point_resets_batch_student_idx` ON `class_point_resets` (`batch_id`,`student_id`);--> statement-breakpoint
CREATE INDEX `class_point_resets_context_idx` ON `class_point_resets` (`context_id`,`student_id`);--> statement-breakpoint
CREATE TABLE `class_point_rules` (
	`id` text PRIMARY KEY NOT NULL,
	`context_id` text NOT NULL,
	`default_key` text,
	`label_json` text NOT NULL,
	`icon` text NOT NULL,
	`value` integer NOT NULL,
	`sort_order` integer NOT NULL,
	`archived_at` integer,
	`created_by` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`context_id`) REFERENCES `teaching_contexts`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `class_point_rules_context_idx` ON `class_point_rules` (`context_id`);