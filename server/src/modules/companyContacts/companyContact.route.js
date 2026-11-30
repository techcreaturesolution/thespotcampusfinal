import { Router } from "express";
import { authorizePermissions } from "../../middleware/authMiddleware.js";
import {
  validateContactIdParam,
  validateContactStatusBody,
  validateContactUpsertBody,
} from "./companyContact.validator.js";
import {
  archiveCompanyContact,
  getCompanyContactById,
  getCompanyContactMeta,
  setPrimaryCompanyContact,
  updateCompanyContact,
  updateCompanyContactStatus,
} from "./companyContact.controller.js";

const router = Router();

router.get(
  "/meta",
  authorizePermissions("Admin", "Company", "Recruiter", "College", "TPO", "University"),
  getCompanyContactMeta,
);

router
  .route("/:contactId")
  .get(
    authorizePermissions("Admin", "Company", "Recruiter", "College", "TPO", "University"),
    validateContactIdParam,
    getCompanyContactById,
  )
  .patch(
    authorizePermissions("Admin", "Company", "Recruiter"),
    validateContactIdParam,
    validateContactUpsertBody,
    updateCompanyContact,
  )
  .delete(
    authorizePermissions("Admin", "Company", "Recruiter"),
    validateContactIdParam,
    archiveCompanyContact,
  );

router.patch(
  "/:contactId/status",
  authorizePermissions("Admin", "Company", "Recruiter"),
  validateContactIdParam,
  validateContactStatusBody,
  updateCompanyContactStatus,
);

router.patch(
  "/:contactId/primary",
  authorizePermissions("Admin", "Company", "Recruiter"),
  validateContactIdParam,
  setPrimaryCompanyContact,
);

export default router;
