ALTER TABLE `products` ADD `site_menu_id` text;--> statement-breakpoint
ALTER TABLE `products` ADD `ext_rev` integer;--> statement-breakpoint
ALTER TABLE `products` ADD `ext_removed_at` integer;--> statement-breakpoint
CREATE UNIQUE INDEX `products_site_menu_idx` ON `products` (`site_menu_id`) WHERE site_menu_id IS NOT NULL;