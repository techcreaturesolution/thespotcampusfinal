import express from "express";
import { authorizePermissions } from "../../middleware/authMiddleware.js";
import {
  getAlumniAnalyticsHandler,
  registerAlumniHandler,
  requestMentorshipHandler,
  reviewReferralHandler,
  searchDirectoryHandler,
  submitReferralHandler,
  verifyAlumniHandler,
} from "./alumni.controller.js";

const router = express.Router();
const VERIFIER_ROLES = ["Admin", "TPO", "College", "Faculty"];

router.route("/register").post(registerAlumniHandler);
router.route("/directory").get(searchDirectoryHandler);
router.route("/:id/verification").patch(authorizePermissions(...VERIFIER_ROLES), verifyAlumniHandler);
router.route("/mentorship/requests").post(authorizePermissions("Student"), requestMentorshipHandler);
router.route("/referrals").post(submitReferralHandler);
router.route("/referrals/:id/status").patch(authorizePermissions(...VERIFIER_ROLES), reviewReferralHandler);
router.route("/analytics").get(authorizePermissions(...VERIFIER_ROLES), getAlumniAnalyticsHandler);

export default router;
