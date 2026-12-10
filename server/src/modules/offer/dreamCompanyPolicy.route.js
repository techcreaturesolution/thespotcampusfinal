import { Router } from "express";
import { authorizePermissions } from "../../middleware/authMiddleware.js";
import {
  activatePolicyHandler,
  assignDreamCompanyHandler,
  createPolicyHandler,
  deactivatePolicyHandler,
  evaluatePolicyHandler,
  getDreamPolicyReportHandler,
  getStudentDreamStateHandler,
  getStudentEvaluationsHandler,
  listDreamCompaniesHandler,
  listPoliciesHandler,
  overridePolicyHandler,
  removeDreamCompanyHandler,
  updateDreamCompanyHandler,
  updatePolicyHandler,
} from "./dreamCompanyPolicy.controller.js";

const router = Router();
const POLICY_MANAGERS = ["Admin", "TPO", "College", "University"];

// Static routes before /:id
router
  .route("/companies")
  .get(authorizePermissions(...POLICY_MANAGERS), listDreamCompaniesHandler)
  .post(authorizePermissions(...POLICY_MANAGERS), assignDreamCompanyHandler);

router
  .route("/companies/:companyId")
  .patch(authorizePermissions(...POLICY_MANAGERS), updateDreamCompanyHandler)
  .delete(authorizePermissions(...POLICY_MANAGERS), removeDreamCompanyHandler);

router
  .route("/evaluate")
  .post(authorizePermissions(...POLICY_MANAGERS, "Student"), evaluatePolicyHandler);

router
  .route("/override")
  .post(authorizePermissions("Admin", "TPO"), overridePolicyHandler);

router
  .route("/evaluations/:studentId")
  .get(authorizePermissions(...POLICY_MANAGERS), getStudentEvaluationsHandler);

router
  .route("/student-state/:studentId")
  .get(authorizePermissions(...POLICY_MANAGERS, "Student"), getStudentDreamStateHandler);

router
  .route("/report")
  .get(authorizePermissions(...POLICY_MANAGERS), getDreamPolicyReportHandler);

router
  .route("/")
  .get(authorizePermissions(...POLICY_MANAGERS), listPoliciesHandler)
  .post(authorizePermissions(...POLICY_MANAGERS), createPolicyHandler);

router
  .route("/:id")
  .put(authorizePermissions(...POLICY_MANAGERS), updatePolicyHandler)
  .patch(authorizePermissions(...POLICY_MANAGERS), updatePolicyHandler);

router
  .route("/:id/activate")
  .post(authorizePermissions(...POLICY_MANAGERS), activatePolicyHandler);

router
  .route("/:id/deactivate")
  .post(authorizePermissions(...POLICY_MANAGERS), deactivatePolicyHandler);

export default router;
