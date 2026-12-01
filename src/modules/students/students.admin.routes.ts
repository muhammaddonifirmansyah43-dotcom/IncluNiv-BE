
import { Router } from "express";
import { authenticate, authorize } from "../../middleware/authGuard";
import {
  adminListStudents,
  adminGetStudent,
} from "./students.controller";

const router = Router();

router.get(
  "/",
  authenticate,
  authorize("ADMIN"),
  adminListStudents
);

router.get(
  "/:id",
  authenticate,
  authorize("ADMIN"),
  adminGetStudent
);

export default router;
