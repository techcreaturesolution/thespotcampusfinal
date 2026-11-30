import { Router } from "express";
import { authenticateUser, authorizePermissions } from "../../middleware/authMiddleware.js";
import {
  validateAcceptInvitationBody,
  validateInvitationIdParam,
} from "./companyRecruiter.validator.js";
import {
  acceptCompanyRecruiterInvitation,
  resendCompanyRecruiterInvitation,
  revokeCompanyRecruiterInvitation,
} from "./companyRecruiter.controller.js";

const router = Router();

// Single-use token acceptance (supports unauthenticated activation or authenticated user verification)
router.post("/:token/accept", validateAcceptInvitationBody, acceptCompanyRecruiterInvitation);

router.post(
  "/:id/resend",
  authenticateUser,
  authorizePermissions("Admin", "Company", "Recruiter"),
  validateInvitationIdParam,
  resendCompanyRecruiterInvitation,
);

router.post(
  "/:id/revoke",
  authenticateUser,
  authorizePermissions("Admin", "Company", "Recruiter"),
  validateInvitationIdParam,
  revokeCompanyRecruiterInvitation,
);

export default router;
