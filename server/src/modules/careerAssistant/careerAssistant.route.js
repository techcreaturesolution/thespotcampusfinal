import express from "express";
import { authorizePermissions } from "../../middleware/authMiddleware.js";
import { careerAssistantLimiter } from "../../config/rateLimiter.js";
import { requireAiFeatureAccess } from "../aiGovernance/aiGovernance.service.js";
import {
  approvePreparationPlanHandler,
  createConversationHandler,
  deleteConversationHandler,
  generateCareerRoadmapHandler,
  generatePreparationPlanHandler,
  getCareerOverviewHandler,
  getCareerRecommendationsHandler,
  getConversationDetailHandler,
  getTpoCareerAssistantAnalyticsHandler,
  getTpoCareerRecommendationsHandler,
  listConversationsHandler,
  listPreparationPlansHandler,
  sendCareerMessageHandler,
  updatePlanActivityStatusHandler,
  upsertCareerPreferencesHandler,
} from "./careerAssistant.controller.js";

const router = express.Router();
const TPO_VIEWER_ROLES = ["Admin", "TPO", "College", "Faculty"];

// Student AI Career Assistant endpoints
router.route("/overview").get(authorizePermissions("Student"), getCareerOverviewHandler);
router.route("/preferences").put(authorizePermissions("Student"), upsertCareerPreferencesHandler);

router
  .route("/conversations")
  .get(authorizePermissions("Student"), listConversationsHandler)
  .post(authorizePermissions("Student"), createConversationHandler);

router
  .route("/conversations/:conversationId")
  .get(authorizePermissions("Student"), getConversationDetailHandler)
  .delete(authorizePermissions("Student"), deleteConversationHandler);

router.route("/chat").post(authorizePermissions("Student"), requireAiFeatureAccess("S14_01_CAREER_ASSISTANT"), careerAssistantLimiter, sendCareerMessageHandler);

router
  .route("/plans")
  .get(authorizePermissions("Student"), listPreparationPlansHandler)
  .post(authorizePermissions("Student"), careerAssistantLimiter, generatePreparationPlanHandler);

router.route("/plans/:planId/approve").post(authorizePermissions("Student"), approvePreparationPlanHandler);
router
  .route("/plans/:planId/activities/:activityId")
  .patch(authorizePermissions("Student"), updatePlanActivityStatusHandler);

// TPO / Coordinator institutional aggregated analytics (never exposes private conversations)
router.route("/tpo/analytics").get(authorizePermissions(...TPO_VIEWER_ROLES), getTpoCareerAssistantAnalyticsHandler);

// S14-08 Career Recommendations & Roadmap endpoints
router.route("/recommendations").get(authorizePermissions("Student"), requireAiFeatureAccess("S14_08_CAREER_RECOMMENDATIONS"), getCareerRecommendationsHandler);
router.route("/roadmap").post(authorizePermissions("Student"), requireAiFeatureAccess("S14_08_CAREER_RECOMMENDATIONS"), careerAssistantLimiter, generateCareerRoadmapHandler);
router.route("/tpo/career-recommendations").get(authorizePermissions(...TPO_VIEWER_ROLES), getTpoCareerRecommendationsHandler);

export default router;
