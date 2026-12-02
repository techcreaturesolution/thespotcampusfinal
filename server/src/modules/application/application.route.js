import { Router } from "express";
const router = Router();

import {
  getAllApplications,
  createApplication,
  updateApplication,
  deleteApplication,
  getStudentApplications,
  getCompanyApplications,
  getInstitutionApplications,
  getInstitutionApplicationDetailHandler,
  getApplicationResume,
  getApplicationEligibilityPreview,
  getMySelectableResumes,
  getApplicationStatus,
  getApplicationStatusHistoryHandler,
  withdrawApplicationHandler,
  shortlistApplicationHandler,
  bulkShortlistApplicationsHandler,
  bulkUpdateApplicationStatusHandler,
} from "./application.controller.js";

router.route("/my-resumes").get(getMySelectableResumes);
router.route("/bulk-shortlist").post(bulkShortlistApplicationsHandler);
router.route("/bulk-status").patch(bulkUpdateApplicationStatusHandler);
router.route("/status/:id").get(getApplicationStatus);
router.route("/student").get(getStudentApplications);
router.route("/company").get(getCompanyApplications);
router.route("/institution").get(getInstitutionApplications);
router.route("/institution/:id").get(getInstitutionApplicationDetailHandler);
router.route("/eligibility-preview/:id").get(getApplicationEligibilityPreview);
router.route("/:id/status-history").get(getApplicationStatusHistoryHandler);
router.route("/:id/withdraw").post(withdrawApplicationHandler);
router.route("/:id/shortlist").post(shortlistApplicationHandler);
router.route("/:id/resume").get(getApplicationResume);
router.route("/:id").get(getAllApplications).post(createApplication).patch(updateApplication).delete(deleteApplication);

export default router;
