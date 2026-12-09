
import { Router } from "express";
import { UserRole } from "../../generated/prisma/client";
import { authenticate, authorize } from "../../middleware/authGuard";
import { getMyProfile } from "./students.controller";

import {
  createScheduleController,
  getMySchedulesController,
  deleteScheduleController,
} from "../schedules/schedules.controller";

const router = Router();

// Profil mahasiswa
router.get(
  "/me",
  authenticate,
  authorize(UserRole.STUDENT),
  getMyProfile
);

// Tambah jadwal mahasiswa
router.post(
  "/me/schedules",
  authenticate,
  authorize(UserRole.STUDENT),
  createScheduleController
);

// Lihat jadwal mahasiswa
router.get(
  "/me/schedules",
  authenticate,
  authorize(UserRole.STUDENT),
  getMySchedulesController
);

// Hapus jadwal mahasiswa
router.delete(
  "/me/schedules/:id",
  authenticate,
  authorize(UserRole.STUDENT),
  deleteScheduleController
);

export default router;
