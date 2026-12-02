
import { Router } from "express";
import { authenticate, authorize } from "../../middleware/authGuard";

import { getMyMentorProfile } from "./mentors.controller";

import {
  createScheduleController,
  getMySchedulesController,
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

// ==========================================
// MENAMBAHKAN JADWAL KULIAH PENDAMPING
// ==========================================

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

export default router;
