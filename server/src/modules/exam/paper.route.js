import { Router } from "express";
const router = Router();

import {
  createPaper,
  deletePaper,
  getAllPaper,
  recordViolation,
  saveCameraSnapshot,
  autoSubmitPaper,
  startExamSession,
  getPaperWithProctoring,
} from "./paper.controller.js";
import { validatePaperParam } from "../../middleware/validationMiddleware.js";
import { requireRole } from "../../middleware/authMiddleware.js";
import { CANONICAL_ROLES } from "../../rbac/roleRegistry.js";

const PAPER_VIEW_ROLES = [
  CANONICAL_ROLES.SUPER_ADMIN,
  CANONICAL_ROLES.RECRUITER_COMPANY_HR,
  CANONICAL_ROLES.COLLEGE_ADMIN,
  CANONICAL_ROLES.TPO_PLACEMENT_OFFICER,
  CANONICAL_ROLES.ACADEMIC_TRAINING_COORDINATOR,
  CANONICAL_ROLES.EVALUATOR_MENTOR,
];

router
  .route("/:id")
  .post(requireRole(CANONICAL_ROLES.STUDENT), createPaper)
  .get(requireRole(...PAPER_VIEW_ROLES), getAllPaper);
router
  .route("/:id")
  .delete(
    requireRole(CANONICAL_ROLES.SUPER_ADMIN, CANONICAL_ROLES.RECRUITER_COMPANY_HR),
    validatePaperParam,
    deletePaper,
  );

// Proctoring endpoints
router.route("/session/:examId").post(requireRole(CANONICAL_ROLES.STUDENT), startExamSession);
router.route("/:paperId/violation").post(requireRole(CANONICAL_ROLES.STUDENT), recordViolation);
router.route("/:paperId/snapshot").post(requireRole(CANONICAL_ROLES.STUDENT), saveCameraSnapshot);
router
  .route("/:paperId/auto-submit")
  .post(
    requireRole(
      CANONICAL_ROLES.STUDENT,
      CANONICAL_ROLES.RECRUITER_COMPANY_HR,
      CANONICAL_ROLES.SUPER_ADMIN,
    ),
    autoSubmitPaper,
  );
router
  .route("/:paperId/proctoring")
  .get(requireRole(...PAPER_VIEW_ROLES, CANONICAL_ROLES.STUDENT), getPaperWithProctoring);

export default router;
