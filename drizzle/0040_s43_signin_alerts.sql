CREATE TABLE `sign_in_events` (
	`bucket` integer NOT NULL,
	`kind` text NOT NULL,
	`count` integer DEFAULT 0 NOT NULL,
	PRIMARY KEY(`bucket`, `kind`)
);
--> statement-breakpoint
CREATE TABLE `sign_in_summaries` (
	`id` text PRIMARY KEY NOT NULL,
	`local_date` text NOT NULL,
	`from_at` integer NOT NULL,
	`to_at` integer NOT NULL,
	`total` integer NOT NULL,
	`counts_json` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `sign_in_summaries_date_uq` ON `sign_in_summaries` (`local_date`);