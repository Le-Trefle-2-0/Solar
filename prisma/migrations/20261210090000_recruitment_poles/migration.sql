-- DropForeignKey
ALTER TABLE `recruitment_interview_slot` DROP FOREIGN KEY `recruitment_interview_slot_applicationId_fkey`;

-- DropForeignKey
ALTER TABLE `recruitment_interview_slot` DROP FOREIGN KEY `recruitment_interview_slot_interviewerId_fkey`;

-- DropForeignKey
ALTER TABLE `recruitment_interview_slot` DROP FOREIGN KEY `recruitment_interview_slot_recruitmentId_fkey`;

-- DropForeignKey
ALTER TABLE `recruitment_reviewer` DROP FOREIGN KEY `recruitment_reviewer_recruitmentId_fkey`;

-- DropForeignKey
ALTER TABLE `recruitment_reviewer` DROP FOREIGN KEY `recruitment_reviewer_userId_fkey`;

-- AlterTable
ALTER TABLE `recruitment` ADD COLUMN `categoryId` VARCHAR(191) NULL,
    ADD COLUMN `interviewDurationMin` INTEGER NOT NULL DEFAULT 30;

-- DropTable
DROP TABLE `recruitment_interview_slot`;

-- DropTable
DROP TABLE `recruitment_reviewer`;

-- CreateTable
CREATE TABLE `recruitment_category` (
    `id` VARCHAR(191) NOT NULL,
    `name` VARCHAR(100) NOT NULL,
    `order` INTEGER NOT NULL DEFAULT 0,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `recruitment_category_member` (
    `categoryId` VARCHAR(191) NOT NULL,
    `userId` VARCHAR(191) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `recruitment_category_member_userId_idx`(`userId`),
    PRIMARY KEY (`categoryId`, `userId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `recruitment_availability` (
    `id` VARCHAR(191) NOT NULL,
    `userId` VARCHAR(191) NOT NULL,
    `startsAt` DATETIME(3) NOT NULL,
    `endsAt` DATETIME(3) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `recruitment_availability_userId_startsAt_idx`(`userId`, `startsAt`),
    INDEX `recruitment_availability_endsAt_idx`(`endsAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `recruitment_interview` (
    `id` VARCHAR(191) NOT NULL,
    `recruitmentId` VARCHAR(191) NOT NULL,
    `applicationId` VARCHAR(191) NOT NULL,
    `startsAt` DATETIME(3) NOT NULL,
    `durationMin` INTEGER NOT NULL,
    `interviewerId` VARCHAR(191) NULL,
    `reminderSentAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `recruitment_interview_applicationId_key`(`applicationId`),
    INDEX `recruitment_interview_recruitmentId_startsAt_idx`(`recruitmentId`, `startsAt`),
    INDEX `recruitment_interview_startsAt_idx`(`startsAt`),
    INDEX `recruitment_interview_interviewerId_startsAt_idx`(`interviewerId`, `startsAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE INDEX `recruitment_categoryId_idx` ON `recruitment`(`categoryId`);

-- AddForeignKey
ALTER TABLE `recruitment` ADD CONSTRAINT `recruitment_categoryId_fkey` FOREIGN KEY (`categoryId`) REFERENCES `recruitment_category`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `recruitment_category_member` ADD CONSTRAINT `recruitment_category_member_categoryId_fkey` FOREIGN KEY (`categoryId`) REFERENCES `recruitment_category`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `recruitment_category_member` ADD CONSTRAINT `recruitment_category_member_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `user`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `recruitment_availability` ADD CONSTRAINT `recruitment_availability_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `user`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `recruitment_interview` ADD CONSTRAINT `recruitment_interview_recruitmentId_fkey` FOREIGN KEY (`recruitmentId`) REFERENCES `recruitment`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `recruitment_interview` ADD CONSTRAINT `recruitment_interview_interviewerId_fkey` FOREIGN KEY (`interviewerId`) REFERENCES `user`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `recruitment_interview` ADD CONSTRAINT `recruitment_interview_applicationId_fkey` FOREIGN KEY (`applicationId`) REFERENCES `recruitment_application`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
