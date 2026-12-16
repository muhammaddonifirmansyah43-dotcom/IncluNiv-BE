/*
  Warnings:

  - The values [REJECTED] on the enum `Permission_status` will be removed. If these variants are still used in the database, this will fail.

*/
-- AlterTable
ALTER TABLE `permission` MODIFY `status` ENUM('PENDING', 'APPROVED') NOT NULL DEFAULT 'PENDING';
