import { Router } from "express";
import { authorizePermissions } from "../../middleware/authMiddleware.js";
import { createPlacementRecordHandler } from "./placementRecord.controller.js";
import {
  acceptOfferHandler,
  approveOfferLetterHandler,
  compareStudentOffersHandler,
  createJoiningStatusHandler,
  createOfferHandler,
  createOfferLetterTemplateHandler,
  declineOfferHandler,
  downloadOfferLetterHandler,
  generateOfferLetterHandler,
  getJoiningStatusHandler,
  getJoiningStatusHistoryHandler,
  getManagerStudentOffersHandler,
  getOfferByIdHandler,
  getOfferHistoryHandler,
  getOfferLetterHandler,
  getOfferLetterVersionsHandler,
  getOfferPackageHandler,
  getOfferResponseHandler,
  getStudentJoiningOverviewHandler,
  getStudentOfferDetailHandler,
  getStudentOffersPortfolioHandler,
  getTpoMultipleOffersHandler,
  issueOfferLetterHandler,
  listJoiningDashboardHandler,
  listOfferLetterTemplatesHandler,
  listOffersHandler,
  previewOfferLetterHandler,
  reorderOfferPackageHandler,
  reopenOfferResponseHandler,
  reportStudentJoiningHandler,
  resolveOfferConflictHandler,
  respondToOfferLetterHandler,
  submitOfferLetterHandler,
  updateJoiningStatusHandler,
  updateOfferDraftHandler,
  upsertOfferPackageHandler,
  verifyJoiningStatusHandler,
  withdrawOfferLetterHandler,
} from "./offer.controller.js";

const router = Router();
const OFFER_MANAGER_ROLES = ["Admin", "TPO", "College", "University", "Company", "Recruiter"];

router
  .route("/")
  .get(authorizePermissions(...OFFER_MANAGER_ROLES), listOffersHandler)
  .post(authorizePermissions(...OFFER_MANAGER_ROLES), createOfferHandler);

// S8-05: Multiple Offers Portfolio & Comparison (must be before /:offerId)
router
  .route("/student/my")
  .get(authorizePermissions("Student"), getStudentOffersPortfolioHandler);
router
  .route("/student/my/compare")
  .get(authorizePermissions("Student"), compareStudentOffersHandler)
  .post(authorizePermissions("Student"), compareStudentOffersHandler);
router
  .route("/student/my/joining")
  .get(authorizePermissions("Student"), getStudentJoiningOverviewHandler);
router
  .route("/student/my/:offerId")
  .get(authorizePermissions("Student"), getStudentOfferDetailHandler);

router
  .route("/tpo/multiple")
  .get(authorizePermissions(...OFFER_MANAGER_ROLES), getTpoMultipleOffersHandler);
router
  .route("/tpo/students/:studentId/offers")
  .get(authorizePermissions(...OFFER_MANAGER_ROLES), getManagerStudentOffersHandler);
router
  .route("/tpo/students/:studentId/resolve-conflict")
  .post(authorizePermissions("Admin", "TPO"), resolveOfferConflictHandler);

// S8-06: Joining Status static routes (must be before /:offerId)
router
  .route("/joining-status/dashboard")
  .get(authorizePermissions(...OFFER_MANAGER_ROLES), listJoiningDashboardHandler);

// S8-03: Offer Letter static routes (must be before /:offerId)
router
  .route("/letter-templates")
  .get(authorizePermissions(...OFFER_MANAGER_ROLES), listOfferLetterTemplatesHandler)
  .post(authorizePermissions(...OFFER_MANAGER_ROLES), createOfferLetterTemplateHandler);
router
  .route("/letters/:letterId/download")
  .get(authorizePermissions(...OFFER_MANAGER_ROLES, "Student"), downloadOfferLetterHandler);

router
  .route("/:offerId")
  .get(authorizePermissions(...OFFER_MANAGER_ROLES), getOfferByIdHandler)
  .patch(authorizePermissions(...OFFER_MANAGER_ROLES), updateOfferDraftHandler);

