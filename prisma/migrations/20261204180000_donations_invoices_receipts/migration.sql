-- AlterTable
ALTER TABLE `shop_order` ADD COLUMN `donationCents` INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE `donation` (
    `id` VARCHAR(191) NOT NULL,
    `amountCents` INTEGER NOT NULL,
    `recurring` BOOLEAN NOT NULL DEFAULT false,
    `source` ENUM('DIRECT', 'SHOP') NOT NULL DEFAULT 'DIRECT',
    `status` ENUM('PENDING', 'PAID', 'CANCELLED') NOT NULL DEFAULT 'PENDING',
    `shopOrderId` VARCHAR(191) NULL,
    `helloassoIntentId` INTEGER NULL,
    `helloassoOrderId` INTEGER NULL,
    `email` VARCHAR(255) NULL,
    `firstName` VARCHAR(100) NULL,
    `lastName` VARCHAR(100) NULL,
    `address` VARCHAR(255) NULL,
    `postalCode` VARCHAR(20) NULL,
    `city` VARCHAR(120) NULL,
    `country` VARCHAR(80) NULL,
    `paidAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `donation_shopOrderId_key`(`shopOrderId`),
    UNIQUE INDEX `donation_helloassoIntentId_key`(`helloassoIntentId`),
    INDEX `donation_status_createdAt_idx`(`status`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `tax_receipt` (
    `id` VARCHAR(191) NOT NULL,
    `number` VARCHAR(40) NOT NULL,
    `year` INTEGER NOT NULL,
    `sequence` INTEGER NOT NULL,
    `donationId` VARCHAR(191) NULL,
    `amountCents` INTEGER NOT NULL,
    `donorName` VARCHAR(255) NOT NULL,
    `content` JSON NOT NULL,
    `issuedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `emailedAt` DATETIME(3) NULL,
    `cancelledAt` DATETIME(3) NULL,
    `cancelReason` VARCHAR(255) NULL,

    UNIQUE INDEX `tax_receipt_number_key`(`number`),
    INDEX `tax_receipt_donationId_idx`(`donationId`),
    INDEX `tax_receipt_issuedAt_idx`(`issuedAt`),
    UNIQUE INDEX `tax_receipt_year_sequence_key`(`year`, `sequence`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `invoice` (
    `id` VARCHAR(191) NOT NULL,
    `kind` ENUM('INVOICE', 'CREDIT_NOTE') NOT NULL DEFAULT 'INVOICE',
    `number` VARCHAR(40) NOT NULL,
    `year` INTEGER NOT NULL,
    `sequence` INTEGER NOT NULL,
    `shopOrderId` VARCHAR(191) NULL,
    `creditsId` VARCHAR(191) NULL,
    `totalCents` INTEGER NOT NULL,
    `buyerName` VARCHAR(255) NOT NULL,
    `content` JSON NOT NULL,
    `issuedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `emailedAt` DATETIME(3) NULL,

    UNIQUE INDEX `invoice_number_key`(`number`),
    UNIQUE INDEX `invoice_creditsId_key`(`creditsId`),
    INDEX `invoice_shopOrderId_idx`(`shopOrderId`),
    INDEX `invoice_issuedAt_idx`(`issuedAt`),
    UNIQUE INDEX `invoice_kind_year_sequence_key`(`kind`, `year`, `sequence`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `document_counter` (
    `key` VARCHAR(40) NOT NULL,
    `next` INTEGER NOT NULL DEFAULT 1,

    PRIMARY KEY (`key`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `donation` ADD CONSTRAINT `donation_shopOrderId_fkey` FOREIGN KEY (`shopOrderId`) REFERENCES `shop_order`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `tax_receipt` ADD CONSTRAINT `tax_receipt_donationId_fkey` FOREIGN KEY (`donationId`) REFERENCES `donation`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `invoice` ADD CONSTRAINT `invoice_shopOrderId_fkey` FOREIGN KEY (`shopOrderId`) REFERENCES `shop_order`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `invoice` ADD CONSTRAINT `invoice_creditsId_fkey` FOREIGN KEY (`creditsId`) REFERENCES `invoice`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
