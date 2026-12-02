-- The volunteers' chat bridged with Discord: messages written there by someone with no linked
-- Solar account keep their Discord name and avatar
ALTER TABLE `message` ADD COLUMN `externalAuthor` JSON NULL;
