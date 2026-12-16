-- MariaDB dump 10.19  Distrib 10.4.32-MariaDB, for Win64 (AMD64)
--
-- Host: localhost    Database: incluniv_db
-- ------------------------------------------------------
-- Server version	10.4.32-MariaDB

/*!40101 SET @OLD_CHARACTER_SET_CLIENT=@@CHARACTER_SET_CLIENT */;
/*!40101 SET @OLD_CHARACTER_SET_RESULTS=@@CHARACTER_SET_RESULTS */;
/*!40101 SET @OLD_COLLATION_CONNECTION=@@COLLATION_CONNECTION */;
/*!40101 SET NAMES utf8mb4 */;
/*!40103 SET @OLD_TIME_ZONE=@@TIME_ZONE */;
/*!40103 SET TIME_ZONE='+00:00' */;
/*!40014 SET @OLD_UNIQUE_CHECKS=@@UNIQUE_CHECKS, UNIQUE_CHECKS=0 */;
/*!40014 SET @OLD_FOREIGN_KEY_CHECKS=@@FOREIGN_KEY_CHECKS, FOREIGN_KEY_CHECKS=0 */;
/*!40101 SET @OLD_SQL_MODE=@@SQL_MODE, SQL_MODE='NO_AUTO_VALUE_ON_ZERO' */;
/*!40111 SET @OLD_SQL_NOTES=@@SQL_NOTES, SQL_NOTES=0 */;

--
-- Table structure for table `_prisma_migrations`
--

