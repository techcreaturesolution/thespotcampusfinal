import { Router } from "express";
import { authorizePermissions } from "../../middleware/authMiddleware.js";
import {
  activateDecisionConfigHandler,
  approveStageDecisionHandler,
  bulkCalculateStageDecisionsHandler,
  calculateStageDecisionHandler,
  createDecisionConfigHandler,
  finalizeStageDecisionHandler,
  getApplicationDecisionHandler,
  getApplicationDecisionHistoryHandler,
  getStageDecisionsDashboardHandler,
  overrideStageDecisionHandler,
  reopenStageDecisionHandler,
} from "./stageDecision.controller.js";

const router = Router();
const MANAGER_ROLES = ["Admin", "TPO", "College", "Company", "Recruiter"];

// Decision rule configuration
router
  .route("/recruitment-stages/:stageId/decision-configs")
  .post(authorizePermissions(...MANAGER_ROLES), createDecisionConfigHandler);
router
  .route("/decision-configs/:configId/activate")
  .patch(authorizePermissions(...MANAGER_ROLES), activateDecisionConfigHandler);

// Application decision lifecycle
router
  .route("/applications/:applicationId/decision")
  .get(authorizePermissions(...MANAGER_ROLES, "Student"), getApplicationDecisionHandler);
router
  .route("/applications/:applicationId/decision/calculate")
  .post(authorizePermissions(...MANAGER_ROLES), calculateStageDecisionHandler);
router
  .route("/applications/:applicationId/decision/approve")
  .post(authorizePermissions(...MANAGER_ROLES), approveStageDecisionHandler);
router
  .route("/applications/:applicationId/decision/finalize")
  .post(authorizePermissions(...MANAGER_ROLES), finalizeStageDecisionHandler);
router
  .route("/applications/:applicationId/decision/override")
  .post(authorizePermissions(...MANAGER_ROLES), overrideStageDecisionHandler);
router
  .route("/applications/:applicationId/decision/reopen")
  .post(authorizePermissions(...MANAGER_ROLES), reopenStageDecisionHandler);
router
  .route("/applications/:applicationId/decision/history")
  .get(authorizePermissions(...MANAGER_ROLES), getApplicationDecisionHistoryHandler);

// Stage-level dashboard & bulk calculation
router
  .route("/recruitment-stages/:stageId/decisions")
  .get(authorizePermissions(...MANAGER_ROLES), getStageDecisionsDashboardHandler);
router
  .route("/recruitment-stages/:stageId/decisions/bulk-calculate")
  .post(authorizePermissions(...MANAGER_ROLES), bulkCalculateStageDecisionsHandler);

export default router;
