ALTER TABLE `student_links` ADD `first_visit_at` integer;--> statement-breakpoint
UPDATE `student_links` SET `first_visit_at` = `last_used_at` WHERE `last_used_at` IS NOT NULL;
