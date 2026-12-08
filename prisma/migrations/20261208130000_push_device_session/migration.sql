-- A phone's push registration belongs to the sign-in that made it: ended with it (sign-out,
-- sign-out elsewhere, password reset). Phones registered before keep NULL until the app registers again
ALTER TABLE `push_device` ADD COLUMN `sessionId` VARCHAR(191) NULL;

CREATE INDEX `push_device_sessionId_idx` ON `push_device`(`sessionId`);

ALTER TABLE `push_device` ADD CONSTRAINT `push_device_sessionId_fkey` FOREIGN KEY (`sessionId`) REFERENCES `session`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
