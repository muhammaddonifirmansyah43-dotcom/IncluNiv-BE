-- DropForeignKey
ALTER TABLE `replacementattempt` DROP FOREIGN KEY `ReplacementAttempt_permissionId_fkey`;

-- DropIndex
DROP INDEX `ReplacementAttempt_permissionId_mentorId_key` ON `replacementattempt`;

-- AlterTable
ALTER TABLE `assignment` ADD COLUMN `classScheduleId` INTEGER NULL,
    ADD COLUMN `occurrenceDate` DATE NULL,
    ADD COLUMN `replacementLockToken` VARCHAR(36) NULL,
    ADD COLUMN `replacementLockUntil` DATETIME(3) NULL,
    ADD COLUMN `replacementOwnerProcessId` CHAR(36) NULL,
    ADD COLUMN `unfulfilledReason` VARCHAR(191) NULL;

-- AlterTable
ALTER TABLE `classschedule` ADD COLUMN `semesterId` INTEGER NULL;

-- AlterTable
ALTER TABLE `notification` ADD COLUMN `eventId` VARCHAR(100) NULL;

-- AlterTable
ALTER TABLE `permission` ADD COLUMN `idempotencyKey` VARCHAR(64) NULL,
    ADD COLUMN `idempotencyPayloadHash` VARCHAR(64) NULL,
    MODIFY `status` ENUM('PENDING', 'REPLACEMENT_PENDING', 'APPROVED', 'APPROVED_NO_REPLACEMENT') NOT NULL DEFAULT 'PENDING';

-- AlterTable
ALTER TABLE `replacementattempt` ADD COLUMN `replacementProcessId` CHAR(36) NULL,
    MODIFY `status` ENUM('OFFERED', 'DECLINED', 'ACCEPTED', 'EXPIRED', 'REJECTED', 'TRANSFERRED') NOT NULL DEFAULT 'OFFERED',
    MODIFY `permissionId` INTEGER NULL;

