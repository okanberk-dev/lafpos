ALTER TABLE `products` ADD `sku` text;--> statement-breakpoint
ALTER TABLE `products` ADD `group_code` text;--> statement-breakpoint
ALTER TABLE `products` ADD `attributes` text;--> statement-breakpoint
ALTER TABLE `products` ADD `sale_unit` text;--> statement-breakpoint
ALTER TABLE `products` ADD `list_price` integer;--> statement-breakpoint
CREATE INDEX `products_barcode_idx` ON `products` (`barcode`) WHERE barcode IS NOT NULL;--> statement-breakpoint
CREATE INDEX `products_sku_idx` ON `products` (`sku`) WHERE sku IS NOT NULL;--> statement-breakpoint
CREATE INDEX `products_group_code_idx` ON `products` (`group_code`) WHERE group_code IS NOT NULL;