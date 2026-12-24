-- AlterTable
ALTER TABLE `shop_order` ADD COLUMN `companyName` VARCHAR(200) NULL,
    ADD COLUMN `companyLegalForm` VARCHAR(100) NULL,
    ADD COLUMN `companyNumber` VARCHAR(14) NULL,
    ADD COLUMN `billingAddress` VARCHAR(255) NULL,
    ADD COLUMN `billingPostalCode` VARCHAR(20) NULL,
    ADD COLUMN `billingCity` VARCHAR(120) NULL,
    ADD COLUMN `billingCountry` VARCHAR(80) NULL;

-- AlterTable
ALTER TABLE `donation` ADD COLUMN `companyName` VARCHAR(200) NULL,
    ADD COLUMN `companyLegalForm` VARCHAR(100) NULL,
    ADD COLUMN `companyNumber` VARCHAR(14) NULL;
