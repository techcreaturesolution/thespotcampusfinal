import { Router } from "express";
import { authorizePermissions } from "../../middleware/authMiddleware.js";
import {
  createTechInterviewRoundHandler,
  getStudentTechInterviewOverviewHandler,
  getTechInterviewStatsHandler,
  manualOverrideInterviewHandler,
  markTechInterviewAttendanceHandler,
  publishTechInterviewResultsHandler,
  rescheduleOrCancelTechInterviewHandler,
  scheduleTechInterviewHandler,
  submitTechInterviewEvaluationHandler,
} from "./technicalInterview.controller.js";

const router = Router();
const MANAGER_ROLES = ["Admin", "TPO", "College", "Company", "Recruiter"];

router.route("/").post(authorizePermissions(...MANAGER_ROLES), createTechInterviewRoundHandler);
router.route("/:examId/schedule").post(authorizePermissions(...MANAGER_ROLES), scheduleTechInterviewHandler);
router.route("/:examId/publish-results").post(authorizePermissions(...MANAGER_ROLES), publishTechInterviewResultsHandler);
router.route("/:examId/dashboard").get(authorizePermissions(...MANAGER_ROLES), getTechInterviewStatsHandler);

router.route("/sessions/:sessionId").patch(authorizePermissions(...MANAGER_ROLES), rescheduleOrCancelTechInterviewHandler);
router.route("/sessions/:sessionId/attendance").patch(authorizePermissions(...MANAGER_ROLES), markTechInterviewAttendanceHandler);
router.route("/sessions/:sessionId/evaluate").post(authorizePermissions(...MANAGER_ROLES), submitTechInterviewEvaluationHandler);
router.route("/sessions/:sessionId/override").patch(authorizePermissions(...MANAGER_ROLES), manualOverrideInterviewHandler);

router.route("/:examId/student/overview").get(authorizePermissions("Student"), getStudentTechInterviewOverviewHandler);

export default router;
