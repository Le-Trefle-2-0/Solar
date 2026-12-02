-- When volunteers last signed in, and when they were last reminded: to spot accounts that no longer come
ALTER TABLE `user`
    ADD COLUMN `lastLoginAt` DATETIME(3) NULL,
    ADD COLUMN `lastReminderAt` DATETIME(3) NULL;

-- Dates marked on the engagement statistics (a recruitment campaign, a new training…)
CREATE TABLE `engagement_marker` (
    `id` VARCHAR(191) NOT NULL,
    `date` DATETIME(3) NOT NULL,
    `label` VARCHAR(120) NOT NULL,
    `createdById` VARCHAR(191) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `engagement_marker_date_idx`(`date`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- Documents every volunteer signs (statutes, internal rules…), and the signatures
CREATE TABLE `member_document` (
    `id` VARCHAR(191) NOT NULL,
    `title` VARCHAR(160) NOT NULL,
    `fileId` VARCHAR(191) NOT NULL,
    `version` INTEGER NOT NULL DEFAULT 1,
    `active` BOOLEAN NOT NULL DEFAULT true,
    `createdById` VARCHAR(191) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `member_document_active_idx`(`active`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `document_acceptance` (
    `id` VARCHAR(191) NOT NULL,
    `userId` VARCHAR(191) NOT NULL,
    `documentId` VARCHAR(191) NULL,
    `privacyVersion` VARCHAR(32) NULL,
    `signatureName` VARCHAR(160) NOT NULL,
    `acceptedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `ip` VARCHAR(64) NULL,
    `userAgent` VARCHAR(255) NULL,

    UNIQUE INDEX `document_acceptance_userId_documentId_key`(`userId`, `documentId`),
    UNIQUE INDEX `document_acceptance_userId_privacyVersion_key`(`userId`, `privacyVersion`),
    INDEX `document_acceptance_userId_idx`(`userId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `document_acceptance` ADD CONSTRAINT `document_acceptance_documentId_fkey` FOREIGN KEY (`documentId`) REFERENCES `member_document`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
