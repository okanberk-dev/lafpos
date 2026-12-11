ALTER TABLE `payment_methods` ADD `reference` text;--> statement-breakpoint
ALTER TABLE `payments` ADD `reference` text;--> statement-breakpoint
CREATE INDEX `payments_reference_idx` ON `payments` (`reference`);