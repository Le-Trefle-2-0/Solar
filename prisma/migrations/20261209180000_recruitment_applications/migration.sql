-- Applications kept in Solar: the steps they go through, the members handling them, notes and history
-- AlterTable
ALTER TABLE `recruitment` ADD COLUMN `stages` JSON NULL;

-- CreateTable
CREATE TABLE `recruitment_reviewer` (
    `recruitmentId` VARCHAR(191) NOT NULL,
    `userId` VARCHAR(191) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `recruitment_reviewer_userId_idx`(`userId`),
    PRIMARY KEY (`recruitmentId`, `userId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `recruitment_application` (
    `id` VARCHAR(191) NOT NULL,
    `recruitmentId` VARCHAR(191) NOT NULL,
    `firstName` VARCHAR(200) NOT NULL,
    `lastName` VARCHAR(200) NOT NULL,
    `email` VARCHAR(320) NOT NULL,
    `answers` JSON NOT NULL,
    `stage` VARCHAR(64) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,
    `lastContactAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `recruitment_application_recruitmentId_stage_idx`(`recruitmentId`, `stage`),
    INDEX `recruitment_application_lastContactAt_idx`(`lastContactAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `recruitment_application_event` (
    `id` VARCHAR(191) NOT NULL,
    `applicationId` VARCHAR(191) NOT NULL,
    `kind` VARCHAR(16) NOT NULL,
    `authorId` VARCHAR(191) NULL,
    `content` TEXT NULL,
    `fromStage` VARCHAR(64) NULL,
    `toStage` VARCHAR(64) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `recruitment_application_event_applicationId_createdAt_idx`(`applicationId`, `createdAt`),
    INDEX `recruitment_application_event_authorId_idx`(`authorId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `recruitment_reviewer` ADD CONSTRAINT `recruitment_reviewer_recruitmentId_fkey` FOREIGN KEY (`recruitmentId`) REFERENCES `recruitment`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `recruitment_reviewer` ADD CONSTRAINT `recruitment_reviewer_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `user`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `recruitment_application` ADD CONSTRAINT `recruitment_application_recruitmentId_fkey` FOREIGN KEY (`recruitmentId`) REFERENCES `recruitment`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `recruitment_application_event` ADD CONSTRAINT `recruitment_application_event_applicationId_fkey` FOREIGN KEY (`applicationId`) REFERENCES `recruitment_application`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `recruitment_application_event` ADD CONSTRAINT `recruitment_application_event_authorId_fkey` FOREIGN KEY (`authorId`) REFERENCES `user`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
