import { Router } from "express";
import { authorizePermissions } from "../../middleware/authMiddleware.js";
import {
  exportStudentImprovementReportHandler,
  getStudentImprovementReportHandler,
} from "./improvementReport.controller.js";

const router = Router();

router
  .route("/student")
  .get(authorizePermissions("Student"), getStudentImprovementReportHandler);
router
  .route("/student/export")
  .get(authorizePermissions("Student"), exportStudentImprovementReportHandler);

export default router;
