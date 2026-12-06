-- AlterTable: type, urgency and status of the reports, and the priority they are sorted by.
-- Reports sent before keep no type nor urgency (NULL) and get the middle priority (22).
ALTER TABLE `bug_report` ADD COLUMN `kind` ENUM('BLOCKING', 'ANNOYING', 'IMPROVEMENT') NULL,
    ADD COLUMN `urgency` ENUM('HIGH', 'MEDIUM', 'LOW') NULL,
    ADD COLUMN `status` ENUM('NEW', 'IN_PROGRESS', 'PLANNED', 'DEFERRED', 'RESOLVED') NOT NULL DEFAULT 'NEW',
    ADD COLUMN `priority` INTEGER NOT NULL DEFAULT 22;

-- Those already marked as dealt with are resolved
UPDATE `bug_report` SET `status` = 'RESOLVED' WHERE `resolvedAt` IS NOT NULL;

-- CreateIndex
CREATE INDEX `bug_report_status_priority_idx` ON `bug_report`(`status`, `priority`);
