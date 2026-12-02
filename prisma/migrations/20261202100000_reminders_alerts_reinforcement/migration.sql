-- More kinds of push notices, each with its own switch; reinforcement calls can be paused until a
-- date; and when the desktop app was last seen open (the phone then stays quiet about what it shows)
ALTER TABLE `notification_preference`
    ADD COLUMN `transmissionReminder` BOOLEAN NOT NULL DEFAULT true,
    ADD COLUMN `planningGaps` BOOLEAN NOT NULL DEFAULT true,
    ADD COLUMN `reinforcementCalls` BOOLEAN NOT NULL DEFAULT true,
    ADD COLUMN `reinforcementPausedUntil` DATETIME(3) NULL,
    ADD COLUMN `desktopSeenAt` DATETIME(3) NULL;

-- Notices sent at most once (a transmission still to write, a permanence missing volunteers, a
-- reinforcement call): recorded before sending, so two API instances or a restart never send one twice
CREATE TABLE `push_sent_once` (
    `key` VARCHAR(191) NOT NULL,
    `sentAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    PRIMARY KEY (`key`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
