
import { Router } from "express";

import {
  createScheduleController,
  getMySchedulesController,
  updateScheduleController,
  deleteScheduleController,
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

router.patch(
  "/:id",
  authorizeRole("STUDENT", "MENTOR"),
  updateScheduleController
);

router.delete(
  "/:id",
  authorizeRole("STUDENT", "MENTOR"),
  deleteScheduleController
);

// Mahasiswa dan pendamping hanya dapat melihat jadwal miliknya.
router.get(
  "/my-schedules",
  authorizeRole("STUDENT", "MENTOR"),
  getMySchedulesController
);

export default router;
