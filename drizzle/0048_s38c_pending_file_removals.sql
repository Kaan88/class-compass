CREATE TABLE `pending_file_removals` (
	`area` text NOT NULL,
	`key` text NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`area`, `key`)
);
