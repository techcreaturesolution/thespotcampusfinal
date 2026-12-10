import { Router } from "express";
const router = Router();

import {
  getAllExams,
  getExam,
  getExamById,
  createExamFromJD,
  updateExam,
  deleteExam,
  updateProctoringSettings,
  reviewGeneratedExamQuestions,
} from "./exam.controller.js";
import { validateExamParam } from "../../middleware/validationMiddleware.js";
import { requireRole } from "../../middleware/authMiddleware.js";
import { CANONICAL_ROLES } from "../../rbac/roleRegistry.js";

const EXAM_VIEW_ROLES = [
  CANONICAL_ROLES.SUPER_ADMIN,
  CANONICAL_ROLES.RECRUITER_COMPANY_HR,
  CANONICAL_ROLES.COLLEGE_ADMIN,
  CANONICAL_ROLES.TPO_PLACEMENT_OFFICER,
  CANONICAL_ROLES.ACADEMIC_TRAINING_COORDINATOR,
  CANONICAL_ROLES.EVALUATOR_MENTOR,
];

const EXAM_MANAGE_ROLES = [
  CANONICAL_ROLES.SUPER_ADMIN,
  CANONICAL_ROLES.RECRUITER_COMPANY_HR,
  CANONICAL_ROLES.ACADEMIC_TRAINING_COORDINATOR,
];

router.route("/").get(requireRole(...EXAM_VIEW_ROLES), getAllExams);
router.route("/from-jd").post(requireRole(...EXAM_MANAGE_ROLES), createExamFromJD);
router
  .route("/:id")
  .get(requireRole(...EXAM_VIEW_ROLES, CANONICAL_ROLES.STUDENT), getExam)
  .patch(requireRole(...EXAM_MANAGE_ROLES), validateExamParam, updateExam)
  .delete(requireRole(...EXAM_MANAGE_ROLES), validateExamParam, deleteExam);
router.route("/detail/:id").get(requireRole(...EXAM_VIEW_ROLES), validateExamParam, getExamById);
router.route("/:id/proctoring").patch(requireRole(...EXAM_MANAGE_ROLES), validateExamParam, updateProctoringSettings);
router.route("/:id/review-ai-questions").patch(requireRole(...EXAM_MANAGE_ROLES), validateExamParam, reviewGeneratedExamQuestions);

export default router;