DROP TABLE IF EXISTS `_prisma_migrations`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8 */;
CREATE TABLE `_prisma_migrations` (
  `id` varchar(36) NOT NULL,
  `checksum` varchar(64) NOT NULL,
  `finished_at` datetime(3) DEFAULT NULL,
  `migration_name` varchar(255) NOT NULL,
  `logs` text DEFAULT NULL,
  `rolled_back_at` datetime(3) DEFAULT NULL,
  `started_at` datetime(3) NOT NULL DEFAULT current_timestamp(3),
  `applied_steps_count` int(10) unsigned NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `_prisma_migrations`
--

LOCK TABLES `_prisma_migrations` WRITE;
/*!40000 ALTER TABLE `_prisma_migrations` DISABLE KEYS */;
INSERT INTO `_prisma_migrations` VALUES ('12ea9f53-b25c-4e08-995c-9014edc99323','f1ceff2db688a20a379ba3f62793f21568f216c943aabefdc2bdc52c14cc521d','2026-12-14 19:40:37.661','20261205061344_add_replacement_attempt','',NULL,'2026-12-14 19:40:37.661',0),('3a13bd01-db2e-4b88-9d9f-3827cb8300da','e58229c89d5f93b7b9f016ffcb8eeb09ee086fff239006f6e49f1ce979b615db','2026-11-16 08:49:01.884','20261111011335_init_incluniv',NULL,NULL,'2026-11-16 08:49:00.720',1),('3f8a184f-54ad-47d4-b2ae-59c9c8f6a948','221ea6a90124272494afbeb7887c1255220d0059b1bd52375cd6ec40314346af','2026-11-16 08:49:01.928','20261114130703_update_profile_fields',NULL,NULL,'2026-11-16 08:49:01.888',1),('6d60eab6-658a-4f3e-812b-f5a1ebb50837','d74f0a14ceb6d501a47a5c8fe9765128c2a6772642ef2ba46556d37b0c5258bc','2026-12-14 20:15:42.301','20261208231519_add_permission_process_status','',NULL,'2026-12-14 20:15:42.301',0),('976f1994-8083-44a7-80ef-31e58dad001c','eea12286a5614dbcfa3820b1fce01f9b4ff87fac7b1db5912d87c30db1e7166b','2026-12-14 19:37:06.185','20261204085838_remove_rejected_permission_status','',NULL,'2026-12-14 19:37:06.185',0),('9bfc7ee2-0285-44e2-9f66-12b9c173608d','6648de86c8b68edb14ac93a88f3697feec67216a12b51d1a9cea7d4a5b78a390','2026-12-14 19:31:31.440','20261204075639_add_unfulfilled_assignment_status','',NULL,'2026-12-14 19:31:31.440',0),('cb10f127-717f-4b42-bc4f-35cbf9daa77a','dad0737d1e14ea9618819959de766a3824e190f0fe0a0fd1644dc17334b7a666','2026-12-14 19:47:18.932','20261207035106_unique_permission_assignment','',NULL,'2026-12-14 19:47:18.932',0),('d2d4ab81-3854-46ee-b14e-0990453fa467','ffbce86562715d748770cd63c78997140d8787b22b6b96d07e4772c75d955836','2026-12-14 20:20:20.323','20261208235835_add_permission_updated_at','',NULL,'2026-12-14 20:20:20.323',0),('e8c7b458-3631-4cba-8b41-ee3cb12fa70f','9275f21cd7c61ed9da0373d3136a6c3c863a30c7a94d0a84b8d07b3b9b3815f5','2026-12-14 20:23:45.743','20261209104715_add_permission_process_token','',NULL,'2026-12-14 20:23:45.743',0),('ea1a4974-a462-409b-8b02-2bee58039fd6','ae1f4a8a889fdd3cf73fce63ec18a661c7b0eb8d4fb76d023836e27ab6fc0cdc','2026-12-14 19:24:47.952','20261127121110_add_notification_metadata','',NULL,'2026-12-14 19:24:47.952',0),('f50efc93-6bc5-45b9-80d2-388e9dd06ebe','30897f80e53e557345d8801f24a9f1eaca8d4d75e62be3b2c57fa6c9b7f46f9f','2026-12-14 19:43:46.808','20261206094623_add_approved_no_replacement_status','',NULL,'2026-12-14 19:43:46.808',0),('f5c5935a-bc72-4fa5-b8cd-e97b4b95caeb','aac123cbb804a226efe1cd5880add77e2c9da571a1ff07267d37d0951b3d3239','2026-12-14 20:12:23.499','20261207065406_permission_history_per_replacement_cycle','',NULL,'2026-12-14 20:12:23.499',0),('f8ce6c76-eced-4e20-827b-a89254ce685c','641614d5d39a6c77062fd1088a3c172ec797526d1f81e796e893cdd4107ade24','2026-12-14 19:09:11.898','20261124034153_add_password_reset_tokens','',NULL,'2026-12-14 19:09:11.898',0);
/*!40000 ALTER TABLE `_prisma_migrations` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `assignment`
--

DROP TABLE IF EXISTS `assignment`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8 */;
CREATE TABLE `assignment` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `studentId` int(11) NOT NULL,
  `mentorId` int(11) DEFAULT NULL,
  `startAt` datetime(3) NOT NULL,
  `endAt` datetime(3) NOT NULL,
  `location` varchar(191) DEFAULT NULL,
  `status` enum('PENDING','ACCEPTED','ONGOING','COMPLETED','CANCELLED','UNFULFILLED') NOT NULL DEFAULT 'PENDING',
  `mentorAcceptedAt` datetime(3) DEFAULT NULL,
  `createdAt` datetime(3) NOT NULL DEFAULT current_timestamp(3),
  `updatedAt` datetime(3) NOT NULL,
  PRIMARY KEY (`id`),
  KEY `Assignment_studentId_startAt_idx` (`studentId`,`startAt`),
  KEY `Assignment_mentorId_startAt_idx` (`mentorId`,`startAt`),
  CONSTRAINT `Assignment_mentorId_fkey` FOREIGN KEY (`mentorId`) REFERENCES `mentor` (`id`) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `Assignment_studentId_fkey` FOREIGN KEY (`studentId`) REFERENCES `student` (`id`) ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `assignment`
--

LOCK TABLES `assignment` WRITE;
/*!40000 ALTER TABLE `assignment` DISABLE KEYS */;
/*!40000 ALTER TABLE `assignment` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `attendance`
--

DROP TABLE IF EXISTS `attendance`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8 */;
CREATE TABLE `attendance` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `assignmentId` int(11) NOT NULL,
  `confirmedAt` datetime(3) NOT NULL DEFAULT current_timestamp(3),
  `notes` text DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `Attendance_assignmentId_key` (`assignmentId`),
  CONSTRAINT `Attendance_assignmentId_fkey` FOREIGN KEY (`assignmentId`) REFERENCES `assignment` (`id`) ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `attendance`
--

LOCK TABLES `attendance` WRITE;
/*!40000 ALTER TABLE `attendance` DISABLE KEYS */;
/*!40000 ALTER TABLE `attendance` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `classschedule`
--

DROP TABLE IF EXISTS `classschedule`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8 */;
CREATE TABLE `classschedule` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `userId` int(11) NOT NULL,
  `courseName` varchar(191) NOT NULL,
  `dayOfWeek` int(11) NOT NULL,
  `startTime` varchar(191) NOT NULL,
  `endTime` varchar(191) NOT NULL,
  `location` varchar(191) DEFAULT NULL,
  `createdAt` datetime(3) NOT NULL DEFAULT current_timestamp(3),
  PRIMARY KEY (`id`),
  KEY `ClassSchedule_userId_dayOfWeek_idx` (`userId`,`dayOfWeek`),
  CONSTRAINT `ClassSchedule_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `user` (`id`) ON UPDATE CASCADE
) ENGINE=InnoDB AUTO_INCREMENT=13 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `classschedule`
--

LOCK TABLES `classschedule` WRITE;
/*!40000 ALTER TABLE `classschedule` DISABLE KEYS */;
INSERT INTO `classschedule` VALUES (5,4,'Basis Data',2,'14:00','16:00','Gedung F','2026-11-21 10:36:37.489');
/*!40000 ALTER TABLE `classschedule` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `mentor`
--

DROP TABLE IF EXISTS `mentor`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8 */;
CREATE TABLE `mentor` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `userId` int(11) NOT NULL,
  `studentCode` varchar(191) DEFAULT NULL,
  `department` varchar(191) DEFAULT NULL,
  `skills` text DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `Mentor_userId_key` (`userId`),
  UNIQUE KEY `Mentor_studentCode_key` (`studentCode`),
  CONSTRAINT `Mentor_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `user` (`id`) ON UPDATE CASCADE
) ENGINE=InnoDB AUTO_INCREMENT=4 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `mentor`
--

