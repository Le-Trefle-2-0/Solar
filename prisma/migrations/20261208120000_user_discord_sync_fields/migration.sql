-- While a member's profile follows Discord, each field can be set by hand instead (a custom pseudo
-- while the photo still follows Discord). Every field follows by default: accounts already synced
-- keep their whole profile synced
ALTER TABLE `user` ADD COLUMN `discordSyncName` BOOLEAN NOT NULL DEFAULT true,
    ADD COLUMN `discordSyncImage` BOOLEAN NOT NULL DEFAULT true,
    ADD COLUMN `discordSyncBanner` BOOLEAN NOT NULL DEFAULT true;
