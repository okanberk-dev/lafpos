CREATE TABLE `product_no_return` (
	`product_id` text PRIMARY KEY NOT NULL,
	`set_at` integer NOT NULL,
	`set_by` text,
	FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `return_items` (
	`id` text PRIMARY KEY NOT NULL,
	`return_id` text NOT NULL,
	`order_item_id` text NOT NULL,
	`product_id` text,
	`name` text NOT NULL,
	`qty` integer NOT NULL,
	`amount` integer NOT NULL,
	`kdv_rate` integer NOT NULL,
	`tax_code` text,
	`restock` integer NOT NULL,
	FOREIGN KEY (`return_id`) REFERENCES `returns`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`order_item_id`) REFERENCES `order_items`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `return_items_return_idx` ON `return_items` (`return_id`);--> statement-breakpoint
CREATE INDEX `return_items_item_idx` ON `return_items` (`order_item_id`);--> statement-breakpoint
CREATE TABLE `return_payments` (
	`id` text PRIMARY KEY NOT NULL,
	`return_id` text NOT NULL,
	`method_id` text NOT NULL,
	`method_name` text NOT NULL,
	`z_field` text NOT NULL,
	`kind` text NOT NULL,
	`amount` integer NOT NULL,
	`reference` text,
	FOREIGN KEY (`return_id`) REFERENCES `returns`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`method_id`) REFERENCES `payment_methods`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `return_payments_return_idx` ON `return_payments` (`return_id`);--> statement-breakpoint
CREATE TABLE `returns` (
	`id` text PRIMARY KEY NOT NULL,
	`no` integer NOT NULL,
	`order_id` text NOT NULL,
	`order_day_id` text NOT NULL,
	`day_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`user_id` text NOT NULL,
	`approver_id` text,
	`reason` text NOT NULL,
	`note` text,
	`buyer_name` text,
	`buyer_phone` text,
	`total` integer NOT NULL,
	`late` integer DEFAULT false NOT NULL,
	`training` integer DEFAULT false NOT NULL,
	`request_id` text,
	FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`order_day_id`) REFERENCES `business_days`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`day_id`) REFERENCES `business_days`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `returns_no_idx` ON `returns` (`no`);--> statement-breakpoint
CREATE INDEX `returns_order_idx` ON `returns` (`order_id`);--> statement-breakpoint
CREATE INDEX `returns_day_idx` ON `returns` (`day_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `returns_request_idx` ON `returns` (`request_id`);