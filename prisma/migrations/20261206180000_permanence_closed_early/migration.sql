-- A permanence closed before its planned end from its dashboard: `end` becomes the closing time,
-- the planned end is kept here (null when it ended as planned).
ALTER TABLE `event` ADD COLUMN `plannedEnd` DATETIME(3) NULL;