LOCK TABLES `mentor` WRITE;
/*!40000 ALTER TABLE `mentor` DISABLE KEYS */;
INSERT INTO `mentor` VALUES (1,4,'DEV-PDG-001','Psikologi','Bahasa isyarat, orientasi dan mobilitas'),(2,5,'DEV-PDG-002','Pendidikan Luar Biasa','Pencatatan materi, membaca braille');
/*!40000 ALTER TABLE `mentor` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `notification`
--

DROP TABLE IF EXISTS `notification`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8 */;
CREATE TABLE `notification` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `userId` int(11) NOT NULL,
  `title` varchar(191) NOT NULL,
  `body` text NOT NULL,
  `readAt` datetime(3) DEFAULT NULL,
  `createdAt` datetime(3) NOT NULL DEFAULT current_timestamp(3),
  `type` varchar(50) DEFAULT NULL,
  `referenceId` int(11) DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `Notification_userId_readAt_idx` (`userId`,`readAt`),
  CONSTRAINT `Notification_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `user` (`id`) ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `notification`
--

LOCK TABLES `notification` WRITE;
/*!40000 ALTER TABLE `notification` DISABLE KEYS */;
/*!40000 ALTER TABLE `notification` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `passwordresettoken`
--

DROP TABLE IF EXISTS `passwordresettoken`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8 */;
CREATE TABLE `passwordresettoken` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `userId` int(11) NOT NULL,
  `tokenHash` varchar(64) NOT NULL,
  `expiresAt` datetime(3) NOT NULL,
  `usedAt` datetime(3) DEFAULT NULL,
  `createdAt` datetime(3) NOT NULL DEFAULT current_timestamp(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `PasswordResetToken_tokenHash_key` (`tokenHash`),
  KEY `PasswordResetToken_userId_idx` (`userId`),
  KEY `PasswordResetToken_expiresAt_idx` (`expiresAt`),
  CONSTRAINT `PasswordResetToken_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `user` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `passwordresettoken`
