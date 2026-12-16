
import { Router } from "express";
import { authenticate, authorize } from "../../middleware/authGuard";
import {
  adminListMentors,
  adminGetMentor,
  adminGetMentorSchedules,
} from "./mentors.controller";

const router = Router();

router.get(
  "/",
  authenticate,
  authorize("ADMIN"),
  adminListMentors
);

router.get(
  "/:id/schedules",
  authenticate,
  authorize("ADMIN"),
  adminGetMentorSchedules
);
router.get("/:id",
  authenticate,
  authorize("ADMIN"),
  adminGetMentor
);

export default router;

