ALTER TABLE `lessons` ADD `was_auto_ended` integer DEFAULT false NOT NULL;--> statement-breakpoint
UPDATE `lessons` SET `was_auto_ended` = 1 WHERE `auto_ended_at` IS NOT NULL OR `id` IN (SELECT `entity_id` FROM `audit_events` WHERE `action` = 'lesson.auto_end');
