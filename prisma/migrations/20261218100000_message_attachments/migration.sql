-- CreateTable
CREATE TABLE `message_attachment` (
    `id` VARCHAR(191) NOT NULL,
    `messageId` INTEGER NULL,
    `fileId` VARCHAR(191) NOT NULL,
    `uploadedById` VARCHAR(191) NULL,
    `name` VARCHAR(255) NOT NULL,
    `mime` VARCHAR(64) NOT NULL,
    `size` INTEGER NOT NULL,
    `width` INTEGER NULL,
    `height` INTEGER NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `message_attachment_fileId_key`(`fileId`),
    INDEX `message_attachment_messageId_idx`(`messageId`),
    INDEX `message_attachment_uploadedById_createdAt_idx`(`uploadedById`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `message_attachment` ADD CONSTRAINT `message_attachment_messageId_fkey` FOREIGN KEY (`messageId`) REFERENCES `message`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `message_attachment` ADD CONSTRAINT `message_attachment_fileId_fkey` FOREIGN KEY (`fileId`) REFERENCES `file`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
