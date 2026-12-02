import { Router } from "express";
import { authorizePermissions } from "../../middleware/authMiddleware.js";
import {
  addProblemHandler,
  addTestCaseHandler,
  codingLifecycleHandler,
  createCodingRoundHandler,
  finalizeCodingAttemptHandler,
  getCodingStatsHandler,
  getStudentCodingOverviewHandler,
  publishCodingResultsHandler,
  runSampleTestsHandler,
  saveCodingDraftHandler,
  startCodingAttemptHandler,
  submitCodingSolutionHandler,
} from "./coding.controller.js";

const router = Router();
const MANAGER_ROLES = ["Admin", "TPO", "College", "Company", "Recruiter"];

// Manager / TPO / Recruiter routes
router.route("/").post(authorizePermissions(...MANAGER_ROLES), createCodingRoundHandler);
router.route("/:examId/problems").post(authorizePermissions(...MANAGER_ROLES), addProblemHandler);
router.route("/:examId/problems/:problemId/test-cases").post(authorizePermissions(...MANAGER_ROLES), addTestCaseHandler);
router.route("/:examId/lifecycle").patch(authorizePermissions(...MANAGER_ROLES), codingLifecycleHandler);
router.route("/:examId/publish-results").post(authorizePermissions(...MANAGER_ROLES), publishCodingResultsHandler);
router.route("/:examId/dashboard").get(authorizePermissions(...MANAGER_ROLES), getCodingStatsHandler);

// Student routes
router.route("/:examId/student/overview").get(authorizePermissions("Student"), getStudentCodingOverviewHandler);
router.route("/:examId/student/start").post(authorizePermissions("Student"), startCodingAttemptHandler);
router.route("/student/attempts/:attemptId/draft").patch(authorizePermissions("Student"), saveCodingDraftHandler);
router.route("/student/attempts/:attemptId/run").post(authorizePermissions("Student"), runSampleTestsHandler);
router.route("/student/attempts/:attemptId/submit-solution").post(authorizePermissions("Student"), submitCodingSolutionHandler);
router.route("/student/attempts/:attemptId/finalize").post(authorizePermissions("Student"), finalizeCodingAttemptHandler);

export default router;
