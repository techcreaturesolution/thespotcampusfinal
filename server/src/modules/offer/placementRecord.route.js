import { Router } from "express";
import { authorizePermissions } from "../../middleware/authMiddleware.js";
import {
  cancelPlacementRecordHandler,
  confirmPlacementRecordHandler,
  createPlacementRecordHandler,
  getPlacementHistoryHandler,
  getPlacementRecordHandler,
  getStudentPlacementHandler,
  getVerificationHistoryHandler,
  getVerificationQueueHandler,
  listPlacementsHandler,
  rejectPlacementVerificationHandler,
  requestPlacementCorrectionHandler,
  resubmitVerificationHandler,
  revokePlacementRecordHandler,
  revokeVerificationHandler,
  verifyPlacementRecordHandler,
} from "./placementRecord.controller.js";

const router = Router();
const PLACEMENT_MANAGERS = ["Admin", "TPO", "College", "University", "Company", "Recruiter"];

router
  .route("/student/my")
  .get(authorizePermissions("Student"), getStudentPlacementHandler);

router
  .route("/verification/pending")
  .get(authorizePermissions("Admin", "TPO", "College", "University"), getVerificationQueueHandler);

router
  .route("/")
  .get(authorizePermissions(...PLACEMENT_MANAGERS), listPlacementsHandler)
  .post(authorizePermissions(...PLACEMENT_MANAGERS), createPlacementRecordHandler);

router
  .route("/:id")
  .get(authorizePermissions(...PLACEMENT_MANAGERS, "Student"), getPlacementRecordHandler);

router
  .route("/:id/history")
  .get(authorizePermissions(...PLACEMENT_MANAGERS, "Student"), getPlacementHistoryHandler);

router
  .route("/:id/verify")
  .post(authorizePermissions("Admin", "TPO"), verifyPlacementRecordHandler);

router
  .route("/:id/reject")
  .post(authorizePermissions("Admin", "TPO"), rejectPlacementVerificationHandler);

router
  .route("/:id/request-correction")
  .post(authorizePermissions("Admin", "TPO"), requestPlacementCorrectionHandler);

router
  .route("/:id/resubmit-verification")
  .post(authorizePermissions("Admin", "TPO", "College"), resubmitVerificationHandler);

router
  .route("/:id/revoke-verification")
  .post(authorizePermissions("Admin", "TPO"), revokeVerificationHandler);

router
  .route("/:id/verification-history")
  .get(authorizePermissions("Admin", "TPO", "College", "Student"), getVerificationHistoryHandler);

router
  .route("/:id/confirm")
  .post(authorizePermissions("Admin", "TPO"), confirmPlacementRecordHandler);

router
  .route("/:id/revoke")
  .post(authorizePermissions("Admin", "TPO"), revokePlacementRecordHandler);

router
  .route("/:id/cancel")
  .post(authorizePermissions("Admin", "TPO"), cancelPlacementRecordHandler);

export default router;
