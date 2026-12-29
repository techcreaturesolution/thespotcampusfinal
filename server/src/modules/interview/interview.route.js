import { Router } from "express";
import { authorizePermissions } from "../../middleware/authMiddleware.js";
const router = Router();

import {
  scheduleInterview,
  bulkScheduleInterviews,
  getJobInterviews,
  getStudentInterviews,
  getInterview,
  getInterviewByRoom,
  startInterview,
  endInterview,
  cancelInterview,
  getAllCompanyInterviews,
  updateInterview,
} from "./interview.controller.js";

const INTERVIEW_MANAGERS = ["Admin", "Company", "Recruiter", "TPO", "College", "Evaluator & Mentor"];
const INTERVIEW_PARTICIPANTS = [...INTERVIEW_MANAGERS, "Student"];

// Company / TPO / Evaluator
router.route("/").post(authorizePermissions(...INTERVIEW_MANAGERS), scheduleInterview).get(authorizePermissions(...INTERVIEW_MANAGERS), getAllCompanyInterviews);
router.route("/bulk").post(authorizePermissions(...INTERVIEW_MANAGERS), bulkScheduleInterviews);
router.route("/job/:jobId").get(authorizePermissions(...INTERVIEW_MANAGERS), getJobInterviews);

// Student
router.route("/student").get(authorizePermissions("Student"), getStudentInterviews);

// Shared
router.route("/room/:roomId").get(authorizePermissions(...INTERVIEW_PARTICIPANTS), getInterviewByRoom);
router.route("/:id").get(authorizePermissions(...INTERVIEW_PARTICIPANTS), getInterview).patch(authorizePermissions(...INTERVIEW_MANAGERS), updateInterview);
router.route("/:id/start").patch(authorizePermissions(...INTERVIEW_MANAGERS), startInterview);
router.route("/:id/end").patch(authorizePermissions(...INTERVIEW_MANAGERS), endInterview);
router.route("/:id/cancel").patch(authorizePermissions(...INTERVIEW_MANAGERS), cancelInterview);

export default router;
