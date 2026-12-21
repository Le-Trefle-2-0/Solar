-- Recruitment: message templates, the person's private link, withdrawal and invitation, interview slots
-- AlterTable
ALTER TABLE `recruitment` ADD COLUMN `memberRole` VARCHAR(191) NULL,
    ADD COLUMN `messageTemplates` JSON NULL;

-- AlterTable
ALTER TABLE `recruitment_application` ADD COLUMN `invitedAt` DATETIME(3) NULL,
    ADD COLUMN `withdrawnAt` DATETIME(3) NULL;

-- CreateTable
CREATE TABLE `recruitment_interview_slot` (
    `id` VARCHAR(191) NOT NULL,
    `recruitmentId` VARCHAR(191) NOT NULL,
    `startsAt` DATETIME(3) NOT NULL,
    `durationMin` INTEGER NOT NULL,
    `interviewerId` VARCHAR(191) NULL,
    `applicationId` VARCHAR(191) NULL,
    `bookedAt` DATETIME(3) NULL,
    `reminderSentAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `recruitment_interview_slot_applicationId_key`(`applicationId`),
    INDEX `recruitment_interview_slot_recruitmentId_startsAt_idx`(`recruitmentId`, `startsAt`),
    INDEX `recruitment_interview_slot_startsAt_idx`(`startsAt`),
    INDEX `recruitment_interview_slot_interviewerId_idx`(`interviewerId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `recruitment_interview_slot` ADD CONSTRAINT `recruitment_interview_slot_recruitmentId_fkey` FOREIGN KEY (`recruitmentId`) REFERENCES `recruitment`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `recruitment_interview_slot` ADD CONSTRAINT `recruitment_interview_slot_interviewerId_fkey` FOREIGN KEY (`interviewerId`) REFERENCES `user`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `recruitment_interview_slot` ADD CONSTRAINT `recruitment_interview_slot_applicationId_fkey` FOREIGN KEY (`applicationId`) REFERENCES `recruitment_application`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
