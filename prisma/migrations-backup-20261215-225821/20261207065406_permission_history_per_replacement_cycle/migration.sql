-- DropForeignKey
ALTER TABLE `Permission`
DROP FOREIGN KEY `Permission_assignmentId_fkey`;

ALTER TABLE `ReplacementAttempt`
DROP FOREIGN KEY `ReplacementAttempt_assignmentId_fkey`;

-- DropIndex
DROP INDEX `Permission_assignmentId_key` ON `Permission`;

DROP INDEX `ReplacementAttempt_assignmentId_mentorId_key`
ON `ReplacementAttempt`;

-- AlterTable
ALTER TABLE `ReplacementAttempt`
ADD COLUMN `permissionId` INTEGER NOT NULL;

-- CreateIndex
CREATE INDEX `Permission_assignmentId_status_idx`
ON `Permission`(`assignmentId`, `status`);

CREATE INDEX `ReplacementAttempt_assignmentId_status_idx`
ON `ReplacementAttempt`(`assignmentId`, `status`);

CREATE UNIQUE INDEX `ReplacementAttempt_permissionId_mentorId_key`
ON `ReplacementAttempt`(`permissionId`, `mentorId`);

-- AddForeignKey
ALTER TABLE `Permission`
ADD CONSTRAINT `Permission_assignmentId_fkey`
FOREIGN KEY (`assignmentId`) REFERENCES `Assignment`(`id`)
ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE `ReplacementAttempt`
ADD CONSTRAINT `ReplacementAttempt_assignmentId_fkey`
FOREIGN KEY (`assignmentId`) REFERENCES `Assignment`(`id`)
ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE `ReplacementAttempt`
ADD CONSTRAINT `ReplacementAttempt_permissionId_fkey`
FOREIGN KEY (`permissionId`) REFERENCES `Permission`(`id`)
ON DELETE RESTRICT ON UPDATE CASCADE;