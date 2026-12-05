-- A permanence cancelled without being deleted (#329)
ALTER TABLE `event` ADD COLUMN `cancelledAt` DATETIME(3) NULL,
    ADD COLUMN `cancelReason` TEXT NULL;
