CREATE TABLE `quant_paper_states` (
	`id` serial AUTO_INCREMENT NOT NULL,
	`user_id` bigint unsigned NOT NULL,
	`payload` longtext NOT NULL,
	`revision` int unsigned NOT NULL DEFAULT 1,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`updated_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `quant_paper_states_id` PRIMARY KEY(`id`),
	CONSTRAINT `quant_paper_states_user_id_unique` UNIQUE(`user_id`)
);
