import { Router } from "express";
const router = Router();
import {
  authenticateUser,
  authorizePermissions,
  requireSubscriptionFeature,
} from "../../middleware/authMiddleware.js";
import { StatusCodes } from "http-status-codes";
import { listStudentSelectableResumes } from "../resumeVersions/jobResumeConfig.service.js";
import { 
  uploadProfileImage, 
  uploadResume, 
  validateUploadedFile 
} from "../../middleware/fileUploadMiddleware.js";
import { studentValidation } from "../../middleware/validationMiddleware.js";

import {
  getAllStudents,
  createStudent,
  getStudent,
  updateStudent,
  deleteStudent,
  verifyStudent,
  getMyCareerPreferences,
  updateMyCareerPreferences,
  getMyDashboard,
} from "./student.controller.js";

import {
  getResume,
  saveResume,
  generateAiSummaries,
} from "./resume.controller.js";

// Student list & register
router.route("/")
  .get(authenticateUser, authorizePermissions("Admin", "College", "University", "TPO"), getAllStudents)
  .post(uploadProfileImage, validateUploadedFile, studentValidation, createStudent);

router.patch("/:id/verify", authenticateUser, authorizePermissions("Admin", "College", "TPO"), verifyStudent);

// S6-02: Selectable resumes list for authenticated student
router.get(
  "/me/resumes",
  authenticateUser,
  authorizePermissions("Student"),
  async (req, res) => {
    const resumes = await listStudentSelectableResumes(req.user.userId);
    res.status(StatusCodes.OK).json({ resumes });
  },
);

// STU-FR-007: Student Career Preferences
router
  .route("/me/preferences")
  .get(authenticateUser, authorizePermissions("Student"), getMyCareerPreferences)
  .put(authenticateUser, authorizePermissions("Student"), updateMyCareerPreferences);

// SCR-STU-01: Student Dashboard Summary
router.get(
  "/me/dashboard",
  authenticateUser,
  authorizePermissions("Student"),
  getMyDashboard,
);

const requireCvSub = requireSubscriptionFeature("cv_builder_enabled", { exemptRoles: ["Admin"] });

// Student Resume/CV builder endpoints  
router.route("/resume/me")
  .get(authenticateUser, requireCvSub, getResume)
  .post(authenticateUser, requireCvSub, uploadResume, validateUploadedFile, saveResume);
router.post("/resume/ai-summaries", authenticateUser, requireCvSub, generateAiSummaries);

// Student CRUD by ID
router
  .route("/:id")
  .get(authenticateUser, authorizePermissions("Admin", "College", "University", "TPO", "Student"), getStudent)
  .patch(authenticateUser, authorizePermissions("Admin", "College", "TPO", "Student"), uploadProfileImage, validateUploadedFile, updateStudent)
  .delete(authenticateUser, authorizePermissions("Admin"), deleteStudent);

export default router;
