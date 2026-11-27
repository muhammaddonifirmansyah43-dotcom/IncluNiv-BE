-- AlterTable
ALTER TABLE `notification`
ADD COLUMN `type` VARCHAR(50) NULL,
ADD COLUMN `referenceId` INTEGER NULL;
