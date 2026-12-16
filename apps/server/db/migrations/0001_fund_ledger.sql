-- 基金账本：基金主数据、历史净值、定投计划与交易流水
-- 可重复执行（均为 IF NOT EXISTS）。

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
