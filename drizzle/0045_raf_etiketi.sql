CREATE TABLE `label_prints` (
	`product_id` text NOT NULL,
	`tur` text NOT NULL,
	`price` integer NOT NULL,
	`old_price` integer,
	`old_source` text,
	`copies` integer NOT NULL,
	`user_id` text,
	`at` integer NOT NULL,
	PRIMARY KEY(`product_id`, `tur`),
	FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON UPDATE no action ON DELETE cascade
);
