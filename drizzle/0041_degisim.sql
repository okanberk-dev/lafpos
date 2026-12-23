CREATE TABLE `exchanges` (
	`id` text PRIMARY KEY NOT NULL,
	`no` integer NOT NULL,
	`order_id` text NOT NULL,
	`return_id` text,
	`sale_id` text NOT NULL,
	`carried` integer NOT NULL,
	`difference` integer NOT NULL,
	`day_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`user_id` text NOT NULL,
	`approver_id` text,
	`request_id` text NOT NULL,
	`receipt` text NOT NULL,
	FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`return_id`) REFERENCES `returns`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`sale_id`) REFERENCES `orders`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`day_id`) REFERENCES `business_days`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `exchanges_no_idx` ON `exchanges` (`no`);--> statement-breakpoint
CREATE UNIQUE INDEX `exchanges_request_idx` ON `exchanges` (`request_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `exchanges_sale_idx` ON `exchanges` (`sale_id`);--> statement-breakpoint
CREATE INDEX `exchanges_order_idx` ON `exchanges` (`order_id`);--> statement-breakpoint
CREATE INDEX `exchanges_day_idx` ON `exchanges` (`day_id`);