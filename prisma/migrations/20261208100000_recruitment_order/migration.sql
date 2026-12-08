-- Recruitments in the order chosen in the admin; existing ones keep the order they were shown in (newest first)
ALTER TABLE `recruitment` ADD COLUMN `order` INTEGER NOT NULL DEFAULT 0;

UPDATE `recruitment` r
    JOIN (SELECT `id`, ROW_NUMBER() OVER (ORDER BY `createdAt` DESC, `id`) - 1 AS `position` FROM `recruitment`) o ON o.`id` = r.`id`
SET r.`order` = o.`position`;
