import express from "express";
import multer from "multer";
import { authorizePermissions } from "../../middleware/authMiddleware.js";
import { careerAssistantLimiter } from "../../config/rateLimiter.js";
import { requireAiFeatureAccess } from "../aiGovernance/aiGovernance.service.js";
import { MAX_RESUME_SIZE_BYTES } from "./resumeParser.service.js";
import {
  analyzeResumeHandler,
  approveSectionRewriteHandler,
  compareFeedbackVersionsHandler,
  deleteMyResumeHandler,
  generateFeedbackHandler,
  generateSectionRewriteHandler,
  getMyFeedbackReportsHandler,
  getMyResumesHandler,
  updateFeedbackItemStatusHandler,
  uploadResumeHandler,
} from "./resumeAnalysis.controller.js";

const router = express.Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_RESUME_SIZE_BYTES },
});

router
  .route("/")
  .get(authorizePermissions("Student"), getMyResumesHandler)
  .post(authorizePermissions("Student"), upload.single("resume"), uploadResumeHandler);

router.route("/:resumeId").delete(authorizePermissions("Student"), deleteMyResumeHandler);
router.route("/:resumeId/analyze").post(authorizePermissions("Student"), requireAiFeatureAccess("S14_02_RESUME_ANALYSIS"), careerAssistantLimiter, analyzeResumeHandler);
router.route("/:resumeId/rewrite").post(authorizePermissions("Student"), requireAiFeatureAccess("S14_02_RESUME_ANALYSIS"), careerAssistantLimiter, generateSectionRewriteHandler);
router.route("/rewrites/:rewriteId/approve").post(authorizePermissions("Student"), approveSectionRewriteHandler);

// S14-03 Resume Quality Feedback endpoints
router.route("/analyses/:analysisId/feedback").post(authorizePermissions("Student"), requireAiFeatureAccess("S14_03_RESUME_FEEDBACK"), careerAssistantLimiter, generateFeedbackHandler);
router.route("/feedback").get(authorizePermissions("Student"), getMyFeedbackReportsHandler);
router.route("/feedback/compare").get(authorizePermissions("Student"), compareFeedbackVersionsHandler);
router.route("/feedback/:feedbackId/items/:itemId").patch(authorizePermissions("Student"), updateFeedbackItemStatusHandler);

export default router;
