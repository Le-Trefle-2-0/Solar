-- Digital well-being: notifications only during one's own permanences, Ne pas déranger every
-- night (22 h – 8 h by default) and on chosen days off, a private « pense à te reposer » message.
ALTER TABLE `notification_preference` ADD COLUMN `daysOff` VARCHAR(20) NOT NULL DEFAULT '',
    ADD COLUMN `onDutyOnly` BOOLEAN NOT NULL DEFAULT true,
    ADD COLUMN `quietEnd` INTEGER NOT NULL DEFAULT 480,
    ADD COLUMN `quietHours` BOOLEAN NOT NULL DEFAULT true,
    ADD COLUMN `quietStart` INTEGER NOT NULL DEFAULT 1320,
    ADD COLUMN `restReminder` BOOLEAN NOT NULL DEFAULT true,
    ADD COLUMN `restReminderAt` DATETIME(3) NULL;

-- The days a member used Solar, for their own reminder only; erased after 30 days
CREATE TABLE `active_day` (
    `userId` VARCHAR(191) NOT NULL,
    `day` DATE NOT NULL,

    INDEX `active_day_day_idx`(`day`),
    PRIMARY KEY (`userId`, `day`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- Messages written now, sent later
CREATE TABLE `scheduled_message` (
    `id` VARCHAR(191) NOT NULL,
    `channelId` VARCHAR(191) NOT NULL,
    `userId` VARCHAR(191) NOT NULL,
    `content` TEXT NOT NULL,
    `replyID` INTEGER NULL,
    `sendAt` DATETIME(3) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `scheduled_message_sendAt_idx`(`sendAt`),
    INDEX `scheduled_message_userId_channelId_idx`(`userId`, `channelId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `active_day` ADD CONSTRAINT `active_day_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `user`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `scheduled_message` ADD CONSTRAINT `scheduled_message_channelId_fkey` FOREIGN KEY (`channelId`) REFERENCES `channel`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `scheduled_message` ADD CONSTRAINT `scheduled_message_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `user`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- The team's load, aggregated (never per person), for the head of the listening department.
-- Rows with invalid JSON are left untouched.
UPDATE `role` SET `permissions` = JSON_ARRAY_APPEND(`permissions`, '$', 'management.view_team_load')
WHERE JSON_VALID(`permissions`)
  AND NOT JSON_CONTAINS(`permissions`, '"management.view_team_load"')
  AND `name` = 'Responsable pôle écoutes';
