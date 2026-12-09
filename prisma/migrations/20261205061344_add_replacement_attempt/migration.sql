-- CreateTable
CREATE TABLE `ReplacementAttempt` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `assignmentId` INTEGER NOT NULL,
    `mentorId` INTEGER NOT NULL,
    `status` ENUM('OFFERED', 'DECLINED', 'ACCEPTED', 'EXPIRED') NOT NULL DEFAULT 'OFFERED',
    `offeredAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `respondedAt` DATETIME(3) NULL,

    INDEX `ReplacementAttempt_mentorId_status_idx`(`mentorId`, `status`),
    UNIQUE INDEX `ReplacementAttempt_assignmentId_mentorId_key`(`assignmentId`, `mentorId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `ReplacementAttempt` ADD CONSTRAINT `ReplacementAttempt_assignmentId_fkey` FOREIGN KEY (`assignmentId`) REFERENCES `Assignment`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ReplacementAttempt` ADD CONSTRAINT `ReplacementAttempt_mentorId_fkey` FOREIGN KEY (`mentorId`) REFERENCES `Mentor`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
