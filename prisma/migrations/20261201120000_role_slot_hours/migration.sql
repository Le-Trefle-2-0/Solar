-- A slot's own hours inside its permanence, instead of only "first half" or "second half"
ALTER TABLE `role_slot` ADD COLUMN `startsAt` DATETIME(3) NULL,
    ADD COLUMN `endsAt` DATETIME(3) NULL;

-- Existing halves get their hours (the middle of the permanence, to the second)
UPDATE `role_slot` rs
    JOIN `event` e ON e.`id` = rs.`eventId`
SET rs.`startsAt` = IF(rs.`part` = 'second',
                       TIMESTAMPADD(SECOND, TIMESTAMPDIFF(SECOND, e.`start`, e.`end`) DIV 2, e.`start`),
                       e.`start`),
    rs.`endsAt`   = IF(rs.`part` = 'first',
                       TIMESTAMPADD(SECOND, TIMESTAMPDIFF(SECOND, e.`start`, e.`end`) DIV 2, e.`start`),
                       e.`end`)
WHERE rs.`part` IN ('first', 'second');
