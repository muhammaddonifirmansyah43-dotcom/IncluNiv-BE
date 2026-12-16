-- DropForeignKey
ALTER TABLE `Assignment` DROP FOREIGN KEY `Assignment_mentorId_fkey`;

-- AlterTable
ALTER TABLE `Assignment` MODIFY `mentorId` INTEGER NULL,
    MODIFY `status` ENUM('PENDING', 'ACCEPTED', 'ONGOING', 'COMPLETED', 'CANCELLED', 'UNFULFILLED') NOT NULL DEFAULT 'PENDING';

-- AddForeignKey
ALTER TABLE `Assignment` ADD CONSTRAINT `Assignment_mentorId_fkey` FOREIGN KEY (`mentorId`) REFERENCES `Mentor`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
