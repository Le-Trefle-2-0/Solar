-- Audience du site: the public site's own visit statistics (instead of counter.dev). No cookie, no
-- IP address: a random id per browser tab, the pages seen, where the visit came from, the kind of
-- device and the time zone's country. Erased after 25 months.
CREATE TABLE `site_visit` (
    `id` VARCHAR(40) NOT NULL,
    `startedAt` DATETIME(3) NOT NULL,
    `lastAt` DATETIME(3) NOT NULL,
    `pageCount` INTEGER NOT NULL DEFAULT 1,
    `entryPath` VARCHAR(255) NOT NULL,
    `source` VARCHAR(16) NOT NULL,
    `referrerHost` VARCHAR(100) NULL,
    `utmSource` VARCHAR(100) NULL,
    `utmMedium` VARCHAR(100) NULL,
    `utmCampaign` VARCHAR(100) NULL,
    `device` VARCHAR(10) NOT NULL,
    `browser` VARCHAR(30) NULL,
    `os` VARCHAR(30) NULL,
    `region` VARCHAR(20) NULL,
    `language` VARCHAR(5) NULL,

    INDEX `site_visit_startedAt_idx`(`startedAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `site_page_view` (
    `id` VARCHAR(191) NOT NULL,
    `visitId` VARCHAR(40) NOT NULL,
    `position` INTEGER NOT NULL,
    `path` VARCHAR(255) NOT NULL,
    `at` DATETIME(3) NOT NULL,
    `durationMs` INTEGER NULL,

    INDEX `site_page_view_at_idx`(`at`),
    INDEX `site_page_view_path_idx`(`path`),
    UNIQUE INDEX `site_page_view_visitId_position_key`(`visitId`, `position`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `site_page_view` ADD CONSTRAINT `site_page_view_visitId_fkey` FOREIGN KEY (`visitId`) REFERENCES `site_visit`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
