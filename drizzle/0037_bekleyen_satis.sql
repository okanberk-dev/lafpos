CREATE TABLE `parked_sales` (
	`order_id` text PRIMARY KEY NOT NULL,
	`parked_at` integer NOT NULL,
	`parked_by` text NOT NULL,
	`label` text,
	FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON UPDATE no action ON DELETE cascade
);
