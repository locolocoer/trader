-- 份额待确认的定投订单：创建时先扣现金，公布净值后转为正式交易。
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
