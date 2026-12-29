import { Router } from "express";
import { authorizePermissions } from "../../middleware/authMiddleware.js";
import {
  compareStudentAttemptsHandler,
  exportSectionPerformanceHandler,
  getAdminSectionPerformanceHandler,
  getStudentSectionPerformanceHandler,
} from "./sectionPerformance.controller.js";

const router = Router();
const MANAGER_ROLES = ["Admin", "TPO", "College", "Academic & Training Coordinator"];

router
  .route("/student")
  .get(authorizePermissions("Student", ...MANAGER_ROLES), getStudentSectionPerformanceHandler);
router
  .route("/student/compare")
  .post(authorizePermissions("Student", ...MANAGER_ROLES), compareStudentAttemptsHandler);
router
  .route("/export")
  .get(authorizePermissions("Student", ...MANAGER_ROLES), exportSectionPerformanceHandler);
router
  .route("/admin")
  .get(authorizePermissions(...MANAGER_ROLES), getAdminSectionPerformanceHandler);

export default router;
