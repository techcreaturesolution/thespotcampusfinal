import express from "express";
import { authorizePermissions } from "../../middleware/authMiddleware.js";
import { careerAssistantLimiter } from "../../config/rateLimiter.js";
import { requireAiFeatureAccess } from "../aiGovernance/aiGovernance.service.js";
import {
  completeSessionHandler,
  createSessionHandler,
  generateMockFeedbackReportHandler,
  generateRecruitmentDraftHandler,
  getEvaluatorDraftsHandler,
  getMyInterviewFeedbackReportsHandler,
  getSessionHandler,
  getTemplatesHandler,
  getTpoAnalyticsHandler,
  listMySessionsHandler,
  pauseSessionHandler,
  resumeSessionHandler,
  reviewRecruitmentDraftHandler,
  submitAnswerHandler,
} from "./mockInterview.controller.js";

const router = express.Router();
const TPO_VIEWER_ROLES = ["Admin", "TPO", "College", "Faculty"];
const EVALUATOR_ROLES = ["Admin", "TPO", "College", "Company", "Recruiter", "Evaluator", "Faculty"];

router.route("/templates").get(authorizePermissions("Student"), getTemplatesHandler);
router
  .route("/sessions")
  .get(authorizePermissions("Student"), listMySessionsHandler)
  .post(authorizePermissions("Student"), requireAiFeatureAccess("S14_06_MOCK_INTERVIEW"), careerAssistantLimiter, createSessionHandler);

router.route("/sessions/:sessionId").get(authorizePermissions("Student"), getSessionHandler);
router.route("/sessions/:sessionId/questions/:questionId/answer").post(authorizePermissions("Student"), requireAiFeatureAccess("S14_06_MOCK_INTERVIEW"), careerAssistantLimiter, submitAnswerHandler);
router.route("/sessions/:sessionId/pause").post(authorizePermissions("Student"), pauseSessionHandler);
router.route("/sessions/:sessionId/resume").post(authorizePermissions("Student"), resumeSessionHandler);
router.route("/sessions/:sessionId/complete").post(authorizePermissions("Student"), completeSessionHandler);

router.route("/tpo/analytics").get(authorizePermissions(...TPO_VIEWER_ROLES), getTpoAnalyticsHandler);

// S14-07 Interview Feedback Generation endpoints
router.route("/feedback/my").get(authorizePermissions("Student"), getMyInterviewFeedbackReportsHandler);
router.route("/sessions/:sessionId/feedback-report").post(authorizePermissions("Student"), requireAiFeatureAccess("S14_07_INTERVIEW_FEEDBACK"), careerAssistantLimiter, generateMockFeedbackReportHandler);
router.route("/feedback/recruitment/:interviewFeedbackId/draft").post(authorizePermissions(...EVALUATOR_ROLES), requireAiFeatureAccess("S14_07_INTERVIEW_FEEDBACK"), careerAssistantLimiter, generateRecruitmentDraftHandler);
router.route("/feedback/recruitment/:reportId/review").post(authorizePermissions(...EVALUATOR_ROLES), reviewRecruitmentDraftHandler);
router.route("/feedback/evaluator/drafts").get(authorizePermissions(...EVALUATOR_ROLES), getEvaluatorDraftsHandler);

export default router;
