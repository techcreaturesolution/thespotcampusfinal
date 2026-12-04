import { Router } from "express";
import { authorizePermissions } from "../../middleware/authMiddleware.js";
import {
  getUnifiedAttemptResultHandler,
  getUnifiedAttemptStateHandler,
  launchUnifiedAssessmentHandler,
  saveUnifiedAnswersHandler,
  submitUnifiedAttemptHandler,
} from "./examIntegration.controller.js";

const router = Router();

router
  .route("/:sourceType/:sourceId/start")
  .post(authorizePermissions("Student"), launchUnifiedAssessmentHandler);
router
  .route("/attempts/:attemptId")
  .get(authorizePermissions("Student"), getUnifiedAttemptStateHandler);
router
  .route("/attempts/:attemptId/answers")
  .put(authorizePermissions("Student"), saveUnifiedAnswersHandler);
router
  .route("/attempts/:attemptId/submit")
  .post(authorizePermissions("Student"), submitUnifiedAttemptHandler);
router
  .route("/attempts/:attemptId/result")
  .get(authorizePermissions("Student"), getUnifiedAttemptResultHandler);

export default router;
