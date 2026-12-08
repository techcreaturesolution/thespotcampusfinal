import express from "express";
import { authorizePermissions } from "../../middleware/authMiddleware.js";
import {
  evaluateAiOutputHandler,
  getQualityAnalyticsHandler,
  runQualityBenchmarksHandler,
  submitHumanReviewDecisionHandler,
  submitUserQualityFeedbackHandler,
} from "./aiQuality.controller.js";

const router = express.Router();
const REVIEWER_ROLES = ["Admin", "TPO", "College", "Evaluator"];

router.route("/evaluate").post(authorizePermissions(...REVIEWER_ROLES), evaluateAiOutputHandler);
router.route("/evaluations").get(authorizePermissions(...REVIEWER_ROLES), getQualityAnalyticsHandler);
router.route("/analytics").get(authorizePermissions(...REVIEWER_ROLES), getQualityAnalyticsHandler);
router.route("/reviews/:id/decision").post(authorizePermissions(...REVIEWER_ROLES), submitHumanReviewDecisionHandler);
router.route("/feedback").post(submitUserQualityFeedbackHandler);
router.route("/benchmarks/run").post(authorizePermissions(...REVIEWER_ROLES), runQualityBenchmarksHandler);

export default router;
