/**
 * S2-10 — Company Access and Permissions
 * Pure permission computation utility for Company UI guards.
 *
 * IMPORTANT: UX-only guards. ALL security is enforced by the backend.
 */

export const CLIENT_RECRUITER_PERMISSIONS = Object.freeze({
  VIEW_COMPANY_RECRUITMENT: "VIEW_COMPANY_RECRUITMENT",
  MANAGE_RECRUITERS: "MANAGE_RECRUITERS",
  MANAGE_PRIMARY_RECRUITER: "MANAGE_PRIMARY_RECRUITER",
  MANAGE_COMPANY_CONTACTS: "MANAGE_COMPANY_CONTACTS",
  VIEW_COMPANY_CONTACTS: "VIEW_COMPANY_CONTACTS",
  CREATE_JOBS: "CREATE_JOBS",
  EDIT_JOBS: "EDIT_JOBS",
  PUBLISH_JOBS: "PUBLISH_JOBS",
  MANAGE_APPLICATIONS: "MANAGE_APPLICATIONS",
  VIEW_CANDIDATES: "VIEW_CANDIDATES",
  SCHEDULE_INTERVIEWS: "SCHEDULE_INTERVIEWS",
  MANAGE_OFFERS: "MANAGE_OFFERS",
  VIEW_RECRUITMENT_ANALYTICS: "VIEW_RECRUITMENT_ANALYTICS",
  VIEW_ACTIVITY_TIMELINE: "VIEW_ACTIVITY_TIMELINE",
  MANAGE_FOLLOW_UPS: "MANAGE_FOLLOW_UPS",
  VIEW_HIRING_HISTORY: "VIEW_HIRING_HISTORY",
  MANAGE_HIRING_HISTORY: "MANAGE_HIRING_HISTORY",
  MANAGE_COMPANY_LIFECYCLE: "MANAGE_COMPANY_LIFECYCLE",
  VIEW_LIFECYCLE_HISTORY: "VIEW_LIFECYCLE_HISTORY",
});

const COMPANY_MASTER_STATUS = Object.freeze({
  ACTIVE: "Active",
  INACTIVE: "Inactive",
  SUSPENDED: "Suspended",
  ARCHIVED: "Archived",
});

function recruiterHas(recruiterPermissions, permission) {
  return Array.isArray(recruiterPermissions) && recruiterPermissions.includes(permission);
}

/**
 * Computes UX permission flags for a company record and user context.
 *
 * @param {object|null} company
 * @param {string} [role]
 * @param {string[]} [recruiterPermissions]
 */
export function computeCompanyPermissions(company, role, recruiterPermissions = []) {
  const admin = role === "Admin";
  const archived = company?.lifecycle_status === COMPANY_MASTER_STATUS.ARCHIVED;
  const suspended = company?.lifecycle_status === COMPANY_MASTER_STATUS.SUSPENDED;
  const active = company?.lifecycle_status === COMPANY_MASTER_STATUS.ACTIVE;

  const canView =
    admin ||
    (["Company", "TPO", "College", "University", "Student"].includes(role) && !archived) ||
    (role === "Recruiter" && !archived);

  const canEdit =
    admin ||
    role === "Company" ||
    (role === "Recruiter" &&
      recruiterHas(recruiterPermissions, CLIENT_RECRUITER_PERMISSIONS.MANAGE_COMPANY_CONTACTS));

  const canManageLifecycle = admin || role === "TPO";
  const canSuspend = admin;
  const canArchive = admin;
  const canRestore = admin || role === "TPO";

  const canViewContacts =
    admin ||
    role === "Company" ||
    role === "TPO" ||
    role === "College" ||
    role === "University" ||
    (role === "Recruiter" &&
      recruiterHas(recruiterPermissions, CLIENT_RECRUITER_PERMISSIONS.VIEW_COMPANY_CONTACTS));

  const canManageContacts =
    !archived &&
    !suspended &&
    (admin ||
      role === "Company" ||
      role === "TPO" ||
      (role === "Recruiter" &&
        recruiterHas(recruiterPermissions, CLIENT_RECRUITER_PERMISSIONS.MANAGE_COMPANY_CONTACTS)));

  const canManageRecruiters =
    !archived &&
    (admin ||
      role === "Company" ||
      (role === "Recruiter" &&
        recruiterHas(recruiterPermissions, CLIENT_RECRUITER_PERMISSIONS.MANAGE_RECRUITERS)));

  const canSetPrimaryRecruiter =
    !archived &&
    (admin ||
      role === "Company" ||
      (role === "Recruiter" &&
        recruiterHas(recruiterPermissions, CLIENT_RECRUITER_PERMISSIONS.MANAGE_PRIMARY_RECRUITER)));

  const canViewTimeline =
    admin ||
    role === "Company" ||
    role === "TPO" ||
    role === "College" ||
    role === "University" ||
    (role === "Recruiter" &&
      recruiterHas(recruiterPermissions, CLIENT_RECRUITER_PERMISSIONS.VIEW_ACTIVITY_TIMELINE));

  const canManageFollowUps =
    !archived &&
    (admin ||
      role === "TPO" ||
      role === "Company" ||
      (role === "Recruiter" &&
        recruiterHas(recruiterPermissions, CLIENT_RECRUITER_PERMISSIONS.MANAGE_FOLLOW_UPS)));

  const canViewHiringHistory =
    admin ||
    role === "Company" ||
    role === "TPO" ||
    role === "College" ||
    role === "University" ||
    (role === "Recruiter" &&
      recruiterHas(recruiterPermissions, CLIENT_RECRUITER_PERMISSIONS.VIEW_HIRING_HISTORY));

  const canManageHiringHistory =
    admin ||
    role === "TPO" ||
    (role === "Recruiter" &&
      recruiterHas(recruiterPermissions, CLIENT_RECRUITER_PERMISSIONS.MANAGE_HIRING_HISTORY));

  return {
    canView,
    canEdit,
    canManageLifecycle,
    canSuspend,
    canArchive,
    canRestore,
    canManageContacts,
    canViewContacts,
    canManageRecruiters,
    canSetPrimaryRecruiter,
    canViewTimeline,
    canManageFollowUps,
    canViewHiringHistory,
    canManageHiringHistory,
    isArchived: archived,
    isSuspended: suspended,
    isActive: active,
  };
}
