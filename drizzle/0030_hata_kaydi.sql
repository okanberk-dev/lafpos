CREATE TABLE `error_log` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`at` integer NOT NULL,
	`kaynak` text NOT NULL,
	`ileti` text NOT NULL,
	`yer` text,
	`ayrinti` text,
	`sayi` integer DEFAULT 1 NOT NULL,
	`son_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `error_log_at_idx` ON `error_log` (`at`);