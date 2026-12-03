-- AlterTable
ALTER TABLE `ticket` ADD COLUMN `voiceStartedAt` DATETIME(3) NULL;

-- CreateTable
CREATE TABLE `permanence_manager` (
    `id` VARCHAR(191) NOT NULL,
    `eventId` VARCHAR(191) NOT NULL,
    `userId` VARCHAR(191) NOT NULL,
    `since` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `until` DATETIME(3) NULL,

    INDEX `permanence_manager_eventId_until_idx`(`eventId`, `until`),
    INDEX `permanence_manager_userId_idx`(`userId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `permanence_manager` ADD CONSTRAINT `permanence_manager_eventId_fkey` FOREIGN KEY (`eventId`) REFERENCES `event`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `permanence_manager` ADD CONSTRAINT `permanence_manager_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `user`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
