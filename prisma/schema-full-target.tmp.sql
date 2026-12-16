-- CreateTable
CREATE TABLE `Assignment` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `studentId` INTEGER NOT NULL,
    `classScheduleId` INTEGER NULL,
    `occurrenceDate` DATE NULL,
    `mentorId` INTEGER NULL,
    `startAt` DATETIME(3) NOT NULL,
    `endAt` DATETIME(3) NOT NULL,
    `location` VARCHAR(191) NULL,
    `status` ENUM('PENDING', 'ACCEPTED', 'ONGOING', 'COMPLETED', 'CANCELLED', 'UNFULFILLED') NOT NULL DEFAULT 'PENDING',
    `mentorAcceptedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,
    `replacementOwnerProcessId` CHAR(36) NULL,
    `replacementLockToken` VARCHAR(36) NULL,
    `replacementLockUntil` DATETIME(3) NULL,
    `unfulfilledReason` VARCHAR(191) NULL,

    INDEX `Assignment_mentorId_startAt_idx`(`mentorId`, `startAt`),
    INDEX `Assignment_studentId_startAt_idx`(`studentId`, `startAt`),
    UNIQUE INDEX `Assignment_classScheduleId_occurrenceDate_key`(`classScheduleId`, `occurrenceDate`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `Attendance` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `assignmentId` INTEGER NOT NULL,
    `confirmedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `notes` TEXT NULL,

    UNIQUE INDEX `Attendance_assignmentId_key`(`assignmentId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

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
CREATE TABLE `ClassSchedule` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `userId` INTEGER NOT NULL,
    `semesterId` INTEGER NULL,
    `courseName` VARCHAR(191) NOT NULL,
    `dayOfWeek` INTEGER NOT NULL,
    `startTime` VARCHAR(191) NOT NULL,
    `endTime` VARCHAR(191) NOT NULL,
    `location` VARCHAR(191) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `ClassSchedule_userId_dayOfWeek_idx`(`userId`, `dayOfWeek`),
    INDEX `ClassSchedule_semesterId_userId_idx`(`semesterId`, `userId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `Mentor` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `userId` INTEGER NOT NULL,
    `studentCode` VARCHAR(191) NULL,
    `department` VARCHAR(191) NULL,
    `skills` TEXT NULL,

    UNIQUE INDEX `Mentor_userId_key`(`userId`),
    UNIQUE INDEX `Mentor_studentCode_key`(`studentCode`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `Notification` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `userId` INTEGER NOT NULL,
    `title` VARCHAR(191) NOT NULL,
    `body` TEXT NOT NULL,
    `type` VARCHAR(50) NULL,
    `referenceId` INTEGER NULL,
    `eventId` VARCHAR(100) NULL,
    `readAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `Notification_userId_readAt_idx`(`userId`, `readAt`),
    UNIQUE INDEX `Notification_eventId_userId_key`(`eventId`, `userId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `Permission` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `mentorId` INTEGER NOT NULL,
    `assignmentId` INTEGER NULL,
    `reason` TEXT NOT NULL,
    `startAt` DATETIME(3) NOT NULL,
    `endAt` DATETIME(3) NOT NULL,
    `status` ENUM('PENDING', 'REPLACEMENT_PENDING', 'APPROVED', 'APPROVED_NO_REPLACEMENT') NOT NULL DEFAULT 'PENDING',
    `processStatus` ENUM('CHECKING', 'SEARCHING', 'FINALIZING', 'COMPLETED', 'NO_REPLACEMENT') NOT NULL DEFAULT 'CHECKING',
    `processToken` VARCHAR(36) NULL,
    `idempotencyKey` VARCHAR(64) NULL,
    `idempotencyPayloadHash` VARCHAR(64) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `Permission_assignmentId_status_idx`(`assignmentId`, `status`),
    INDEX `Permission_mentorId_fkey`(`mentorId`),
    UNIQUE INDEX `Permission_mentorId_idempotencyKey_key`(`mentorId`, `idempotencyKey`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `Student` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `userId` INTEGER NOT NULL,
    `studentCode` VARCHAR(191) NULL,
    `department` VARCHAR(191) NULL,
    `supportNeeds` TEXT NULL,
    `disabilityType` VARCHAR(191) NULL,

    UNIQUE INDEX `Student_userId_key`(`userId`),
    UNIQUE INDEX `Student_studentCode_key`(`studentCode`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `User` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `fullName` VARCHAR(191) NOT NULL,
    `email` VARCHAR(191) NOT NULL,
    `passwordHash` VARCHAR(191) NOT NULL,
    `role` ENUM('STUDENT', 'MENTOR', 'ADMIN') NOT NULL,
    `photoUrl` VARCHAR(191) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,
    `phoneNumber` VARCHAR(191) NULL,

    UNIQUE INDEX `User_email_key`(`email`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `ReplacementAttempt` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `assignmentId` INTEGER NOT NULL,
    `permissionId` INTEGER NULL,
    `mentorId` INTEGER NOT NULL,
    `replacementProcessId` CHAR(36) NULL,
    `status` ENUM('OFFERED', 'DECLINED', 'ACCEPTED', 'EXPIRED', 'REJECTED', 'TRANSFERRED') NOT NULL DEFAULT 'OFFERED',
    `offeredAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `respondedAt` DATETIME(3) NULL,

    INDEX `ReplacementAttempt_assignmentId_status_idx`(`assignmentId`, `status`),
    INDEX `ReplacementAttempt_mentorId_status_idx`(`mentorId`, `status`),
    INDEX `ReplacementAttempt_replacementProcessId_idx`(`replacementProcessId`),
    UNIQUE INDEX `ReplacementAttempt_replacementProcessId_mentorId_key`(`replacementProcessId`, `mentorId`),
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

-- AddForeignKey
ALTER TABLE `Assignment` ADD CONSTRAINT `Assignment_mentorId_fkey` FOREIGN KEY (`mentorId`) REFERENCES `Mentor`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Assignment` ADD CONSTRAINT `Assignment_studentId_fkey` FOREIGN KEY (`studentId`) REFERENCES `Student`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Assignment` ADD CONSTRAINT `Assignment_classScheduleId_fkey` FOREIGN KEY (`classScheduleId`) REFERENCES `ClassSchedule`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Assignment` ADD CONSTRAINT `Assignment_replacementOwnerProcessId_fkey` FOREIGN KEY (`replacementOwnerProcessId`) REFERENCES `ReplacementProcess`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Attendance` ADD CONSTRAINT `Attendance_assignmentId_fkey` FOREIGN KEY (`assignmentId`) REFERENCES `Assignment`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ClassSchedule` ADD CONSTRAINT `ClassSchedule_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ClassSchedule` ADD CONSTRAINT `ClassSchedule_semesterId_fkey` FOREIGN KEY (`semesterId`) REFERENCES `Semester`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Mentor` ADD CONSTRAINT `Mentor_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Notification` ADD CONSTRAINT `Notification_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Permission` ADD CONSTRAINT `Permission_assignmentId_fkey` FOREIGN KEY (`assignmentId`) REFERENCES `Assignment`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Permission` ADD CONSTRAINT `Permission_mentorId_fkey` FOREIGN KEY (`mentorId`) REFERENCES `Mentor`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Student` ADD CONSTRAINT `Student_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ReplacementAttempt` ADD CONSTRAINT `ReplacementAttempt_assignmentId_fkey` FOREIGN KEY (`assignmentId`) REFERENCES `Assignment`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ReplacementAttempt` ADD CONSTRAINT `ReplacementAttempt_permissionId_fkey` FOREIGN KEY (`permissionId`) REFERENCES `Permission`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ReplacementAttempt` ADD CONSTRAINT `ReplacementAttempt_mentorId_fkey` FOREIGN KEY (`mentorId`) REFERENCES `Mentor`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ReplacementAttempt` ADD CONSTRAINT `ReplacementAttempt_replacementProcessId_fkey` FOREIGN KEY (`replacementProcessId`) REFERENCES `ReplacementProcess`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `PasswordResetToken` ADD CONSTRAINT `PasswordResetToken_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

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
