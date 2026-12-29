-- CreateTable
CREATE TABLE `volunteer_invitation` (
    `userId` VARCHAR(191) NOT NULL,
    `sentAt` DATETIME(3) NOT NULL,
    `expiresAt` DATETIME(3) NOT NULL,
    `sentCount` INTEGER NOT NULL DEFAULT 1,
    `openedAt` DATETIME(3) NULL,
    `reminderSentAt` DATETIME(3) NULL,
    `expiredNoticeSentAt` DATETIME(3) NULL,
    `sendError` VARCHAR(300) NULL,
    `emailId` VARCHAR(64) NULL,
    `delivery` VARCHAR(16) NOT NULL DEFAULT 'sending',

    INDEX `volunteer_invitation_expiresAt_idx`(`expiresAt`),
    PRIMARY KEY (`userId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `volunteer_invitation` ADD CONSTRAINT `volunteer_invitation_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `user`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
