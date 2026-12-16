-- DropForeignKey
ALTER TABLE `PasswordResetToken` DROP FOREIGN KEY `PasswordResetToken_userId_fkey`;

-- AlterTable
ALTER TABLE `permission` ADD COLUMN `idempotencyKey` VARCHAR(64) NULL,
    ADD COLUMN `idempotencyPayloadHash` VARCHAR(64) NULL,
    MODIFY `status` ENUM('PENDING', 'REPLACEMENT_PENDING', 'APPROVED', 'APPROVED_NO_REPLACEMENT') NOT NULL DEFAULT 'PENDING';

-- AlterTable
ALTER TABLE `OutboxEvent` ADD COLUMN `scheduledAt` DATETIME(3) NULL,
    MODIFY `status` ENUM('PENDING', 'PROCESSING', 'RETRY_WAIT', 'COMPLETED', 'CANCELLED', 'FAILED') NOT NULL DEFAULT 'PENDING';

-- DropTable
DROP TABLE `PasswordResetToken`;

-- CreateTable
CREATE TABLE `passwordresettoken` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `userId` INTEGER NOT NULL,
    `tokenHash` VARCHAR(64) NOT NULL,
    `expiresAt` DATETIME(3) NOT NULL,
    `usedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `passwordresettoken_tokenHash_key`(`tokenHash`),
    INDEX `passwordresettoken_userId_idx`(`userId`),
    INDEX `passwordresettoken_expiresAt_idx`(`expiresAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE UNIQUE INDEX `Permission_mentorId_idempotencyKey_key` ON `permission`(`mentorId`, `idempotencyKey`);

-- AddForeignKey
ALTER TABLE `passwordresettoken` ADD CONSTRAINT `passwordresettoken_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `user`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
