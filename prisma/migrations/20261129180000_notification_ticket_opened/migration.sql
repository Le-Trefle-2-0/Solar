-- New écoutes waiting, for volunteers who may assign them, while on a permanence they are registered for
ALTER TABLE `notification_preference` ADD COLUMN `ticketOpened` BOOLEAN NOT NULL DEFAULT true;
