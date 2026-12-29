import express from "express";
import { authorizePermissions } from "../../middleware/authMiddleware.js";
import {
  assignMentorHandler,
  createGoalHandler,
  createRequestHandler,
  getAnalyticsHandler,
  getMentorWorkspaceHandler,
  getSessionDetailsHandler,
  listMentorsHandler,
  registerMentorHandler,
  scheduleSessionHandler,
  submitFeedbackHandler,
  updateRequestStatusHandler,
} from "./mentorship.controller.js";

const router = express.Router();
const COORDINATOR_ROLES = ["Admin", "TPO", "College", "Academic & Training Coordinator"];
const MENTOR_AND_COORDINATOR_ROLES = [...COORDINATOR_ROLES, "Evaluator & Mentor"];
const ALL_MENTORSHIP_PARTICIPANTS = ["Student", ...MENTOR_AND_COORDINATOR_ROLES];

router.route("/mentors/register").post(authorizePermissions("Student", ...MENTOR_AND_COORDINATOR_ROLES), registerMentorHandler);
router.route("/mentors").get(authorizePermissions(...ALL_MENTORSHIP_PARTICIPANTS), listMentorsHandler);
router.route("/mentor/workspace").get(authorizePermissions(...MENTOR_AND_COORDINATOR_ROLES), getMentorWorkspaceHandler);
router.route("/requests").post(authorizePermissions("Student"), createRequestHandler);
router.route("/requests/:id/status").patch(authorizePermissions(...ALL_MENTORSHIP_PARTICIPANTS), updateRequestStatusHandler);
router.route("/assignments").post(authorizePermissions(...COORDINATOR_ROLES), assignMentorHandler);
router.route("/goals").post(authorizePermissions(...ALL_MENTORSHIP_PARTICIPANTS), createGoalHandler);
router.route("/sessions").post(authorizePermissions(...MENTOR_AND_COORDINATOR_ROLES), scheduleSessionHandler);
router.route("/sessions/:id").get(authorizePermissions(...ALL_MENTORSHIP_PARTICIPANTS), getSessionDetailsHandler);
router.route("/feedback").post(authorizePermissions(...ALL_MENTORSHIP_PARTICIPANTS), submitFeedbackHandler);
router.route("/analytics").get(authorizePermissions(...COORDINATOR_ROLES), getAnalyticsHandler);

export default router;
