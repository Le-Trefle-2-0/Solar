-- AlterTable
ALTER TABLE `bug_report` ADD COLUMN `githubIssue` INTEGER NULL,
    ADD COLUMN `githubTitle` VARCHAR(300) NULL,
    ADD COLUMN `githubState` VARCHAR(20) NULL,
    ADD COLUMN `githubMilestone` VARCHAR(100) NULL,
    ADD COLUMN `githubCheckedAt` DATETIME(3) NULL,
    ADD COLUMN `fixedIn` VARCHAR(20) NULL;

-- AlterTable
ALTER TABLE `notification_preference` ADD COLUMN `bugReports` BOOLEAN NOT NULL DEFAULT true;

-- CreateIndex
CREATE INDEX `bug_report_githubIssue_idx` ON `bug_report`(`githubIssue`);
