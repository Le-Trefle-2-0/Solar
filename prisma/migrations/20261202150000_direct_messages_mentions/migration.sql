-- Direct messages between two members: one conversation per pair, on a channel whose id starts
-- with "dm-"
CREATE TABLE `direct_conversation` (
    `channelId` VARCHAR(191) NOT NULL,
    `userAId` VARCHAR(191) NOT NULL,
    `userBId` VARCHAR(191) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `direct_conversation_userBId_idx`(`userBId`),
    UNIQUE INDEX `direct_conversation_userAId_userBId_key`(`userAId`, `userBId`),
    PRIMARY KEY (`channelId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `direct_conversation` ADD CONSTRAINT `direct_conversation_channelId_fkey` FOREIGN KEY (`channelId`) REFERENCES `channel`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- Notified of a direct message (desktop app, phone)
ALTER TABLE `notification_preference` ADD COLUMN `directMessage` BOOLEAN NOT NULL DEFAULT true;

-- Members mentioned in a message (<@userId>), counted on the channel until they read it
CREATE TABLE `message_mention` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `messageId` INTEGER NOT NULL,
    `channelId` VARCHAR(191) NOT NULL,
    `userId` VARCHAR(191) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `message_mention_userId_createdAt_idx`(`userId`, `createdAt`),
    UNIQUE INDEX `message_mention_messageId_userId_key`(`messageId`, `userId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `message_mention` ADD CONSTRAINT `message_mention_messageId_fkey` FOREIGN KEY (`messageId`) REFERENCES `message`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
