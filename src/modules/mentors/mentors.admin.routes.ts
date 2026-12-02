
import { Router } from "express";
import { authenticate, authorize } from "../../middleware/authGuard";
import {
  adminListMentors,
  adminGetMentor,
} from "./mentors.controller";

const router = Router();

router.get(
  "/",
  authenticate,
  authorize("ADMIN"),
  adminListMentors
);

router.get(
  "/:id",
  authenticate,
  authorize("ADMIN"),
  adminGetMentor
);

export default router;
