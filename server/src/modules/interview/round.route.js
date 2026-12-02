import { Router } from "express";
const router = Router();
import { authorizePermissions } from "../../middleware/authMiddleware.js";

import {
  addRoundsToJob,
  getJobRounds,
  addJobRoundHandler,
  updateJobRoundHandler,
  reorderJobRoundsHandler,
  archiveOrDeleteJobRoundHandler,
  updateRoundStatus,
  getRoundCandidates,
  advanceCandidates,
  updateCandidateRound,
  initializeFirstRound,
  getRoundProgress,
  getStudentRoundStatus,
} from "./round.controller.js";

const ROUND_CONFIG_ROLES = ["Admin", "Company", "Recruiter", "TPO", "College"];

// Job rounds configuration & management
router
  .route("/job/:id/rounds")
  .get(getJobRounds)
  .post(authorizePermissions(...ROUND_CONFIG_ROLES), addRoundsToJob);
router.route("/job/:id/rounds/add").post(authorizePermissions(...ROUND_CONFIG_ROLES), addJobRoundHandler);
router.route("/job/:jobId/rounds/reorder").patch(authorizePermissions(...ROUND_CONFIG_ROLES), reorderJobRoundsHandler);
router
  .route("/job/:jobId/round/:roundId")
  .patch(authorizePermissions(...ROUND_CONFIG_ROLES), updateJobRoundHandler)
  .delete(authorizePermissions(...ROUND_CONFIG_ROLES), archiveOrDeleteJobRoundHandler);
router.route("/job/:jobId/round/:roundId/status").patch(authorizePermissions(...ROUND_CONFIG_ROLES), updateRoundStatus);
router.route("/job/:jobId/round/:roundNumber/candidates").get(authorizePermissions(...ROUND_CONFIG_ROLES), getRoundCandidates);
router.route("/job/:jobId/advance").post(authorizePermissions(...ROUND_CONFIG_ROLES), advanceCandidates);
router.route("/job/:jobId/initialize").post(authorizePermissions(...ROUND_CONFIG_ROLES), initializeFirstRound);
router.route("/job/:jobId/progress").get(authorizePermissions(...ROUND_CONFIG_ROLES), getRoundProgress);

// Candidate round management
router.route("/candidate/:id").patch(authorizePermissions(...ROUND_CONFIG_ROLES), updateCandidateRound);

// Student view
router.route("/student/job/:jobId").get(authorizePermissions("Admin", "Company", "Recruiter", "TPO", "College", "Student"), getStudentRoundStatus);

export default router;