-- CreateTable
CREATE TABLE `Semester` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `name` VARCHAR(100) NOT NULL,
    `startDate` DATETIME(3) NOT NULL,
    `endDate` DATETIME(3) NOT NULL,
    `status` ENUM('ACTIVE', 'INACTIVE') NOT NULL DEFAULT 'INACTIVE',
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `Semester_status_idx`(`status`),
    INDEX `Semester_startDate_endDate_idx`(`startDate`, `endDate`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `ReplacementProcess` (
    `id` CHAR(36) NOT NULL,
    `assignmentId` INTEGER NOT NULL,
    `permissionId` INTEGER NULL,
    `triggerType` ENUM('PERMISSION', 'ACTIVITY_CONFLICT') NOT NULL,
    `triggerEventId` VARCHAR(100) NOT NULL,
    `status` ENUM('PENDING', 'PROCESSING', 'RETRY_WAIT', 'REPLACED', 'RELEASED_WITHOUT_REPLACEMENT', 'SUPERSEDED') NOT NULL DEFAULT 'PENDING',
    `processLockToken` VARCHAR(36) NULL,
    `processLockUntil` DATETIME(3) NULL,
    `nextRetryAt` DATETIME(3) NULL,
    `technicalRetryMentorId` INTEGER NULL,
    `technicalRetryCount` INTEGER NOT NULL DEFAULT 0,
    `technicalRecoveryPending` BOOLEAN NOT NULL DEFAULT false,
    `completedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `ReplacementProcess_status_nextRetryAt_idx`(`status`, `nextRetryAt`),
    INDEX `ReplacementProcess_assignmentId_status_idx`(`assignmentId`, `status`),
    INDEX `ReplacementProcess_permissionId_idx`(`permissionId`),
    INDEX `ReplacementProcess_technicalRetryMentorId_idx`(`technicalRetryMentorId`),
    UNIQUE INDEX `ReplacementProcess_triggerType_triggerEventId_key`(`triggerType`, `triggerEventId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `ReplacementProcessCandidateSnapshot` (
    `replacementProcessId` CHAR(36) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    PRIMARY KEY (`replacementProcessId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `ReplacementProcessCandidate` (
    `replacementProcessId` CHAR(36) NOT NULL,
    `mentorId` INTEGER NOT NULL,
    `position` INTEGER NOT NULL,

    INDEX `ReplacementProcessCandidate_mentorId_idx`(`mentorId`),
    UNIQUE INDEX `ReplacementProcessCandidate_replacementProcessId_position_key`(`replacementProcessId`, `position`),
    PRIMARY KEY (`replacementProcessId`, `mentorId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `AssignmentMentorHistory` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `assignmentId` INTEGER NOT NULL,
    `oldMentorId` INTEGER NULL,
    `newMentorId` INTEGER NOT NULL,
    `replacementProcessId` CHAR(36) NOT NULL,
    `transferredAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `AssignmentMentorHistory_replacementProcessId_key`(`replacementProcessId`),
    INDEX `AssignmentMentorHistory_assignmentId_transferredAt_idx`(`assignmentId`, `transferredAt`),
    INDEX `AssignmentMentorHistory_oldMentorId_idx`(`oldMentorId`),
    INDEX `AssignmentMentorHistory_newMentorId_idx`(`newMentorId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `InitialMatchingProcess` (
    `id` CHAR(36) NOT NULL,
    `assignmentId` INTEGER NOT NULL,
    `status` ENUM('PENDING', 'PROCESSING', 'RETRY_WAIT', 'COMPLETED') NOT NULL DEFAULT 'PENDING',
    `processLockToken` VARCHAR(36) NULL,
    `processLockUntil` DATETIME(3) NULL,
    `nextRetryAt` DATETIME(3) NULL,
    `completedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `InitialMatchingProcess_assignmentId_key`(`assignmentId`),
    INDEX `InitialMatchingProcess_status_nextRetryAt_idx`(`status`, `nextRetryAt`),
    INDEX `InitialMatchingProcess_status_processLockUntil_idx`(`status`, `processLockUntil`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `OutboxEvent` (
    `id` CHAR(36) NOT NULL,
    `eventId` VARCHAR(100) NOT NULL,
    `eventType` VARCHAR(60) NOT NULL,
    `payload` JSON NOT NULL,
    `status` ENUM('PENDING', 'PROCESSING', 'RETRY_WAIT', 'COMPLETED', 'CANCELLED', 'FAILED') NOT NULL DEFAULT 'PENDING',
    `scheduledAt` DATETIME(3) NULL,
    `claimToken` VARCHAR(36) NULL,
    `claimUntil` DATETIME(3) NULL,
    `attemptCount` INTEGER NOT NULL DEFAULT 0,
    `nextRetryAt` DATETIME(3) NULL,
    `lastError` TEXT NULL,
    `processedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `OutboxEvent_eventId_key`(`eventId`),
    INDEX `OutboxEvent_status_nextRetryAt_idx`(`status`, `nextRetryAt`),
    INDEX `OutboxEvent_claimUntil_idx`(`claimUntil`),
    INDEX `OutboxEvent_createdAt_idx`(`createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE UNIQUE INDEX `Assignment_classScheduleId_occurrenceDate_key` ON `Assignment`(`classScheduleId`, `occurrenceDate`);

-- CreateIndex
CREATE INDEX `ClassSchedule_semesterId_userId_idx` ON `ClassSchedule`(`semesterId`, `userId`);

-- CreateIndex
CREATE UNIQUE INDEX `Notification_eventId_userId_key` ON `Notification`(`eventId`, `userId`);

-- CreateIndex
CREATE UNIQUE INDEX `Permission_mentorId_idempotencyKey_key` ON `Permission`(`mentorId`, `idempotencyKey`);

-- CreateIndex
CREATE INDEX `ReplacementAttempt_replacementProcessId_idx` ON `ReplacementAttempt`(`replacementProcessId`);

-- CreateIndex
CREATE UNIQUE INDEX `ReplacementAttempt_replacementProcessId_mentorId_key` ON `ReplacementAttempt`(`replacementProcessId`, `mentorId`);

-- AddForeignKey
ALTER TABLE `Assignment` ADD CONSTRAINT `Assignment_classScheduleId_fkey` FOREIGN KEY (`classScheduleId`) REFERENCES `ClassSchedule`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Assignment` ADD CONSTRAINT `Assignment_replacementOwnerProcessId_fkey` FOREIGN KEY (`replacementOwnerProcessId`) REFERENCES `ReplacementProcess`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ClassSchedule` ADD CONSTRAINT `ClassSchedule_semesterId_fkey` FOREIGN KEY (`semesterId`) REFERENCES `Semester`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;


-- AddForeignKey
ALTER TABLE `ReplacementAttempt` ADD CONSTRAINT `ReplacementAttempt_replacementProcessId_fkey` FOREIGN KEY (`replacementProcessId`) REFERENCES `ReplacementProcess`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ReplacementProcess` ADD CONSTRAINT `ReplacementProcess_assignmentId_fkey` FOREIGN KEY (`assignmentId`) REFERENCES `Assignment`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ReplacementProcess` ADD CONSTRAINT `ReplacementProcess_permissionId_fkey` FOREIGN KEY (`permissionId`) REFERENCES `Permission`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ReplacementProcess` ADD CONSTRAINT `ReplacementProcess_technicalRetryMentorId_fkey` FOREIGN KEY (`technicalRetryMentorId`) REFERENCES `Mentor`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ReplacementProcessCandidateSnapshot` ADD CONSTRAINT `ReplacementProcessCandidateSnapshot_replacementProcessId_fkey` FOREIGN KEY (`replacementProcessId`) REFERENCES `ReplacementProcess`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ReplacementProcessCandidate` ADD CONSTRAINT `ReplacementProcessCandidate_replacementProcessId_fkey` FOREIGN KEY (`replacementProcessId`) REFERENCES `ReplacementProcessCandidateSnapshot`(`replacementProcessId`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ReplacementProcessCandidate` ADD CONSTRAINT `ReplacementProcessCandidate_mentorId_fkey` FOREIGN KEY (`mentorId`) REFERENCES `Mentor`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `AssignmentMentorHistory` ADD CONSTRAINT `AssignmentMentorHistory_assignmentId_fkey` FOREIGN KEY (`assignmentId`) REFERENCES `Assignment`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `AssignmentMentorHistory` ADD CONSTRAINT `AssignmentMentorHistory_oldMentorId_fkey` FOREIGN KEY (`oldMentorId`) REFERENCES `Mentor`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `AssignmentMentorHistory` ADD CONSTRAINT `AssignmentMentorHistory_newMentorId_fkey` FOREIGN KEY (`newMentorId`) REFERENCES `Mentor`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `AssignmentMentorHistory` ADD CONSTRAINT `AssignmentMentorHistory_replacementProcessId_fkey` FOREIGN KEY (`replacementProcessId`) REFERENCES `ReplacementProcess`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `InitialMatchingProcess` ADD CONSTRAINT `InitialMatchingProcess_assignmentId_fkey` FOREIGN KEY (`assignmentId`) REFERENCES `Assignment`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ReplacementAttempt` ADD CONSTRAINT `ReplacementAttempt_permissionId_fkey` FOREIGN KEY (`permissionId`) REFERENCES `Permission`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
