CREATE TABLE `phone_sign_ins` (
	`id` text PRIMARY KEY NOT NULL,
	`approve_hash` text NOT NULL,
	`screen_hash` text NOT NULL,
	`code` text NOT NULL,
	`device_browser` text,
	`device_os` text,
	`status` text DEFAULT 'pending' NOT NULL,
	`approved_by` text,
	`approver_session_id` text,
	`approved_at` integer,
	`session_id` text,
	`address_hash` text NOT NULL,
	`created_at` integer NOT NULL,
	`expires_at` integer NOT NULL,
	FOREIGN KEY (`approved_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `phone_sign_ins_approve_uq` ON `phone_sign_ins` (`approve_hash`);--> statement-breakpoint
CREATE UNIQUE INDEX `phone_sign_ins_screen_uq` ON `phone_sign_ins` (`screen_hash`);--> statement-breakpoint
CREATE INDEX `phone_sign_ins_expires_idx` ON `phone_sign_ins` (`expires_at`);--> statement-breakpoint
CREATE INDEX `phone_sign_ins_approver_idx` ON `phone_sign_ins` (`approved_by`);--> statement-breakpoint
ALTER TABLE `school_settings` ADD `phone_sign_in` integer DEFAULT false NOT NULL;