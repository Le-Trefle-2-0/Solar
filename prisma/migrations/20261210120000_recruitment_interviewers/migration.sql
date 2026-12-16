-- AlterTable
ALTER TABLE `recruitment` ADD COLUMN `interviewMinPeople` INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE `recruitment_availability` ADD COLUMN `seriesId` VARCHAR(64) NULL;

-- CreateTable
CREATE TABLE `recruitment_interviewer` (
    `recruitmentId` VARCHAR(191) NOT NULL,
    `userId` VARCHAR(191) NOT NULL,
    `required` BOOLEAN NOT NULL DEFAULT false,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `recruitment_interviewer_userId_idx`(`userId`),
    PRIMARY KEY (`recruitmentId`, `userId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `recruitment_interview_participant` (
    `interviewId` VARCHAR(191) NOT NULL,
    `userId` VARCHAR(191) NOT NULL,

    INDEX `recruitment_interview_participant_userId_idx`(`userId`),
    PRIMARY KEY (`interviewId`, `userId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE INDEX `recruitment_availability_seriesId_idx` ON `recruitment_availability`(`seriesId`);

-- AddForeignKey
ALTER TABLE `recruitment_interviewer` ADD CONSTRAINT `recruitment_interviewer_recruitmentId_fkey` FOREIGN KEY (`recruitmentId`) REFERENCES `recruitment`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `recruitment_interviewer` ADD CONSTRAINT `recruitment_interviewer_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `user`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `recruitment_interview_participant` ADD CONSTRAINT `recruitment_interview_participant_interviewId_fkey` FOREIGN KEY (`interviewId`) REFERENCES `recruitment_interview`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `recruitment_interview_participant` ADD CONSTRAINT `recruitment_interview_participant_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `user`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- Copy each interview's interviewer into its participants
INSERT INTO `recruitment_interview_participant` (`interviewId`, `userId`)
SELECT `id`, `interviewerId` FROM `recruitment_interview` WHERE `interviewerId` IS NOT NULL;

-- DropForeignKey
ALTER TABLE `recruitment_interview` DROP FOREIGN KEY `recruitment_interview_interviewerId_fkey`;

-- DropIndex
DROP INDEX `recruitment_interview_interviewerId_startsAt_idx` ON `recruitment_interview`;

-- AlterTable
ALTER TABLE `recruitment_interview` DROP COLUMN `interviewerId`;
