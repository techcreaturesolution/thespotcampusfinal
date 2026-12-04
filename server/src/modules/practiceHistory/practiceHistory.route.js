import { Router } from "express";
import { authorizePermissions } from "../../middleware/authMiddleware.js";
import {
  exportStudentPracticeHistoryHandler,
  getStudentPracticeHistoryHandler,
} from "./practiceHistory.controller.js";

const router = Router();

router
  .route("/student")
  .get(authorizePermissions("Student"), getStudentPracticeHistoryHandler);
router
  .route("/student/export")
  .get(authorizePermissions("Student"), exportStudentPracticeHistoryHandler);

export default router;
