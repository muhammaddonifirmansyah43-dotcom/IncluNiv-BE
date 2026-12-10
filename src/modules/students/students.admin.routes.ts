
import { Router } from "express";
import { authenticate, authorize } from "../../middleware/authGuard";

import {
  adminListStudents,
  adminGetStudent,
  adminGetStudentSchedules,
  adminDeleteUser,
} from "./students.controller";

const router = Router();
const usersAdminRouter = Router();

// ======================================
// ROUTE ADMIN MAHASISWA
// ======================================

router.get(
  "/",
  authenticate,
  authorize("ADMIN"),
  adminListStudents
);

router.get(
  "/:id/schedules",
  authenticate,
  authorize("ADMIN"),
  adminGetStudentSchedules
);

router.get(
  "/:id",
  authenticate,
  authorize("ADMIN"),
  adminGetStudent
);

// ======================================
// ROUTE PENGHAPUSAN USER
// Mahasiswa dan Pendamping
// ======================================

usersAdminRouter.delete(
  "/:userId",
  authenticate,
  authorize("ADMIN"),
  adminDeleteUser
);

export { usersAdminRouter };
export default router;
