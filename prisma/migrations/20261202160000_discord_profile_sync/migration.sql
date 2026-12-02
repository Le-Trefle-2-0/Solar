-- A member's pseudo, photo and banner can follow their linked Discord account (read only: nothing
-- is sent to Discord)
ALTER TABLE `user` ADD COLUMN `discordSync` BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN `banner` LONGTEXT NULL,
    ADD COLUMN `discordAvatarHash` VARCHAR(191) NULL,
    ADD COLUMN `discordBannerHash` VARCHAR(191) NULL,
    ADD COLUMN `discordSyncedAt` DATETIME(3) NULL,
    ADD COLUMN `discordSyncError` TEXT NULL;