--

LOCK TABLES `passwordresettoken` WRITE;
/*!40000 ALTER TABLE `passwordresettoken` DISABLE KEYS */;
/*!40000 ALTER TABLE `passwordresettoken` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `permission`
--

DROP TABLE IF EXISTS `permission`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8 */;
CREATE TABLE `permission` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `mentorId` int(11) NOT NULL,
  `assignmentId` int(11) DEFAULT NULL,
  `reason` text NOT NULL,
  `startAt` datetime(3) NOT NULL,
  `endAt` datetime(3) NOT NULL,
  `status` enum('PENDING','APPROVED','APPROVED_NO_REPLACEMENT') NOT NULL DEFAULT 'PENDING',
  `createdAt` datetime(3) NOT NULL DEFAULT current_timestamp(3),
  `processStatus` enum('CHECKING','SEARCHING','FINALIZING','COMPLETED','NO_REPLACEMENT') NOT NULL DEFAULT 'CHECKING',
  `updatedAt` datetime(3) NOT NULL DEFAULT current_timestamp(3),
  `processToken` varchar(36) DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `Permission_mentorId_fkey` (`mentorId`),
  KEY `Permission_assignmentId_status_idx` (`assignmentId`,`status`),
  CONSTRAINT `Permission_assignmentId_fkey` FOREIGN KEY (`assignmentId`) REFERENCES `assignment` (`id`) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `Permission_mentorId_fkey` FOREIGN KEY (`mentorId`) REFERENCES `mentor` (`id`) ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `permission`
--

LOCK TABLES `permission` WRITE;
/*!40000 ALTER TABLE `permission` DISABLE KEYS */;
/*!40000 ALTER TABLE `permission` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `replacementattempt`
--

DROP TABLE IF EXISTS `replacementattempt`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8 */;
CREATE TABLE `replacementattempt` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `assignmentId` int(11) NOT NULL,
  `mentorId` int(11) NOT NULL,
  `status` enum('OFFERED','DECLINED','ACCEPTED','EXPIRED') NOT NULL DEFAULT 'OFFERED',
  `offeredAt` datetime(3) NOT NULL DEFAULT current_timestamp(3),
  `respondedAt` datetime(3) DEFAULT NULL,
  `permissionId` int(11) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `ReplacementAttempt_permissionId_mentorId_key` (`permissionId`,`mentorId`),
  KEY `ReplacementAttempt_mentorId_status_idx` (`mentorId`,`status`),
  KEY `ReplacementAttempt_assignmentId_status_idx` (`assignmentId`,`status`),
  CONSTRAINT `ReplacementAttempt_assignmentId_fkey` FOREIGN KEY (`assignmentId`) REFERENCES `assignment` (`id`) ON UPDATE CASCADE,
  CONSTRAINT `ReplacementAttempt_mentorId_fkey` FOREIGN KEY (`mentorId`) REFERENCES `mentor` (`id`) ON UPDATE CASCADE,
  CONSTRAINT `ReplacementAttempt_permissionId_fkey` FOREIGN KEY (`permissionId`) REFERENCES `permission` (`id`) ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `replacementattempt`
--

