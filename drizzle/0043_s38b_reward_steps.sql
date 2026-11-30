CREATE TABLE `class_point_reached` (
	`id` text PRIMARY KEY NOT NULL,
	`context_id` text NOT NULL,
	`student_id` text NOT NULL,
	`step_id` text NOT NULL,
	`batch_id` text,
	`reached_at` integer NOT NULL,
	`kind_snapshot` text NOT NULL,
	`threshold_snapshot` integer NOT NULL,
	`label_snapshot_json` text NOT NULL,
	`seen_at` integer,
	`privilege_state` text,
	`planned_date` text,
	`done_date` text,
	`taken_at` integer,
	`taken_by` text,
	`take_reason` text,
	FOREIGN KEY (`context_id`) REFERENCES `teaching_contexts`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`student_id`) REFERENCES `students`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`step_id`) REFERENCES `class_point_steps`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `class_point_reached_student_step_idx` ON `class_point_reached` (`student_id`,`step_id`);--> statement-breakpoint
CREATE INDEX `class_point_reached_context_idx` ON `class_point_reached` (`context_id`);--> statement-breakpoint
CREATE INDEX `class_point_reached_batch_idx` ON `class_point_reached` (`batch_id`);--> statement-breakpoint
CREATE TABLE `class_point_steps` (
	`id` text PRIMARY KEY NOT NULL,
	`context_id` text NOT NULL,
	`threshold` integer NOT NULL,
	`kind` text NOT NULL,
	`label_json` text NOT NULL,
	`archived_at` integer,
	`created_by` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`context_id`) REFERENCES `teaching_contexts`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `class_point_steps_live_threshold_uq` ON `class_point_steps` (`context_id`,`threshold`) WHERE archived_at IS NULL;--> statement-breakpoint
CREATE INDEX `class_point_steps_context_idx` ON `class_point_steps` (`context_id`);