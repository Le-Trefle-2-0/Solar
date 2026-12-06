-- CreateTable
CREATE TABLE `bug_report` (
    `id` VARCHAR(191) NOT NULL,
    `userId` VARCHAR(191) NULL,
    `description` TEXT NOT NULL,
    `page` VARCHAR(500) NULL,
    `context` TEXT NULL,
    `screenshots` JSON NOT NULL,
    `clientLogs` LONGTEXT NULL,
    `resolvedAt` DATETIME(3) NULL,
    `resolvedById` VARCHAR(191) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `bug_report_createdAt_idx`(`createdAt`),
    INDEX `bug_report_userId_idx`(`userId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
