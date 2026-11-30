import { Router } from "express";
import { authorizePermissions } from "../../middleware/authMiddleware.js";
import {
  validateRecruiterIdParam,
  validateRecruiterRoleBody,
  validateRecruiterStatusBody,
  validateUpdateRecruiterBody,
} from "./companyRecruiter.validator.js";
import {
  getCompanyRecruiterById,
  getMyRecruiterMemberships,
  getRecruiterMeta,
  removeCompanyRecruiter,
  setPrimaryCompanyRecruiter,
  updateCompanyRecruiter,
  updateCompanyRecruiterRole,
  updateCompanyRecruiterStatus,
} from "./companyRecruiter.controller.js";

const router = Router();

router.get(
  "/meta",
  authorizePermissions("Admin", "Company", "Recruiter", "College", "TPO", "University"),
  getRecruiterMeta,
);

router.get(
  "/my-companies",
  authorizePermissions("Company", "Recruiter"),
  getMyRecruiterMemberships,
);

router
  .route("/:recruiterId")
  .get(
    authorizePermissions("Admin", "Company", "Recruiter", "College", "TPO", "University"),
    validateRecruiterIdParam,
    getCompanyRecruiterById,
  )
  .patch(
    authorizePermissions("Admin", "Company", "Recruiter"),
    validateRecruiterIdParam,
    validateUpdateRecruiterBody,
    updateCompanyRecruiter,
  )
  .delete(
    authorizePermissions("Admin", "Company", "Recruiter"),
    validateRecruiterIdParam,
    removeCompanyRecruiter,
  );

router.patch(
  "/:recruiterId/role",
  authorizePermissions("Admin", "Company", "Recruiter"),
  validateRecruiterIdParam,
  validateRecruiterRoleBody,
  updateCompanyRecruiterRole,
);

router.patch(
  "/:recruiterId/status",
  authorizePermissions("Admin", "Company", "Recruiter"),
  validateRecruiterIdParam,
  validateRecruiterStatusBody,
  updateCompanyRecruiterStatus,
);

router.patch(
  "/:recruiterId/primary",
  authorizePermissions("Admin", "Company", "Recruiter"),
  validateRecruiterIdParam,
  setPrimaryCompanyRecruiter,
);

export default router;
