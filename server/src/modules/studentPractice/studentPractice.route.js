import { Router } from "express";
import { authorizePermissions } from "../../middleware/authMiddleware.js";
import { getStudentPracticeDashboardHandler } from "./studentPractice.controller.js";

const router = Router();

router
  .route("/dashboard")
  .get(authorizePermissions("Student"), getStudentPracticeDashboardHandler);

export default router;
