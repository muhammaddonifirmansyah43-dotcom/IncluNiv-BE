
import { Router } from "express";
import { authenticate, authorize } from "../../middleware/authGuard";

import { getMyMentorProfile } from "./mentors.controller";

import {
  createScheduleController,
  getMySchedulesController,
} from "../schedules/schedules.controller";

const router = Router();

// Profil pendamping yang sedang login.
router.get(
  "/me",
  authenticate,
  authorize("MENTOR"),
  getMyMentorProfile
);

// Jadwal kuliah pendamping.
router.post(
  "/me/schedules",
  authenticate,
  authorize("MENTOR"),
  createScheduleController
);

router.get(
  "/me/schedules",
  authenticate,
  authorize("MENTOR"),
  getMySchedulesController
);

export default router;
