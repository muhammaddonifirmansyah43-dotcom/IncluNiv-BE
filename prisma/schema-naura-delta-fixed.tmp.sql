-- AlterTable
ALTER TABLE `permission` ADD COLUMN `idempotencyKey` VARCHAR(64) NULL,
    ADD COLUMN `idempotencyPayloadHash` VARCHAR(64) NULL,
    MODIFY `status` ENUM('PENDING', 'REPLACEMENT_PENDING', 'APPROVED', 'APPROVED_NO_REPLACEMENT') NOT NULL DEFAULT 'PENDING';

-- AlterTable
ALTER TABLE `OutboxEvent` ADD COLUMN `scheduledAt` DATETIME(3) NULL,
    MODIFY `status` ENUM('PENDING', 'PROCESSING', 'RETRY_WAIT', 'COMPLETED', 'CANCELLED', 'FAILED') NOT NULL DEFAULT 'PENDING';

-- CreateIndex
CREATE UNIQUE INDEX `Permission_mentorId_idempotencyKey_key` ON `permission`(`mentorId`, `idempotencyKey`);
