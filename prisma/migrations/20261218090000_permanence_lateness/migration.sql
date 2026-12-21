-- CreateTable
CREATE TABLE `permanence_lateness` (
    `id` VARCHAR(191) NOT NULL,
    `eventId` VARCHAR(191) NOT NULL,
    `userId` VARCHAR(191) NOT NULL,
    `recordedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `arrivedAt` DATETIME(3) NULL,
    `excusedAt` DATETIME(3) NULL,
    `excusedById` VARCHAR(191) NULL,

    INDEX `permanence_lateness_userId_recordedAt_idx`(`userId`, `recordedAt`),
    UNIQUE INDEX `permanence_lateness_eventId_userId_key`(`eventId`, `userId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `permanence_lateness` ADD CONSTRAINT `permanence_lateness_eventId_fkey` FOREIGN KEY (`eventId`) REFERENCES `event`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `permanence_lateness` ADD CONSTRAINT `permanence_lateness_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `user`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
