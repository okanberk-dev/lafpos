CREATE TABLE `payment_reference_kinds` (
	`payment_id` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	FOREIGN KEY (`payment_id`) REFERENCES `payments`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
ALTER TABLE `payment_methods` ADD `reference` text;--> statement-breakpoint
ALTER TABLE `payments` ADD `reference` text;--> statement-breakpoint
CREATE INDEX `payments_reference_idx` ON `payments` (`reference`);