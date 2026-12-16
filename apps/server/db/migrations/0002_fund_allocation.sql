-- 基金归入现有资产配置分类：沪深300/纳指100/标普500/标普红利低波50/其他科技/债券基金/黄金/现金
-- 新增列可重复执行（MariaDB 10+ 支持 IF NOT EXISTS）。
ALTER TABLE `funds` ADD COLUMN IF NOT EXISTS `allocation_key` varchar(16) DEFAULT NULL AFTER `asset_class`;

-- 已知的基金默认分类（仅在为空时填充，用户后续可手动调整）
UPDATE `funds` SET `allocation_key` = 'csi300' WHERE `allocation_key` IS NULL AND `name` REGEXP '沪深300|300ETF|300指数';
UPDATE `funds` SET `allocation_key` = 'sp500' WHERE `allocation_key` IS NULL AND `name` REGEXP '标普500|S&P ?500|SP500';
UPDATE `funds` SET `allocation_key` = 'nasdaq' WHERE `allocation_key` IS NULL AND `name` REGEXP '纳斯达克|纳指|NASDAQ';
UPDATE `funds` SET `allocation_key` = 'dividend' WHERE `allocation_key` IS NULL AND `name` REGEXP '红利|低波|股息';
UPDATE `funds` SET `allocation_key` = 'gold' WHERE `allocation_key` IS NULL AND `name` REGEXP '黄金|Gold';
UPDATE `funds` SET `allocation_key` = 'bond' WHERE `allocation_key` IS NULL AND `name` REGEXP '债券|纯债|短债|中短债|长债|利率债|信用债|可转债|固收';
UPDATE `funds` SET `allocation_key` = 'cash' WHERE `allocation_key` IS NULL AND `name` REGEXP '货币|现金管理|理财';
UPDATE `funds` SET `allocation_key` = 'bond' WHERE `allocation_key` IS NULL AND `asset_class` IN ('bond_cn','bond_us');
UPDATE `funds` SET `allocation_key` = 'gold' WHERE `allocation_key` IS NULL AND `asset_class` IN ('gold','commodity');
UPDATE `funds` SET `allocation_key` = 'nasdaq' WHERE `allocation_key` IS NULL AND `asset_class` = 'us_equity_broad';
UPDATE `funds` SET `allocation_key` = 'tech' WHERE `allocation_key` IS NULL;
