import { Router } from "express";
import { authorizePermissions } from "../../middleware/authMiddleware.js";
import {
  exportApplicationRoundHistoryHandler,
  getApplicationRoundHistoryHandler,
  getStageRoundHistoryHandler,
} from "./roundHistory.controller.js";

const router = Router();
const MANAGER_ROLES = ["Admin", "TPO", "College", "Company", "Recruiter"];
const ALL_VIEWERS = [...MANAGER_ROLES, "Evaluator", "Faculty", "Student"];

router
  .route("/applications/:applicationId/round-history")
  .get(authorizePermissions(...ALL_VIEWERS), getApplicationRoundHistoryHandler);
router
  .route("/applications/:applicationId/timeline")
  .get(authorizePermissions(...ALL_VIEWERS), getApplicationRoundHistoryHandler);
router
  .route("/applications/:applicationId/round-history/export")
  .get(authorizePermissions(...MANAGER_ROLES), exportApplicationRoundHistoryHandler);

router
  .route("/recruitment-stages/:stageId/history")
  .get(authorizePermissions(...MANAGER_ROLES), getStageRoundHistoryHandler);

export default router;
