import { Router } from "express";
import { authorizePermissions } from "../../middleware/authMiddleware.js";
import {
  configureFeedbackTemplateHandler,
  consolidatePanelFeedbackHandler,
  getManagerFeedbackDashboardHandler,
  getStudentPublishedFeedbackHandler,
  publishFeedbackHandler,
  reviewFeedbackHandler,
  saveOrSubmitFeedbackHandler,
} from "./interviewFeedback.controller.js";

const router = Router();
const MANAGER_ROLES = ["Admin", "TPO", "College", "Company", "Recruiter"];
const EVALUATOR_ROLES = [...MANAGER_ROLES, "Evaluator", "Faculty"];

// Manager / TPO / Admin routes
router.route("/round/:examId/template").patch(authorizePermissions(...MANAGER_ROLES), configureFeedbackTemplateHandler);
router.route("/round/:examId/dashboard").get(authorizePermissions(...MANAGER_ROLES), getManagerFeedbackDashboardHandler);
router.route("/sessions/:sessionId/consolidate").post(authorizePermissions(...MANAGER_ROLES), consolidatePanelFeedbackHandler);
router.route("/:feedbackId/review").patch(authorizePermissions(...MANAGER_ROLES), reviewFeedbackHandler);
router.route("/:feedbackId/publish").post(authorizePermissions(...MANAGER_ROLES), publishFeedbackHandler);

// Evaluator routes
router.route("/sessions/:sessionId").post(authorizePermissions(...EVALUATOR_ROLES), saveOrSubmitFeedbackHandler);

// Student published feedback view
router.route("/sessions/:sessionId/student").get(authorizePermissions("Student"), getStudentPublishedFeedbackHandler);

export default router;
