-- 定投期次撤销记录：source=plan 的交易被撤销后，定时任务不会再为该期补记买入。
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
