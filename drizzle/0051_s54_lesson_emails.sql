CREATE TABLE `lesson_auto_end_emails` (
	`lesson_id` text NOT NULL,
	`user_id` text NOT NULL,
	`status` text NOT NULL,
	`attempted_at` integer,
	PRIMARY KEY(`lesson_id`, `user_id`),
	FOREIGN KEY (`lesson_id`) REFERENCES `lessons`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `lesson_auto_end_emails_pending` ON `lesson_auto_end_emails` (`lesson_id`) WHERE status = 'pending';