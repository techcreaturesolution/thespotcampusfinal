import { Router } from "express";
import { authorizePermissions } from "../../middleware/authMiddleware.js";
import {
  assignEvaluatorHandler,
  autoAssignEvaluatorsHandler,
  bulkAssignEvaluatorsHandler,
  getManagerAssignmentDashboardHandler,
  getMyEvaluatorAssignmentsHandler,
  reassignEvaluatorHandler,
  respondAssignmentHandler,
} from "./evaluatorAssignment.controller.js";

const router = Router();
const MANAGER_ROLES = ["Admin", "TPO", "College", "Company", "Recruiter"];
const EVALUATOR_ROLES = [...MANAGER_ROLES, "Evaluator", "Faculty"];

// Manager / TPO / Admin routes
router.route("/round/:examId/assign").post(authorizePermissions(...MANAGER_ROLES), assignEvaluatorHandler);
router.route("/round/:examId/bulk-assign").post(authorizePermissions(...MANAGER_ROLES), bulkAssignEvaluatorsHandler);
router.route("/round/:examId/auto-assign").post(authorizePermissions(...MANAGER_ROLES), autoAssignEvaluatorsHandler);
router.route("/round/:examId/dashboard").get(authorizePermissions(...MANAGER_ROLES), getManagerAssignmentDashboardHandler);
router.route("/:assignmentId/reassign").post(authorizePermissions(...MANAGER_ROLES), reassignEvaluatorHandler);

// Evaluator routes (Students strictly blocked!)
router.route("/my-assignments").get(authorizePermissions(...EVALUATOR_ROLES), getMyEvaluatorAssignmentsHandler);
router.route("/:assignmentId/respond").patch(authorizePermissions(...EVALUATOR_ROLES), respondAssignmentHandler);

export default router;
