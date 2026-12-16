-- 现金账户：定投执行时自动扣减，撤销/重置时退回；只保留余额和定期校准。
ALTER TABLE `fund_transactions`
  ADD COLUMN `cash_applied` tinyint(1) NOT NULL DEFAULT 0 AFTER `source`;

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
