
import { Router } from "express";
import { authenticate, authorize } from "../../middleware/authGuard";

import {
  getMyMentorProfile,
  updateMyMentorProfile,
} from "./mentors.controller";

import { uploadProfilePhoto } from "../auth/upload.middleware";

import {
  createScheduleController,
  getMySchedulesController,
  deleteScheduleController,
} from "../schedules/schedules.controller";

const router = Router();

// ==========================================
// PROFIL PENDAMPING YANG SEDANG LOGIN
// ==========================================

router.get(
  "/me",
  authenticate,
  authorize("MENTOR"),
  getMyMentorProfile
);

// Update profil pendamping.
router.put(
  "/me",
  authenticate,
  authorize(UserRole.MENTOR),
  uploadProfilePhoto.single("photo"),
  updateMyMentorProfile
);

// Jadwal kuliah pendamping.
router.post(
  "/me/schedules",
  authenticate,
  authorize("MENTOR"),
  createScheduleController
);

// ==========================================
// MENGAMBIL JADWAL KULIAH PENDAMPING
// ==========================================

router.get(
  "/me/schedules",
  authenticate,
  authorize("MENTOR"),
  getMySchedulesController
);

// Hapus jadwal milik pendamping yang sedang login.
router.delete(
  "/me/schedules/:id",
  authenticate,
  authorize(UserRole.MENTOR),
  deleteScheduleController
);

export default router;
