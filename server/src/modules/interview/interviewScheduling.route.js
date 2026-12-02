import { Router } from "express";
import { authorizePermissions } from "../../middleware/authMiddleware.js";
import {
  autoScheduleHandler,
  cancelScheduleHandler,
  confirmCandidateScheduleHandler,
  createScheduleHandler,
  generateSlotsHandler,
  getSchedulingCalendarHandler,
  rescheduleHandler,
} from "./interviewScheduling.controller.js";

const router = Router();
const MANAGER_ROLES = ["Admin", "TPO", "College", "Company", "Recruiter"];

router.route("/slots").post(authorizePermissions(...MANAGER_ROLES), generateSlotsHandler);
router.route("/round/:examId/schedule").post(authorizePermissions(...MANAGER_ROLES), createScheduleHandler);
router.route("/round/:examId/auto-schedule").post(authorizePermissions(...MANAGER_ROLES), autoScheduleHandler);
router.route("/round/:examId/calendar").get(authorizePermissions(...MANAGER_ROLES), getSchedulingCalendarHandler);
router.route("/sessions/:sessionId/reschedule").patch(authorizePermissions(...MANAGER_ROLES), rescheduleHandler);
router.route("/sessions/:sessionId/cancel").patch(authorizePermissions(...MANAGER_ROLES), cancelScheduleHandler);
router.route("/sessions/:sessionId/confirm").patch(authorizePermissions("Student"), confirmCandidateScheduleHandler);

export default router;