LOCK TABLES `replacementattempt` WRITE;
/*!40000 ALTER TABLE `replacementattempt` DISABLE KEYS */;
/*!40000 ALTER TABLE `replacementattempt` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `student`
--

DROP TABLE IF EXISTS `student`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8 */;
CREATE TABLE `student` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `userId` int(11) NOT NULL,
  `studentCode` varchar(191) DEFAULT NULL,
  `department` varchar(191) DEFAULT NULL,
  `supportNeeds` text DEFAULT NULL,
  `disabilityType` varchar(191) DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `Student_userId_key` (`userId`),
  UNIQUE KEY `Student_studentCode_key` (`studentCode`),
  CONSTRAINT `Student_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `user` (`id`) ON UPDATE CASCADE
) ENGINE=InnoDB AUTO_INCREMENT=4 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `student`
--

LOCK TABLES `student` WRITE;
/*!40000 ALTER TABLE `student` DISABLE KEYS */;
INSERT INTO `student` VALUES (1,2,'DEV-MHS-001','Teknik Informatika','Pendamping untuk berpindah antar ruang kelas','Tunanetra'),(2,3,'DEV-MHS-002','Sastra Inggris','Pencatat materi kuliah','Tuli');
/*!40000 ALTER TABLE `student` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `user`
--

DROP TABLE IF EXISTS `user`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8 */;
CREATE TABLE `user` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `fullName` varchar(191) NOT NULL,
  `email` varchar(191) NOT NULL,
  `passwordHash` varchar(191) NOT NULL,
  `role` enum('STUDENT','MENTOR','ADMIN') NOT NULL,
  `photoUrl` varchar(191) DEFAULT NULL,
  `createdAt` datetime(3) NOT NULL DEFAULT current_timestamp(3),
  `updatedAt` datetime(3) NOT NULL,
  `phoneNumber` varchar(191) DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `User_email_key` (`email`)
) ENGINE=InnoDB AUTO_INCREMENT=8 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `user`
--

LOCK TABLES `user` WRITE;
/*!40000 ALTER TABLE `user` DISABLE KEYS */;
INSERT INTO `user` VALUES (1,'Admin IncluNiv','admin@incluniv.test','$2b$10$n6rjxVjefSwOIEvLAfW7OuVZc/jEQHtgUc70ecMt7UTCK2CMmvGF.','ADMIN',NULL,'2026-11-17 07:19:38.167','2026-11-17 07:19:38.167','081200000000'),(2,'Mahasiswa Satu','mahasiswa1@incluniv.test','$2b$10$n6rjxVjefSwOIEvLAfW7OuVZc/jEQHtgUc70ecMt7UTCK2CMmvGF.','STUDENT',NULL,'2026-11-17 07:19:38.269','2026-11-17 11:17:58.496','081211112222'),(3,'Mahasiswa Dua','mahasiswa2@incluniv.test','$2b$10$n6rjxVjefSwOIEvLAfW7OuVZc/jEQHtgUc70ecMt7UTCK2CMmvGF.','STUDENT',NULL,'2026-11-17 07:19:38.324','2026-11-17 07:19:38.324','081200000002'),(4,'Pendamping Satu','pendamping1@incluniv.test','$2b$10$n6rjxVjefSwOIEvLAfW7OuVZc/jEQHtgUc70ecMt7UTCK2CMmvGF.','MENTOR','/uploads/profiles/ef5f41f3-7734-47b4-b8f6-158b6349cb42.jpg','2026-11-17 07:19:38.345','2026-12-04 08:48:11.523','081200000011'),(5,'Pendamping Dua','pendamping2@incluniv.test','$2b$10$n6rjxVjefSwOIEvLAfW7OuVZc/jEQHtgUc70ecMt7UTCK2CMmvGF.','MENTOR',NULL,'2026-11-17 07:19:38.360','2026-11-17 07:19:38.360','081200000012');
/*!40000 ALTER TABLE `user` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Dumping routines for database 'incluniv_db'
--
/*!40103 SET TIME_ZONE=@OLD_TIME_ZONE */;

/*!40101 SET SQL_MODE=@OLD_SQL_MODE */;
/*!40014 SET FOREIGN_KEY_CHECKS=@OLD_FOREIGN_KEY_CHECKS */;
/*!40014 SET UNIQUE_CHECKS=@OLD_UNIQUE_CHECKS */;
/*!40101 SET CHARACTER_SET_CLIENT=@OLD_CHARACTER_SET_CLIENT */;
/*!40101 SET CHARACTER_SET_RESULTS=@OLD_CHARACTER_SET_RESULTS */;
/*!40101 SET COLLATION_CONNECTION=@OLD_COLLATION_CONNECTION */;
/*!40111 SET SQL_NOTES=@OLD_SQL_NOTES */;

-- Dump completed on 2026-12-16  6:18:32
