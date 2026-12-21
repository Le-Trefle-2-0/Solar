-- AlterTable
ALTER TABLE `recruitment_interview` ADD COLUMN `teamsEventId` VARCHAR(512) NULL,
    ADD COLUMN `teamsJoinUrl` TEXT NULL,
    ADD COLUMN `teamsOrganizer` VARCHAR(320) NULL;
