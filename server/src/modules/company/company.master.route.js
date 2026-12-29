import { Router } from "express";
import { authorizePermissions } from "../../middleware/authMiddleware.js";
import upload from "../../middleware/multerMiddleware.js";
import {
  validateCompanyIdParam,
  validateCompanyListQuery,
  validateCompanyMasterUpsert,
  validateCompanyStatusUpdate,
  validateLifecycleHistoryQuery,
  validateLifecycleTransitionBody,
} from "./company.master.validator.js";
import {
  activateCompanyLifecycle,
  archiveCompany,
  archiveCompanyLifecycle,
  changeCompanyLifecycleStatus,
  createCompanyMaster,
  deactivateCompanyLifecycle,
  getCompanyById,
  getCompanyLifecycle,
  getCompanyLifecycleHistory,
  getCompanyMasterMeta,
  listCompanies,
  removeCompanyLogo,
  restoreCompanyLifecycle,
  suspendCompanyLifecycle,
  updateCompanyMaster,
} from "./company.master.controller.js";
import {
  validateCompanyIdParam as validateContactCompanyIdParam,
  validateContactListQuery,
  validateContactUpsertBody,
} from "../companyContacts/companyContact.validator.js";
import {
  createCompanyContact,
  listCompanyContacts,
} from "../companyContacts/companyContact.controller.js";
import {
  validateAddRecruiterBody,
  validateAssignPrimaryBody,
  validateInvitationListQuery,
  validateInviteRecruiterBody,
  validatePrimaryReasonBody,
  validateRecruiterCompanyIdParam,
  validateRecruiterIdParam,
  validateRecruiterListQuery,
} from "../companyRecruiters/companyRecruiter.validator.js";
import {
  addCompanyRecruiter,
  getPrimaryCompanyRecruiter,
  inviteCompanyRecruiter,
  listCompanyRecruiterInvitations,
  listCompanyRecruiters,
  setPrimaryCompanyRecruiter,
  unassignPrimaryCompanyRecruiter,
} from "../companyRecruiters/companyRecruiter.controller.js";
import {
  validateActivityCompanyIdParam,
  validateActivityListQuery,
  validateCreateActivityBody,
} from "../companyActivities/companyActivity.validator.js";
import { createCompanyActivity, listCompanyActivities } from "../companyActivities/companyActivity.controller.js";
import {
  validateCreateReminderBody,
  validateReminderCompanyIdParam,
  validateReminderListQuery,
} from "../companyReminders/companyReminder.validator.js";
import {
  createCompanyReminder,
  listCompanyReminders,
} from "../companyReminders/companyReminder.controller.js";
import {
  validateFinalizeJobHiringBody,
  validateHiringHistoryCompanyIdParam,
  validateHiringHistoryIdParam,
  validateHiringHistoryListQuery,
  validateHiringJobIdParam,
  validateRecordHiringHistoryBody,
} from "../companyHiringHistory/companyHiringHistory.validator.js";
import {
  finalizeFromJob,
  getCompanyHiringSummary,
  getHiringHistoryDetail,
  listCompanyHiringHistory,
  recordHiringHistory,
} from "../companyHiringHistory/companyHiringHistory.controller.js";

const router = Router();

router.get(
  "/meta",
  authorizePermissions("Admin", "Company", "College", "TPO", "University", "Student"),
  getCompanyMasterMeta,
);

router
  .route("/:companyId/contacts")
  .get(
    authorizePermissions("Admin", "Company", "Recruiter", "College", "TPO", "University"),
    validateContactCompanyIdParam,
    validateContactListQuery,
    listCompanyContacts,
  )
  .post(
    authorizePermissions("Admin", "Company", "Recruiter", "College", "TPO"),
    validateContactCompanyIdParam,
    validateContactUpsertBody,
    createCompanyContact,
  );

router
  .route("/:companyId/activities")
  .get(
    authorizePermissions("Admin", "Company", "Recruiter", "College", "TPO", "University"),
    validateActivityCompanyIdParam,
    validateActivityListQuery,
    listCompanyActivities,
  )
  .post(
    authorizePermissions("Admin", "Company", "Recruiter", "College", "TPO"),
    validateActivityCompanyIdParam,
    validateCreateActivityBody,
    createCompanyActivity,
  );

router
  .route("/:companyId/reminders")
  .get(
    authorizePermissions("Admin", "Company", "Recruiter", "College", "TPO", "University"),
    validateReminderCompanyIdParam,
    validateReminderListQuery,
    listCompanyReminders,
  )
  .post(
    authorizePermissions("Admin", "Company", "Recruiter", "College", "TPO", "University"),
    validateReminderCompanyIdParam,
    validateCreateReminderBody,
    createCompanyReminder,
  );

router.get(
  "/:companyId/hiring-history/summary",
  authorizePermissions("Admin", "Company", "Recruiter", "College", "TPO", "University"),
  validateHiringHistoryCompanyIdParam,
  getCompanyHiringSummary,
);

router.post(
  "/:companyId/hiring-history/finalize-job/:jobId",
  authorizePermissions("Admin", "Company", "Recruiter", "College", "TPO", "University"),
  validateHiringHistoryCompanyIdParam,
  validateHiringJobIdParam,
  validateFinalizeJobHiringBody,
  finalizeFromJob,
);

