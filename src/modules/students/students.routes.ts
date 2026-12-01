
import { Router } from "express";
import { authenticate, authorize } from "../../middleware/authGuard";

import { getMyProfile } from "./students.controller";

import {
  createScheduleController,
  getMySchedulesController,
} from "../schedules/schedules.controller";

const router = Router();

// Profil mahasiswa yang sedang login.
router.get(
  "/me",
  authenticate,
  authorize("STUDENT"),
  getMyProfile
);

// Jadwal kuliah mahasiswa.
router.post(
  "/me/schedules",
  authenticate,
  authorize("STUDENT"),
  createScheduleController
);

router.get(
  "/me/schedules",
  authenticate,
  authorize("STUDENT"),
  getMySchedulesController
);

export default router;
