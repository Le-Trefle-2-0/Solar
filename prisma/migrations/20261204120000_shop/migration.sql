-- CreateTable
CREATE TABLE `shop_product` (
    `id` VARCHAR(191) NOT NULL,
    `slug` VARCHAR(120) NOT NULL,
    `name` VARCHAR(200) NOT NULL,
    `description` TEXT NOT NULL,
    `active` BOOLEAN NOT NULL DEFAULT false,
    `order` INTEGER NOT NULL DEFAULT 0,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `shop_product_slug_key`(`slug`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `shop_product_variant` (
    `id` VARCHAR(191) NOT NULL,
    `productId` VARCHAR(191) NOT NULL,
    `name` VARCHAR(120) NOT NULL DEFAULT '',
    `priceCents` INTEGER NOT NULL,
    `stock` INTEGER NULL,
    `order` INTEGER NOT NULL DEFAULT 0,

    INDEX `shop_product_variant_productId_idx`(`productId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `shop_product_image` (
    `id` VARCHAR(191) NOT NULL,
    `productId` VARCHAR(191) NOT NULL,
    `fileId` VARCHAR(191) NOT NULL,
    `alt` VARCHAR(200) NOT NULL DEFAULT '',
    `order` INTEGER NOT NULL DEFAULT 0,

    UNIQUE INDEX `shop_product_image_fileId_key`(`fileId`),
    INDEX `shop_product_image_productId_idx`(`productId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `shop_order` (
    `id` VARCHAR(191) NOT NULL,
    `reference` VARCHAR(16) NOT NULL,
    `accessToken` VARCHAR(64) NOT NULL,
    `status` ENUM('PENDING', 'PAID', 'SHIPPED', 'COMPLETED', 'CANCELLED') NOT NULL DEFAULT 'PENDING',
    `email` VARCHAR(255) NOT NULL,
    `firstName` VARCHAR(100) NOT NULL,
    `lastName` VARCHAR(100) NOT NULL,
    `phone` VARCHAR(40) NULL,
    `delivery` ENUM('SHIPPING', 'PICKUP') NOT NULL,
    `addressLine1` VARCHAR(255) NULL,
    `addressLine2` VARCHAR(255) NULL,
    `postalCode` VARCHAR(20) NULL,
    `city` VARCHAR(120) NULL,
    `country` VARCHAR(80) NULL,
    `comment` TEXT NULL,
    `internalNote` TEXT NULL,
    `itemsCents` INTEGER NOT NULL,
    `shippingCents` INTEGER NOT NULL,
    `totalCents` INTEGER NOT NULL,
    `helloassoIntentId` INTEGER NULL,
    `helloassoOrderId` INTEGER NULL,
    `paidAt` DATETIME(3) NULL,
    `shippedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `shop_order_reference_key`(`reference`),
    UNIQUE INDEX `shop_order_helloassoIntentId_key`(`helloassoIntentId`),
    INDEX `shop_order_status_createdAt_idx`(`status`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `shop_order_item` (
    `id` VARCHAR(191) NOT NULL,
    `orderId` VARCHAR(191) NOT NULL,
    `variantId` VARCHAR(191) NULL,
    `productName` VARCHAR(200) NOT NULL,
    `variantName` VARCHAR(120) NOT NULL DEFAULT '',
    `unitPriceCents` INTEGER NOT NULL,
    `quantity` INTEGER NOT NULL,

    INDEX `shop_order_item_orderId_idx`(`orderId`),
    INDEX `shop_order_item_variantId_idx`(`variantId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `shop_product_variant` ADD CONSTRAINT `shop_product_variant_productId_fkey` FOREIGN KEY (`productId`) REFERENCES `shop_product`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `shop_product_image` ADD CONSTRAINT `shop_product_image_productId_fkey` FOREIGN KEY (`productId`) REFERENCES `shop_product`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `shop_order_item` ADD CONSTRAINT `shop_order_item_orderId_fkey` FOREIGN KEY (`orderId`) REFERENCES `shop_order`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `shop_order_item` ADD CONSTRAINT `shop_order_item_variantId_fkey` FOREIGN KEY (`variantId`) REFERENCES `shop_product_variant`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