router
  .route("/:companyId/hiring-history")
  .get(
    authorizePermissions("Admin", "Company", "Recruiter", "College", "TPO", "University"),
    validateHiringHistoryCompanyIdParam,
    validateHiringHistoryListQuery,
    listCompanyHiringHistory,
  )
  .post(
    authorizePermissions("Admin", "Company", "Recruiter", "College", "TPO", "University"),
    validateHiringHistoryCompanyIdParam,
    validateRecordHiringHistoryBody,
    recordHiringHistory,
  );

router.get(
  "/:companyId/hiring-history/:historyId",
  authorizePermissions("Admin", "Company", "Recruiter", "College", "TPO", "University"),
  validateHiringHistoryCompanyIdParam,
  validateHiringHistoryIdParam,
  getHiringHistoryDetail,
);

router
  .route("/:companyId/recruiters/primary")
  .get(
    authorizePermissions("Admin", "Company", "Recruiter", "College", "TPO", "University"),
    validateRecruiterCompanyIdParam,
    getPrimaryCompanyRecruiter,
  )
  .patch(
    authorizePermissions("Admin", "Company", "Recruiter"),
    validateRecruiterCompanyIdParam,
    validateAssignPrimaryBody,
    setPrimaryCompanyRecruiter,
  )
  .delete(
    authorizePermissions("Admin", "Company", "Recruiter"),
    validateRecruiterCompanyIdParam,
    validatePrimaryReasonBody,
    unassignPrimaryCompanyRecruiter,
  );

router.patch(
  "/:companyId/recruiters/:recruiterId/primary",
  authorizePermissions("Admin", "Company", "Recruiter"),
  validateRecruiterCompanyIdParam,
  validateRecruiterIdParam,
  validatePrimaryReasonBody,
  setPrimaryCompanyRecruiter,
);

router
  .route("/:companyId/recruiters")
  .get(
    authorizePermissions("Admin", "Company", "Recruiter", "College", "TPO", "University"),
    validateRecruiterCompanyIdParam,
    validateRecruiterListQuery,
    listCompanyRecruiters,
  )
  .post(
    authorizePermissions("Admin", "Company", "Recruiter"),
    validateRecruiterCompanyIdParam,
    validateAddRecruiterBody,
    addCompanyRecruiter,
  );

router
  .route("/:companyId/recruiter-invitations")
  .get(
    authorizePermissions("Admin", "Company", "Recruiter"),
    validateRecruiterCompanyIdParam,
    validateInvitationListQuery,
    listCompanyRecruiterInvitations,
  )
  .post(
    authorizePermissions("Admin", "Company", "Recruiter"),
    validateRecruiterCompanyIdParam,
    validateInviteRecruiterBody,
    inviteCompanyRecruiter,
  );

router
  .route("/")
  .get(
    authorizePermissions("Admin", "College", "TPO", "University", "Student"),
    validateCompanyListQuery,
    listCompanies,
  )
  .post(
    authorizePermissions("Admin", "TPO", "College"),
    upload.single("company_logo"),
    validateCompanyMasterUpsert,
    createCompanyMaster,
  );

router
  .route("/:id")
  .get(
    authorizePermissions("Admin", "Company", "Recruiter", "College", "TPO", "University", "Student"),
    validateCompanyIdParam,
    getCompanyById,
  )
  .patch(
    authorizePermissions("Admin", "Company", "TPO", "College"),
    validateCompanyIdParam,
    upload.single("company_logo"),
    validateCompanyMasterUpsert,
    updateCompanyMaster,
  )
  .delete(authorizePermissions("Admin", "TPO", "College"), validateCompanyIdParam, archiveCompany);

router.patch(
  "/:id/status",
  authorizePermissions("Admin"),
  validateCompanyIdParam,
  validateCompanyStatusUpdate,
  changeCompanyLifecycleStatus,
);

router.get(
  "/:id/lifecycle",
  authorizePermissions("Admin", "Company", "Recruiter", "College", "TPO", "University"),
  validateCompanyIdParam,
  getCompanyLifecycle,
);

router.get(
  "/:id/lifecycle/history",
  authorizePermissions("Admin", "Company", "Recruiter", "College", "TPO", "University"),
  validateCompanyIdParam,
  validateLifecycleHistoryQuery,
  getCompanyLifecycleHistory,
);

router.post(
  "/:id/lifecycle/activate",
  authorizePermissions("Admin", "Company"),
  validateCompanyIdParam,
  validateLifecycleTransitionBody,
  activateCompanyLifecycle,
);

router.post(
  "/:id/lifecycle/deactivate",
  authorizePermissions("Admin", "Company"),
  validateCompanyIdParam,
  validateLifecycleTransitionBody,
  deactivateCompanyLifecycle,
);

router.post(
  "/:id/lifecycle/suspend",
  authorizePermissions("Admin"),
  validateCompanyIdParam,
  validateLifecycleTransitionBody,
  suspendCompanyLifecycle,
);

router.post(
  "/:id/lifecycle/archive",
  authorizePermissions("Admin"),
  validateCompanyIdParam,
  validateLifecycleTransitionBody,
  archiveCompanyLifecycle,
);

router.post(
  "/:id/lifecycle/restore",
  authorizePermissions("Admin"),
  validateCompanyIdParam,
  validateLifecycleTransitionBody,
  restoreCompanyLifecycle,
);

router.delete(
  "/:id/logo",
  authorizePermissions("Admin", "Company"),
  validateCompanyIdParam,
  removeCompanyLogo,
);

export default router;
