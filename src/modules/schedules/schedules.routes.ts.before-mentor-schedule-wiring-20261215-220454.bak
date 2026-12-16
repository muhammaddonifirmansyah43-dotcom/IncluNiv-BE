
import { Router } from "express";

import {
  createScheduleController,
  getMySchedulesController,
} from "./schedules.controller";

import {
  authenticateToken,
  authorizeRole,
} from "../../middleware/auth.middleware";

const router = Router();

router.use(authenticateToken);

// Mahasiswa dan pendamping dapat menambahkan jadwal.
router.post(
  "/",
  authorizeRole("STUDENT", "MENTOR"),
  createScheduleController
);

// Mahasiswa dan pendamping hanya dapat melihat jadwal miliknya.
router.get(
  "/my-schedules",
  authorizeRole("STUDENT", "MENTOR"),
  getMySchedulesController
);

export default router;
