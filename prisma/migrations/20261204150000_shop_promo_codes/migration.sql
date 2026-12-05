-- AlterTable
ALTER TABLE `shop_order` ADD COLUMN `discountCents` INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN `promoCode` VARCHAR(40) NULL,
    ADD COLUMN `promoCodeId` VARCHAR(191) NULL;

-- CreateTable
CREATE TABLE `shop_promo_code` (
    `id` VARCHAR(191) NOT NULL,
    `code` VARCHAR(40) NOT NULL,
    `kind` ENUM('AMOUNT', 'PERCENT') NOT NULL,
    `value` INTEGER NOT NULL,
    `includesShipping` BOOLEAN NOT NULL DEFAULT false,
    `startsAt` DATETIME(3) NULL,
    `endsAt` DATETIME(3) NULL,
    `maxUses` INTEGER NULL,
    `active` BOOLEAN NOT NULL DEFAULT true,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `shop_promo_code_code_key`(`code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE INDEX `shop_order_promoCodeId_idx` ON `shop_order`(`promoCodeId`);

-- AddForeignKey
ALTER TABLE `shop_order` ADD CONSTRAINT `shop_order_promoCodeId_fkey` FOREIGN KEY (`promoCodeId`) REFERENCES `shop_promo_code`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
