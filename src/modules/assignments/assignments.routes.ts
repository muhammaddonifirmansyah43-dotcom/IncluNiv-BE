
import { Router } from "express";
import {
  getAssignmentsForMonitoringController,
  getMyAssignmentsController,
  getMyAssignmentDetailController,
  getStudentAssignmentHistoryController,
  acceptAssignmentController,
} from "./assignments.controller";
import {
  authenticateToken,
  authorizeRole,
} from "../../middleware/auth.middleware";

const router = Router();

router.use(authenticateToken);

// Penugasan milik akun mahasiswa atau pendamping yang sedang login
router.get(
  "/my",
  authorizeRole("STUDENT", "MENTOR"),
  getMyAssignmentsController
);

// Detail penugasan milik Mentor yang sedang login
router.get(
  "/my/:id",
  authorizeRole("MENTOR"),
  getMyAssignmentDetailController
);

// Monitoring penugasan khusus admin
router.get(
  "/monitoring",
  authorizeRole("ADMIN"),
  getAssignmentsForMonitoringController
);

// Riwayat pendampingan mahasiswa khusus admin
router.get(
  "/students/:studentId/history",
  authorizeRole("ADMIN"),
  getStudentAssignmentHistoryController
);

// Mentor menerima penugasan miliknya
router.post(
  "/:id/accept",
  authorizeRole("MENTOR"),
  acceptAssignmentController
);

export default router;
