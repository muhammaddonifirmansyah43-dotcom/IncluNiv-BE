-- AlterTable
ALTER TABLE `permission` ADD COLUMN `processStatus` ENUM('CHECKING', 'SEARCHING', 'FINALIZING', 'COMPLETED', 'NO_REPLACEMENT') NOT NULL DEFAULT 'CHECKING';

-- Map existing permission records to their initial process status.
UPDATE `permission`
SET `processStatus` = CASE
    WHEN `status` = 'PENDING' THEN 'SEARCHING'
    WHEN `status` = 'APPROVED' THEN 'COMPLETED'
    WHEN `status` = 'APPROVED_NO_REPLACEMENT' THEN 'NO_REPLACEMENT'
    ELSE 'CHECKING'
END;
