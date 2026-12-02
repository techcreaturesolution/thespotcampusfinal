import { Router } from "express";
import { authorizePermissions } from "../../middleware/authMiddleware.js";
import {
  addGdTopicHandler,
  assignEvaluatorsGdHandler,
  assignStudentGdHandler,
  autoAssignGdGroupsHandler,
  createGdGroupHandler,
  createGdRoundHandler,
  evaluateGdParticipantHandler,
  getGdStatsHandler,
  getStudentGdOverviewHandler,
  markGdAttendanceHandler,
  publishGdResultsHandler,
  scheduleGdSessionHandler,
} from "./gd.controller.js";

const router = Router();
const MANAGER_ROLES = ["Admin", "TPO", "College", "Company", "Recruiter"];

// Manager / TPO / Recruiter / Evaluator routes
router.route("/").post(authorizePermissions(...MANAGER_ROLES), createGdRoundHandler);
router.route("/:examId/topics").post(authorizePermissions(...MANAGER_ROLES), addGdTopicHandler);
router.route("/:examId/groups").post(authorizePermissions(...MANAGER_ROLES), createGdGroupHandler);
router.route("/:examId/groups/auto-assign").post(authorizePermissions(...MANAGER_ROLES), autoAssignGdGroupsHandler);
router.route("/:examId/groups/:groupId/assign").post(authorizePermissions(...MANAGER_ROLES), assignStudentGdHandler);
router.route("/:examId/groups/:groupId/evaluators").post(authorizePermissions(...MANAGER_ROLES), assignEvaluatorsGdHandler);
router.route("/:examId/groups/:groupId/session").patch(authorizePermissions(...MANAGER_ROLES), scheduleGdSessionHandler);
router.route("/:examId/groups/:groupId/attendance").patch(authorizePermissions(...MANAGER_ROLES), markGdAttendanceHandler);
router.route("/:examId/groups/:groupId/evaluate").post(authorizePermissions(...MANAGER_ROLES), evaluateGdParticipantHandler);
router.route("/:examId/publish-results").post(authorizePermissions(...MANAGER_ROLES), publishGdResultsHandler);
router.route("/:examId/dashboard").get(authorizePermissions(...MANAGER_ROLES), getGdStatsHandler);

// Student view
router.route("/:examId/student/overview").get(authorizePermissions("Student"), getStudentGdOverviewHandler);

export default router;
