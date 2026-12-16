-- 本地 MariaDB 建表脚本
--
-- 为什么不直接用 `npm run db:push`：drizzle-kit 生成的是 `id serial AUTO_INCREMENT`，
-- 这是 MySQL 8 才接受的写法，MariaDB 会在 AUTO_INCREMENT 前报 1064 语法错误。
-- 这里按 db/schema.ts 的定义手写等价 DDL（serial = bigint unsigned auto_increment）。
--
-- 用法：
--   mariadb.exe --skip-ssl -h 127.0.0.1 -P 3307 -u app -papp_local_pw nasdaq100 < db/local-schema.sql

CREATE TABLE IF NOT EXISTS `market_snapshots` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `snapshot_key` varchar(32) NOT NULL,
  `payload` longtext NOT NULL,
  `fetched_at` timestamp NOT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `market_snapshots_snapshot_key_unique` (`snapshot_key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `users` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `unionId` varchar(255) NOT NULL,
  `name` varchar(255) DEFAULT NULL,
  `email` varchar(320) DEFAULT NULL,
  `avatar` text DEFAULT NULL,
  `role` enum('user','admin') NOT NULL DEFAULT 'user',
  `createdAt` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updatedAt` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `lastSignInAt` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `users_unionId_unique` (`unionId`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `portfolio_states` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `user_id` bigint unsigned NOT NULL,
  `payload` longtext NOT NULL,
  `revision` int unsigned NOT NULL DEFAULT 1,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `portfolio_states_user_id_unique` (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `quant_paper_states` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `user_id` bigint unsigned NOT NULL,
  `payload` longtext NOT NULL,
  `revision` int unsigned NOT NULL DEFAULT 1,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `quant_paper_states_user_id_unique` (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `funds` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `code` varchar(16) NOT NULL,
  `name` varchar(120) NOT NULL,
  `asset_class` varchar(40) NOT NULL DEFAULT 'other',
  `allocation_key` varchar(16) DEFAULT NULL,
  `category` varchar(80) NOT NULL DEFAULT '',
  `company` varchar(120) DEFAULT NULL,
  `currency` varchar(8) NOT NULL DEFAULT 'CNY',
  `nav_source` varchar(40) NOT NULL DEFAULT 'eastmoney',
  `latest_nav` double DEFAULT NULL,
  `nav_date` varchar(10) DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `funds_code_unique` (`code`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `fund_nav_history` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `fund_code` varchar(16) NOT NULL,
  `date` varchar(10) NOT NULL,
  `nav` double NOT NULL,
  `cumulative_nav` double DEFAULT NULL,
  `change_percent` double DEFAULT NULL,
  `fetched_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `fund_nav_code_date_unique` (`fund_code`, `date`),
  KEY `fund_nav_date_idx` (`date`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `fund_plans` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `user_id` bigint unsigned NOT NULL,
  `fund_code` varchar(16) NOT NULL,
  `amount` double NOT NULL,
  `frequency` varchar(16) NOT NULL,
  `weekday` int unsigned DEFAULT NULL,
  `day_of_month` int unsigned DEFAULT NULL,
  `start_date` varchar(10) NOT NULL,
  `end_date` varchar(10) DEFAULT NULL,
  `enabled` tinyint(1) NOT NULL DEFAULT 1,
  `auto_execute` tinyint(1) NOT NULL DEFAULT 1,
  `platform` varchar(60) DEFAULT NULL,
  `note` varchar(120) DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `fund_plans_user_idx` (`user_id`),
  KEY `fund_plans_fund_idx` (`fund_code`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `fund_transactions` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `user_id` bigint unsigned NOT NULL,
  `fund_code` varchar(16) NOT NULL,
  `plan_id` bigint unsigned DEFAULT NULL,
  `scheduled_date` varchar(10) DEFAULT NULL,
  `date` varchar(10) NOT NULL,
  `kind` varchar(8) NOT NULL,
  `amount` double NOT NULL,
  `shares` double NOT NULL,
  `nav` double NOT NULL,
  `fee` double NOT NULL DEFAULT 0,
  `platform` varchar(60) DEFAULT NULL,
  `note` varchar(120) DEFAULT NULL,
  `source` varchar(8) NOT NULL DEFAULT 'manual',
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `fund_tx_user_idx` (`user_id`),
  KEY `fund_tx_fund_idx` (`fund_code`),
  KEY `fund_tx_date_idx` (`date`),
  UNIQUE KEY `fund_tx_plan_schedule_unique` (`plan_id`, `scheduled_date`, `kind`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
