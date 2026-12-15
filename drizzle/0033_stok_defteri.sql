CREATE TABLE `stock_balances` (
	`product_id` text PRIMARY KEY NOT NULL,
	`qty` integer DEFAULT 0 NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `stock_docs_applied` (
	`panel_doc_id` integer PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`isaret` integer NOT NULL,
	`applied_at` integer NOT NULL,
	`egitim` integer DEFAULT false NOT NULL,
	`reported_at` integer
);
--> statement-breakpoint
CREATE TABLE `stock_moves` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`product_id` text NOT NULL,
	`qty` integer NOT NULL,
	`type` text NOT NULL,
	`ref` text,
	`at` integer NOT NULL,
	`effective_at` integer,
	`user_id` text,
	FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `stock_moves_product_at_idx` ON `stock_moves` (`product_id`,`at`);--> statement-breakpoint
CREATE INDEX `stock_moves_ref_idx` ON `stock_moves` (`ref`);