import express from "express";
import { authorizePermissions } from "../../middleware/authMiddleware.js";
import {
  cancelCareerEventHandler,
  createCareerEventHandler,
  getEventOutcomeReportHandler,
  listCareerEventsHandler,
  listEventRegistrationsHandler,
  markEventAttendanceHandler,
  registerCareerEventHandler,
  submitEventFeedbackHandler,
  updateCareerEventStatusHandler,
} from "./careerEvent.controller.js";

const router = express.Router();
const MANAGER_ROLES = ["Admin", "TPO", "College", "Faculty"];

router
  .route("/")
  .get(listCareerEventsHandler)
  .post(authorizePermissions(...MANAGER_ROLES), createCareerEventHandler);

router.route("/:id/status").patch(authorizePermissions(...MANAGER_ROLES), updateCareerEventStatusHandler);
router
  .route("/:id/register")
  .post(authorizePermissions("Student"), registerCareerEventHandler)
  .delete(authorizePermissions("Student"), cancelCareerEventHandler);

router.route("/:id/registrations").get(authorizePermissions(...MANAGER_ROLES), listEventRegistrationsHandler);
router.route("/:id/attendance").post(authorizePermissions(...MANAGER_ROLES), markEventAttendanceHandler);
router.route("/:id/feedback").post(submitEventFeedbackHandler);
router.route("/:id/reports").get(authorizePermissions(...MANAGER_ROLES), getEventOutcomeReportHandler);

export default router;
