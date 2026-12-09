
import { Router } from "express";
import { UserRole } from "../../generated/prisma/client";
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

// Profil pendamping yang sedang login.
router.get(
  "/me",
  authenticate,
  authorize(UserRole.MENTOR),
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
  authorize(UserRole.MENTOR),
  createScheduleController
);

router.get(
  "/me/schedules",
  authenticate,
  authorize(UserRole.MENTOR),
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
