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
  `cash_applied` tinyint(1) NOT NULL DEFAULT 0,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `fund_tx_user_idx` (`user_id`),
  KEY `fund_tx_fund_idx` (`fund_code`),
  KEY `fund_tx_date_idx` (`date`),
  UNIQUE KEY `fund_tx_plan_schedule_unique` (`plan_id`, `scheduled_date`, `kind`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `cash_accounts` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `user_id` bigint unsigned NOT NULL,
  `balance` double NOT NULL DEFAULT 0,
  `calibrated_at` timestamp NULL DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `cash_account_user_unique` (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `fund_plan_skips` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `user_id` bigint unsigned NOT NULL,
  `plan_id` bigint unsigned NOT NULL,
  `scheduled_date` varchar(10) NOT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `fund_plan_skip_user_idx` (`user_id`),
  UNIQUE KEY `fund_plan_skip_plan_date_unique` (`plan_id`, `scheduled_date`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `fund_plan_pending_orders` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `user_id` bigint unsigned NOT NULL,
  `plan_id` bigint unsigned NOT NULL,
  `fund_code` varchar(16) NOT NULL,
  `scheduled_date` varchar(10) NOT NULL,
  `amount` double NOT NULL,
  `platform` varchar(60) DEFAULT NULL,
  `note` varchar(120) DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `fund_pending_user_idx` (`user_id`),
  KEY `fund_pending_fund_idx` (`fund_code`),
  UNIQUE KEY `fund_pending_plan_date_unique` (`plan_id`, `scheduled_date`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `daily_report_logs` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `user_id` bigint unsigned NOT NULL,
  `report_date` varchar(10) NOT NULL,
  `recipient` varchar(320) NOT NULL,
  `kind` varchar(16) NOT NULL,
  `status` varchar(16) NOT NULL,
  `message_id` varchar(255) DEFAULT NULL,
  `error` varchar(500) DEFAULT NULL,
  `attempted_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `sent_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `daily_report_user_date_idx` (`user_id`, `report_date`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
