-- What each volunteer is notified about outside the app (desktop app); no row means the defaults
CREATE TABLE `notification_preference` (
    `userId` VARCHAR(191) NOT NULL,
    `ticketMessage` BOOLEAN NOT NULL DEFAULT true,
    `ticketAssigned` BOOLEAN NOT NULL DEFAULT true,
    `permanenceStart` BOOLEAN NOT NULL DEFAULT true,
    `permanenceLead` INTEGER NOT NULL DEFAULT 15,
    `updatedAt` DATETIME(3) NOT NULL,

    PRIMARY KEY (`userId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `notification_preference` ADD CONSTRAINT `notification_preference_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `user`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
