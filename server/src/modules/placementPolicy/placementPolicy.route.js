import express from "express";
import { authorizePermissions } from "../../middleware/authMiddleware.js";
import {
  approvePolicyHandler,
  createPolicyHandler,
  deactivatePolicyHandler,
  evaluateEligibilityHandler,
  getPolicyAuditLogsHandler,
  getPolicyByIdHandler,
  getPolicyVersionsHandler,
  listPoliciesHandler,
  publishPolicyHandler,
  rejectPolicyHandler,
  submitPolicyHandler,
  updatePolicyHandler,
} from "./placementPolicy.controller.js";

const router = express.Router();
const POLICY_AUTHORS = ["Admin", "TPO", "College", "University"];
const POLICY_APPROVERS = ["Admin", "College", "University"];

router.route("/").post(authorizePermissions(...POLICY_AUTHORS), createPolicyHandler).get(listPoliciesHandler);
router.route("/evaluate-eligibility").post(evaluateEligibilityHandler);
router.route("/:id").get(getPolicyByIdHandler).put(authorizePermissions(...POLICY_AUTHORS), updatePolicyHandler);
router.route("/:id/submit").post(authorizePermissions(...POLICY_AUTHORS), submitPolicyHandler);
router.route("/:id/approve").post(authorizePermissions(...POLICY_APPROVERS), approvePolicyHandler);
router.route("/:id/reject").post(authorizePermissions(...POLICY_APPROVERS), rejectPolicyHandler);
router.route("/:id/publish").post(authorizePermissions(...POLICY_APPROVERS), publishPolicyHandler);
router.route("/:id/deactivate").post(authorizePermissions(...POLICY_APPROVERS), deactivatePolicyHandler);
router.route("/:id/versions").get(getPolicyVersionsHandler);
router.route("/:id/audit-logs").get(authorizePermissions(...POLICY_AUTHORS), getPolicyAuditLogsHandler);

export default router;
