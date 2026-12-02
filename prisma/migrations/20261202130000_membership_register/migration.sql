-- The register of former volunteers: kept when an account is closed, with its signatures, for
-- 5 years after the departure (then erased by the API's retention job)
CREATE TABLE `membership_record` (
    `id` VARCHAR(191) NOT NULL,
    `userId` VARCHAR(191) NOT NULL,
    `name` VARCHAR(191) NOT NULL,
    `email` VARCHAR(191) NOT NULL,
    `firstName` VARCHAR(191) NULL,
    `lastName` VARCHAR(191) NULL,
    `joinedAt` DATETIME(3) NOT NULL,
    `leftAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `closedById` VARCHAR(191) NULL,
    `purgeAfter` DATETIME(3) NOT NULL,

    UNIQUE INDEX `membership_record_userId_key`(`userId`),
    INDEX `membership_record_purgeAfter_idx`(`purgeAfter`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