router
  .route("/:offerId/package")
  .get(authorizePermissions(...OFFER_MANAGER_ROLES, "Student"), getOfferPackageHandler)
  .post(authorizePermissions(...OFFER_MANAGER_ROLES), upsertOfferPackageHandler)
  .put(authorizePermissions(...OFFER_MANAGER_ROLES), upsertOfferPackageHandler)
  .patch(authorizePermissions(...OFFER_MANAGER_ROLES), upsertOfferPackageHandler);

router
  .route("/:offerId/package/reorder")
  .patch(authorizePermissions(...OFFER_MANAGER_ROLES), reorderOfferPackageHandler);

// S8-03: Offer Letter routes
router
  .route("/:offerId/letter")
  .get(authorizePermissions(...OFFER_MANAGER_ROLES, "Student"), getOfferLetterHandler);
router
  .route("/:offerId/letter/preview")
  .get(authorizePermissions(...OFFER_MANAGER_ROLES), previewOfferLetterHandler);
router
  .route("/:offerId/letter/generate")
  .post(authorizePermissions(...OFFER_MANAGER_ROLES), generateOfferLetterHandler);
router
  .route("/:offerId/letter/submit")
  .post(authorizePermissions(...OFFER_MANAGER_ROLES), submitOfferLetterHandler);
router
  .route("/:offerId/letter/approve")
  .post(authorizePermissions(...OFFER_MANAGER_ROLES), approveOfferLetterHandler);
router
  .route("/:offerId/letter/issue")
  .post(authorizePermissions(...OFFER_MANAGER_ROLES), issueOfferLetterHandler);
router
  .route("/:offerId/letter/versions")
  .get(authorizePermissions(...OFFER_MANAGER_ROLES), getOfferLetterVersionsHandler);
router
  .route("/:offerId/letter/respond")
  .post(authorizePermissions("Student"), respondToOfferLetterHandler);
router
  .route("/:offerId/letter/withdraw")
  .post(authorizePermissions(...OFFER_MANAGER_ROLES), withdrawOfferLetterHandler);

// S8-04: Authoritative Offer Accept / Decline / Response routes
router
  .route("/:offerId/accept")
  .post(authorizePermissions("Student"), acceptOfferHandler);
router
  .route("/:offerId/decline")
  .post(authorizePermissions("Student"), declineOfferHandler);
router
  .route("/:offerId/response")
  .get(authorizePermissions(...OFFER_MANAGER_ROLES, "Student"), getOfferResponseHandler);
router
  .route("/:offerId/response/reopen")
  .post(authorizePermissions("Admin", "TPO", "College"), reopenOfferResponseHandler);

// S8-06: Offer Joining Status routes
router
  .route("/:offerId/joining-status")
  .get(authorizePermissions(...OFFER_MANAGER_ROLES, "Student"), getJoiningStatusHandler)
  .post(authorizePermissions(...OFFER_MANAGER_ROLES), createJoiningStatusHandler)
  .put(authorizePermissions(...OFFER_MANAGER_ROLES), updateJoiningStatusHandler)
  .patch(authorizePermissions(...OFFER_MANAGER_ROLES), updateJoiningStatusHandler);
router
  .route("/:offerId/joining-status/verify")
  .post(authorizePermissions("Admin", "TPO"), verifyJoiningStatusHandler);
router
  .route("/:offerId/joining-status/student-report")
  .post(authorizePermissions("Student"), reportStudentJoiningHandler);
router
  .route("/:offerId/joining-status/history")
  .get(authorizePermissions(...OFFER_MANAGER_ROLES, "Student"), getJoiningStatusHistoryHandler);

// S8-09: Placement Record Creation from Offer
router
  .route("/:offerId/placement")
  .post(authorizePermissions(...OFFER_MANAGER_ROLES), createPlacementRecordHandler);

// S8-11: Offer Business History Timeline
router
  .route("/:offerId/history")
  .get(authorizePermissions(...OFFER_MANAGER_ROLES, "Student"), getOfferHistoryHandler);

export default router;
