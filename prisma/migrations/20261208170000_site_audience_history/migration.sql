-- Audience du site › Historique: the visits counted by counter.dev before, imported from its CSV
-- export. Counts only: visits per day, and the whole history's totals by dimension.
CREATE TABLE `site_history_day` (
    `day` VARCHAR(10) NOT NULL,
    `visits` INTEGER NOT NULL,
    `importedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    PRIMARY KEY (`day`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `site_history_total` (
    `dimension` VARCHAR(20) NOT NULL,
    `key` VARCHAR(255) NOT NULL,
    `count` INTEGER NOT NULL,

    PRIMARY KEY (`dimension`, `key`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
