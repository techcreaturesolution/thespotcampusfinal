import { Router } from "express";
import { authorizePermissions } from "../../middleware/authMiddleware.js";
import {
  activateScoringConfigHandler,
  archiveScoringConfigHandler,
  createScoringConfigHandler,
  finalizeScorecardHandler,
  getActiveScoringConfigHandler,
  getApplicationScoreSummaryHandler,
  getSessionScorecardsHandler,
  reopenScorecardHandler,
  saveOrSubmitScorecardHandler,
} from "./interviewScoring.controller.js";

const router = Router();
const MANAGER_ROLES = ["Admin", "TPO", "College", "Company", "Recruiter"];
const EVALUATOR_ROLES = [...MANAGER_ROLES, "Evaluator", "Faculty"];

// Config management
router.route("/round/:examId/configs").post(authorizePermissions(...MANAGER_ROLES), createScoringConfigHandler);
router.route("/round/:examId/configs/active").get(authorizePermissions(...EVALUATOR_ROLES), getActiveScoringConfigHandler);
router.route("/configs/:configId/activate").patch(authorizePermissions(...MANAGER_ROLES), activateScoringConfigHandler);
router.route("/configs/:configId/archive").patch(authorizePermissions(...MANAGER_ROLES), archiveScoringConfigHandler);

// Scorecard evaluation & panel lifecycle
router
  .route("/sessions/:sessionId/scorecards")
  .get(authorizePermissions(...EVALUATOR_ROLES, "Student"), getSessionScorecardsHandler)
  .post(authorizePermissions(...EVALUATOR_ROLES), saveOrSubmitScorecardHandler);

router.route("/scorecards/:scorecardId/finalize").post(authorizePermissions(...MANAGER_ROLES), finalizeScorecardHandler);
router.route("/scorecards/:scorecardId/reopen").post(authorizePermissions(...MANAGER_ROLES), reopenScorecardHandler);

// Application summary
router
  .route("/applications/:applicationId/summary")
  .get(authorizePermissions(...MANAGER_ROLES, "Student"), getApplicationScoreSummaryHandler);

export default router;
