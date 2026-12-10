import express from "express";
import { authorizePermissions } from "../../middleware/authMiddleware.js";
import {
  getFeaturesHandler,
  getGovernanceAnalyticsHandler,
  getMyAiUsageHandler,
  getPoliciesHandler,
  upsertPoliciesHandler,
} from "./aiGovernance.controller.js";

const router = express.Router();
const ADMIN_ROLES = ["Admin", "TPO", "College", "Academic & Training Coordinator"];

router.route("/features").get(getFeaturesHandler);
router.route("/usage/me").get(authorizePermissions("Student"), getMyAiUsageHandler);
router
  .route("/policies")
  .get(authorizePermissions(...ADMIN_ROLES), getPoliciesHandler)
  .put(authorizePermissions(...ADMIN_ROLES), upsertPoliciesHandler);

router.route("/analytics").get(authorizePermissions(...ADMIN_ROLES), getGovernanceAnalyticsHandler);
router.route("/costs").get(authorizePermissions(...ADMIN_ROLES), getGovernanceAnalyticsHandler);

export default router;
