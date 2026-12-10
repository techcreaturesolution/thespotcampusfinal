import { Router } from "express";
import { authenticateUser, authorizePermissions } from "../../middleware/authMiddleware.js";
import { generalLimiter } from "../../config/rateLimiter.js";
import {
  approveCertificateHandler,
  bulkGenerateCertificatesHandler,
  createTemplateHandler,
  deleteTemplateHandler,
  downloadCertificatePdfHandler,
  generateCertificateHandler,
  getCertificateReportsHandler,
  getEligibilityDashboardHandler,
  getMyCertificatesHandler,
  getStudentEligibilityHandler,
  getTemplateHandler,
  issueCertificateHandler,
  listTemplatesHandler,
  reissueCertificateHandler,
  revokeCertificateHandler,
  toggleTemplateStatusHandler,
  updateTemplateHandler,
  upsertRuleHandler,
  verifyCertificatePublicHandler,
} from "./certificate.controller.js";

const router = Router();
const MANAGER_ROLES = ["Admin", "TPO", "College", "Academic & Training Coordinator"];

// Public rate-limited verification endpoint
router.route("/verify/:certificateId").get(generalLimiter, verifyCertificatePublicHandler);

// Authenticated routes
router.use(authenticateUser);

// Templates
router
  .route("/templates")
  .get(authorizePermissions(...MANAGER_ROLES), listTemplatesHandler)
  .post(authorizePermissions(...MANAGER_ROLES), createTemplateHandler);
router
  .route("/templates/:id")
  .get(authorizePermissions(...MANAGER_ROLES), getTemplateHandler)
  .put(authorizePermissions(...MANAGER_ROLES), updateTemplateHandler)
  .delete(authorizePermissions(...MANAGER_ROLES), deleteTemplateHandler);
router
  .route("/templates/:id/status")
  .patch(authorizePermissions(...MANAGER_ROLES), toggleTemplateStatusHandler);

// Eligibility
router.route("/rules").put(authorizePermissions(...MANAGER_ROLES), upsertRuleHandler);
router.route("/eligibility").get(authorizePermissions(...MANAGER_ROLES), getEligibilityDashboardHandler);
router
  .route("/eligibility/:studentId")
  .get(authorizePermissions(...MANAGER_ROLES), getStudentEligibilityHandler);

// Generation & Lifecycle
router.route("/generate").post(authorizePermissions(...MANAGER_ROLES), generateCertificateHandler);
router.route("/bulk-generate").post(authorizePermissions(...MANAGER_ROLES), bulkGenerateCertificatesHandler);
router.route("/:id/approve").post(authorizePermissions(...MANAGER_ROLES), approveCertificateHandler);
router.route("/:id/issue").post(authorizePermissions(...MANAGER_ROLES), issueCertificateHandler);
router.route("/:id/reissue").post(authorizePermissions(...MANAGER_ROLES), reissueCertificateHandler);
router.route("/:id/revoke").post(authorizePermissions(...MANAGER_ROLES), revokeCertificateHandler);

// Student certificates & download
router.route("/my-certificates").get(authorizePermissions("Student"), getMyCertificatesHandler);
router
  .route("/:id/download")
  .get(authorizePermissions(...MANAGER_ROLES, "Student"), downloadCertificatePdfHandler);

// Reports
router.route("/reports").get(authorizePermissions(...MANAGER_ROLES), getCertificateReportsHandler);

export default router;
