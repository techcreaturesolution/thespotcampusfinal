import express from "express";
import { authorizePermissions } from "../../middleware/authMiddleware.js";
import {
  assignMentorHandler,
  createGoalHandler,
  createRequestHandler,
  getAnalyticsHandler,
  getSessionDetailsHandler,
  listMentorsHandler,
  registerMentorHandler,
  scheduleSessionHandler,
  submitFeedbackHandler,
  updateRequestStatusHandler,
} from "./mentorship.controller.js";

const router = express.Router();
const COORDINATOR_ROLES = ["Admin", "TPO", "College", "Faculty"];

router.route("/mentors/register").post(registerMentorHandler);
router.route("/mentors").get(listMentorsHandler);
router.route("/requests").post(authorizePermissions("Student"), createRequestHandler);
router.route("/requests/:id/status").patch(updateRequestStatusHandler);
router.route("/assignments").post(authorizePermissions(...COORDINATOR_ROLES), assignMentorHandler);
router.route("/goals").post(createGoalHandler);
router.route("/sessions").post(scheduleSessionHandler);
router.route("/sessions/:id").get(getSessionDetailsHandler);
router.route("/feedback").post(submitFeedbackHandler);
router.route("/analytics").get(authorizePermissions(...COORDINATOR_ROLES), getAnalyticsHandler);

export default router;
