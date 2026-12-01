-- After the registration deadline, leaving a permanence is a request a manager approves
ALTER TABLE `event_registration` ADD COLUMN `withdrawalRequestedAt` DATETIME(3) NULL;
