import { Router } from "express";
import { authorizePermissions } from "../../middleware/authMiddleware.js";
import {
  advanceCandidateHandler,
  approveAdvancementHandler,
  bulkAdvanceStageCandidatesHandler,
  getApplicationAdvancementHandler,
  getApplicationStageHistoryHandler,
  getStageAdvancementStatusHandler,
  rejectAdvancementHandler,
  reopenAdvancementHandler,
} from "./candidateAdvancement.controller.js";

const router = Router();
const MANAGER_ROLES = ["Admin", "TPO", "College", "Company", "Recruiter"];

router
  .route("/applications/:applicationId/advancement")
  .get(authorizePermissions(...MANAGER_ROLES, "Student"), getApplicationAdvancementHandler);
router
  .route("/applications/:applicationId/advance")
  .post(authorizePermissions(...MANAGER_ROLES), advanceCandidateHandler);
router
  .route("/applications/:applicationId/advancement/approve")
  .post(authorizePermissions(...MANAGER_ROLES), approveAdvancementHandler);
router
  .route("/applications/:applicationId/advancement/reject")
  .post(authorizePermissions(...MANAGER_ROLES), rejectAdvancementHandler);
router
  .route("/applications/:applicationId/advancement/reopen")
  .post(authorizePermissions(...MANAGER_ROLES), reopenAdvancementHandler);
router
  .route("/applications/:applicationId/stage-history")
  .get(authorizePermissions(...MANAGER_ROLES, "Student"), getApplicationStageHistoryHandler);

router
  .route("/recruitment-stages/:stageId/advancement-status")
  .get(authorizePermissions(...MANAGER_ROLES), getStageAdvancementStatusHandler);
router
  .route("/recruitment-stages/:stageId/advance-candidates")
  .post(authorizePermissions(...MANAGER_ROLES), bulkAdvanceStageCandidatesHandler);

export default router;
