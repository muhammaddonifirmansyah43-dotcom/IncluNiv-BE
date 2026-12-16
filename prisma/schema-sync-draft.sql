-- DropForeignKey
ALTER TABLE `passwordresettoken` DROP FOREIGN KEY `PasswordResetToken_userId_fkey`;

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

-- DropTable
DROP TABLE `passwordresettoken`;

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
CREATE TABLE `PasswordResetToken` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `userId` INTEGER NOT NULL,
    `tokenHash` VARCHAR(64) NOT NULL,
    `expiresAt` DATETIME(3) NOT NULL,
    `usedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `PasswordResetToken_tokenHash_key`(`tokenHash`),
    INDEX `PasswordResetToken_userId_idx`(`userId`),
    INDEX `PasswordResetToken_expiresAt_idx`(`expiresAt`),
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
    `status` ENUM('PENDING', 'PROCESSING', 'RETRY_WAIT', 'COMPLETED', 'FAILED') NOT NULL DEFAULT 'PENDING',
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
CREATE UNIQUE INDEX `Assignment_classScheduleId_occurrenceDate_key` ON `assignment`(`classScheduleId`, `occurrenceDate`);

-- CreateIndex
CREATE INDEX `classschedule_semesterId_userId_idx` ON `classschedule`(`semesterId`, `userId`);

-- CreateIndex
CREATE UNIQUE INDEX `Notification_eventId_userId_key` ON `notification`(`eventId`, `userId`);

-- CreateIndex
CREATE UNIQUE INDEX `Permission_mentorId_idempotencyKey_key` ON `permission`(`mentorId`, `idempotencyKey`);

-- CreateIndex
CREATE INDEX `replacementattempt_replacementProcessId_idx` ON `replacementattempt`(`replacementProcessId`);

-- CreateIndex
CREATE UNIQUE INDEX `replacementattempt_replacementProcessId_mentorId_key` ON `replacementattempt`(`replacementProcessId`, `mentorId`);

-- AddForeignKey
ALTER TABLE `assignment` ADD CONSTRAINT `assignment_classScheduleId_fkey` FOREIGN KEY (`classScheduleId`) REFERENCES `classschedule`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `assignment` ADD CONSTRAINT `assignment_replacementOwnerProcessId_fkey` FOREIGN KEY (`replacementOwnerProcessId`) REFERENCES `ReplacementProcess`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `classschedule` ADD CONSTRAINT `classschedule_semesterId_fkey` FOREIGN KEY (`semesterId`) REFERENCES `Semester`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `student` ADD CONSTRAINT `Student_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `user`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `replacementattempt` ADD CONSTRAINT `replacementattempt_replacementProcessId_fkey` FOREIGN KEY (`replacementProcessId`) REFERENCES `ReplacementProcess`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `PasswordResetToken` ADD CONSTRAINT `PasswordResetToken_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `user`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ReplacementProcess` ADD CONSTRAINT `ReplacementProcess_assignmentId_fkey` FOREIGN KEY (`assignmentId`) REFERENCES `assignment`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ReplacementProcess` ADD CONSTRAINT `ReplacementProcess_permissionId_fkey` FOREIGN KEY (`permissionId`) REFERENCES `permission`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ReplacementProcess` ADD CONSTRAINT `ReplacementProcess_technicalRetryMentorId_fkey` FOREIGN KEY (`technicalRetryMentorId`) REFERENCES `mentor`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ReplacementProcessCandidateSnapshot` ADD CONSTRAINT `ReplacementProcessCandidateSnapshot_replacementProcessId_fkey` FOREIGN KEY (`replacementProcessId`) REFERENCES `ReplacementProcess`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ReplacementProcessCandidate` ADD CONSTRAINT `ReplacementProcessCandidate_replacementProcessId_fkey` FOREIGN KEY (`replacementProcessId`) REFERENCES `ReplacementProcessCandidateSnapshot`(`replacementProcessId`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ReplacementProcessCandidate` ADD CONSTRAINT `ReplacementProcessCandidate_mentorId_fkey` FOREIGN KEY (`mentorId`) REFERENCES `mentor`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `AssignmentMentorHistory` ADD CONSTRAINT `AssignmentMentorHistory_assignmentId_fkey` FOREIGN KEY (`assignmentId`) REFERENCES `assignment`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `AssignmentMentorHistory` ADD CONSTRAINT `AssignmentMentorHistory_oldMentorId_fkey` FOREIGN KEY (`oldMentorId`) REFERENCES `mentor`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `AssignmentMentorHistory` ADD CONSTRAINT `AssignmentMentorHistory_newMentorId_fkey` FOREIGN KEY (`newMentorId`) REFERENCES `mentor`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `AssignmentMentorHistory` ADD CONSTRAINT `AssignmentMentorHistory_replacementProcessId_fkey` FOREIGN KEY (`replacementProcessId`) REFERENCES `ReplacementProcess`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `InitialMatchingProcess` ADD CONSTRAINT `InitialMatchingProcess_assignmentId_fkey` FOREIGN KEY (`assignmentId`) REFERENCES `assignment`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
