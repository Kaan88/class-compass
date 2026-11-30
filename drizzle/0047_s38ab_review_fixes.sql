CREATE TABLE `class_point_seq` (
	`context_id` text PRIMARY KEY NOT NULL,
	`last_seq` integer NOT NULL,
	FOREIGN KEY (`context_id`) REFERENCES `teaching_contexts`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
ALTER TABLE `class_point_events` ADD `accepted_at` integer;
--> statement-breakpoint
-- Backfill (rows from before): the server's acceptance time comes from the command log, else the tap time; the counter starts at the highest number already in the ledger.
UPDATE `class_point_events` SET `accepted_at` = COALESCE((SELECT `created_at` FROM `command_log` WHERE `command_log`.`op_id` = `class_point_events`.`batch_id`), `occurred_at`) WHERE `accepted_at` IS NULL;
--> statement-breakpoint
INSERT INTO `class_point_seq` (`context_id`, `last_seq`) SELECT `context_id`, MAX(`m`) FROM (SELECT `context_id`, MAX(`seq`) AS `m` FROM `class_point_events` GROUP BY `context_id` UNION ALL SELECT `context_id`, MAX(`after_seq`) AS `m` FROM `class_point_resets` GROUP BY `context_id`) GROUP BY `context_id`;
