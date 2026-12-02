export const JOB_TYPE = {
  FULL_TIME: "Full-Time",
  PART_TIME: "Part-Time",
  INTERNSHIP: "Internship",
  CONTRACT: "Contract",
};

export const WORK_MODE = {
  REMOTE: "Remote",
  HYBRID: "Hybrid",
  PHYSICAL: "Physical",
};

export const STATUS = {
  ACTIVE: "1",
  DEACTIVE: "0",
};

export const COMPANY_VERIFICATION_STATUS = {
  PENDING: "Pending",
  APPROVED: "Approved",
  REJECTED: "Rejected",
};

export const normalizeCompanyVerificationStatus = (value) => {
  if (value === "0" || value === "Pending") return COMPANY_VERIFICATION_STATUS.PENDING;
  if (value === "1" || value === "Approved") return COMPANY_VERIFICATION_STATUS.APPROVED;
  if (value === "Rejected") return COMPANY_VERIFICATION_STATUS.REJECTED;
  return value;
};

export const COMPANY_TYPES = [
  "Private",
  "Public",
  "Government",
  "Startup",
  "Non-profit",
  "Partnership",
  "LLP",
  "Other",
];

export const COMPANY_MASTER_STATUS = {
  ACTIVE: "Active",
  INACTIVE: "Inactive",
  SUSPENDED: "Suspended",
  ARCHIVED: "Archived",
};

export const COMPANY_SIZES = [
  "1-10",
  "11-50",
  "51-200",
  "201-500",
  "501-1000",
  "1000+",
];

export const COMPANY_ERROR_CODES = {
  COMPANY_NOT_FOUND: "COMPANY_NOT_FOUND",
  COMPANY_ALREADY_EXISTS: "COMPANY_ALREADY_EXISTS",
  INVALID_COMPANY_DATA: "INVALID_COMPANY_DATA",
  COMPANY_ACCESS_DENIED: "COMPANY_ACCESS_DENIED",
  INVALID_STATUS_TRANSITION: "INVALID_STATUS_TRANSITION",
  CONCURRENT_LIFECYCLE_MODIFICATION: "CONCURRENT_LIFECYCLE_MODIFICATION",
  LIFECYCLE_REASON_REQUIRED: "LIFECYCLE_REASON_REQUIRED",
  COMPANY_REJECTED_CANNOT_ACTIVATE: "COMPANY_REJECTED_CANNOT_ACTIVATE",
};

export const COMPANY_CONTACT_TYPES = [
  "Recruiter",
  "HR",
  "Hiring Manager",
  "Talent Acquisition",
  "Company Admin",
  "Placement Coordinator",
  "Technical Contact",
  "Business Contact",
  "Other",
];

export const COMPANY_CONTACT_STATUS = {
  ACTIVE: "Active",
  INACTIVE: "Inactive",
  ARCHIVED: "Archived",
};

export const COMPANY_CONTACT_COMMUNICATION_METHODS = [
  "Email",
  "Phone",
  "Both",
];

export const COMPANY_CONTACT_ERROR_CODES = {
  COMPANY_NOT_FOUND: "COMPANY_NOT_FOUND",
  CONTACT_NOT_FOUND: "CONTACT_NOT_FOUND",
  CONTACT_ALREADY_EXISTS: "CONTACT_ALREADY_EXISTS",
  INVALID_CONTACT_DATA: "INVALID_CONTACT_DATA",
  CONTACT_ACCESS_DENIED: "CONTACT_ACCESS_DENIED",
  COMPANY_ACCESS_DENIED: "COMPANY_ACCESS_DENIED",
  PRIMARY_CONTACT_CONFLICT: "PRIMARY_CONTACT_CONFLICT",
  INVALID_CONTACT_STATUS: "INVALID_CONTACT_STATUS",
  INVALID_STATUS_TRANSITION: "INVALID_STATUS_TRANSITION",
};

export const RECRUITER_ROLES = [
  "COMPANY_ADMIN",
  "SENIOR_RECRUITER",
  "RECRUITER",
  "HIRING_MANAGER",
  "RECRUITMENT_COORDINATOR",
  "INTERVIEWER",
  "VIEWER",
];

export const RECRUITER_ROLE_RANK = Object.freeze({
  COMPANY_ADMIN: 100,
  SENIOR_RECRUITER: 70,
  HIRING_MANAGER: 65,
  RECRUITMENT_COORDINATOR: 55,
  RECRUITER: 50,
  INTERVIEWER: 30,
  VIEWER: 10,
});

export const RECRUITER_PERMISSIONS = Object.freeze({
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
  // S2-05: Activity Timeline
  VIEW_ACTIVITY_TIMELINE: "VIEW_ACTIVITY_TIMELINE",
  // S2-06: Follow-up Reminders
  MANAGE_FOLLOW_UPS: "MANAGE_FOLLOW_UPS",
  // S2-07: Hiring History
  VIEW_HIRING_HISTORY: "VIEW_HIRING_HISTORY",
  MANAGE_HIRING_HISTORY: "MANAGE_HIRING_HISTORY",
  // S2-08: Company Lifecycle
  MANAGE_COMPANY_LIFECYCLE: "MANAGE_COMPANY_LIFECYCLE",
  VIEW_LIFECYCLE_HISTORY: "VIEW_LIFECYCLE_HISTORY",
  // S4-15: Eligibility Manual Override
  ELIGIBILITY_OVERRIDE: "ELIGIBILITY_OVERRIDE",
});

export const ELIGIBILITY_PERMISSIONS = Object.freeze({
  OVERRIDE: "ELIGIBILITY_OVERRIDE",
});

// S5-01: Placement Drive Management
export const PLACEMENT_DRIVE_TYPES = Object.freeze({
  ON_CAMPUS: "ON_CAMPUS",
  OFF_CAMPUS: "OFF_CAMPUS",
  VIRTUAL: "VIRTUAL",
  POOL: "POOL",
});

export const PLACEMENT_DRIVE_STATUS = Object.freeze({
  DRAFT: "DRAFT",
  SCHEDULED: "SCHEDULED",
  PUBLISHED: "PUBLISHED",
  IN_PROGRESS: "IN_PROGRESS",
  COMPLETED: "COMPLETED",
  CANCELLED: "CANCELLED",
  ARCHIVED: "ARCHIVED",
});

export const PLACEMENT_DRIVE_MODES = Object.freeze({
  PHYSICAL: "PHYSICAL",
  VIRTUAL: "VIRTUAL",
  HYBRID: "HYBRID",
});

// S2-10: Platform-level Company Master permissions (non-Recruiter roles)
export const COMPANY_MASTER_PERMISSIONS = Object.freeze({
  VIEW_COMPANY: "VIEW_COMPANY",
  CREATE_COMPANY: "CREATE_COMPANY",
  UPDATE_COMPANY: "UPDATE_COMPANY",
  MANAGE_COMPANY_LIFECYCLE: "MANAGE_COMPANY_LIFECYCLE",
  VIEW_COMPANY_SENSITIVE: "VIEW_COMPANY_SENSITIVE",
  DELETE_COMPANY: "DELETE_COMPANY",
  MANAGE_COMPANY_SEARCH: "MANAGE_COMPANY_SEARCH",
});

// S2-10: Role → platform-level Company permissions matrix
export const COMPANY_MASTER_ROLE_PERMISSIONS = Object.freeze({
  Admin: Object.values(COMPANY_MASTER_PERMISSIONS),
  Company: [
    COMPANY_MASTER_PERMISSIONS.VIEW_COMPANY,
    COMPANY_MASTER_PERMISSIONS.UPDATE_COMPANY,
  ],
  TPO: [
    COMPANY_MASTER_PERMISSIONS.VIEW_COMPANY,
    COMPANY_MASTER_PERMISSIONS.MANAGE_COMPANY_SEARCH,
  ],
  College: [COMPANY_MASTER_PERMISSIONS.VIEW_COMPANY],
  University: [COMPANY_MASTER_PERMISSIONS.VIEW_COMPANY],
  Student: [COMPANY_MASTER_PERMISSIONS.VIEW_COMPANY],
  Recruiter: [
    COMPANY_MASTER_PERMISSIONS.VIEW_COMPANY,
    COMPANY_MASTER_PERMISSIONS.UPDATE_COMPANY,
  ],
});

export const PRIMARY_ELIGIBLE_RECRUITER_ROLES = Object.freeze([
  "COMPANY_ADMIN",
  "SENIOR_RECRUITER",
  "HIRING_MANAGER",
  "RECRUITMENT_COORDINATOR",
  "RECRUITER",
]);

export const RECRUITER_ROLE_DEFAULT_PERMISSIONS = Object.freeze({
  COMPANY_ADMIN: Object.values(RECRUITER_PERMISSIONS),
  SENIOR_RECRUITER: [
    RECRUITER_PERMISSIONS.VIEW_COMPANY_RECRUITMENT,
    RECRUITER_PERMISSIONS.MANAGE_COMPANY_CONTACTS,
    RECRUITER_PERMISSIONS.VIEW_COMPANY_CONTACTS,
    RECRUITER_PERMISSIONS.CREATE_JOBS,
    RECRUITER_PERMISSIONS.EDIT_JOBS,
    RECRUITER_PERMISSIONS.PUBLISH_JOBS,
    RECRUITER_PERMISSIONS.MANAGE_APPLICATIONS,
    RECRUITER_PERMISSIONS.VIEW_CANDIDATES,
    RECRUITER_PERMISSIONS.SCHEDULE_INTERVIEWS,
    RECRUITER_PERMISSIONS.MANAGE_OFFERS,
    RECRUITER_PERMISSIONS.VIEW_RECRUITMENT_ANALYTICS,
    RECRUITER_PERMISSIONS.VIEW_ACTIVITY_TIMELINE,
    RECRUITER_PERMISSIONS.MANAGE_FOLLOW_UPS,
    RECRUITER_PERMISSIONS.VIEW_HIRING_HISTORY,
  ],
  HIRING_MANAGER: [
    RECRUITER_PERMISSIONS.VIEW_COMPANY_RECRUITMENT,
    RECRUITER_PERMISSIONS.VIEW_COMPANY_CONTACTS,
    RECRUITER_PERMISSIONS.CREATE_JOBS,
    RECRUITER_PERMISSIONS.EDIT_JOBS,
    RECRUITER_PERMISSIONS.VIEW_CANDIDATES,
    RECRUITER_PERMISSIONS.MANAGE_APPLICATIONS,
    RECRUITER_PERMISSIONS.SCHEDULE_INTERVIEWS,
    RECRUITER_PERMISSIONS.MANAGE_OFFERS,
    RECRUITER_PERMISSIONS.VIEW_RECRUITMENT_ANALYTICS,
    RECRUITER_PERMISSIONS.VIEW_ACTIVITY_TIMELINE,
    RECRUITER_PERMISSIONS.VIEW_HIRING_HISTORY,
  ],
  RECRUITMENT_COORDINATOR: [
    RECRUITER_PERMISSIONS.VIEW_COMPANY_RECRUITMENT,
    RECRUITER_PERMISSIONS.MANAGE_COMPANY_CONTACTS,
    RECRUITER_PERMISSIONS.VIEW_COMPANY_CONTACTS,
    RECRUITER_PERMISSIONS.VIEW_CANDIDATES,
    RECRUITER_PERMISSIONS.SCHEDULE_INTERVIEWS,
    RECRUITER_PERMISSIONS.MANAGE_APPLICATIONS,
    RECRUITER_PERMISSIONS.VIEW_ACTIVITY_TIMELINE,
    RECRUITER_PERMISSIONS.VIEW_HIRING_HISTORY,
  ],
  RECRUITER: [
    RECRUITER_PERMISSIONS.VIEW_COMPANY_RECRUITMENT,
    RECRUITER_PERMISSIONS.VIEW_COMPANY_CONTACTS,
    RECRUITER_PERMISSIONS.CREATE_JOBS,
    RECRUITER_PERMISSIONS.EDIT_JOBS,
    RECRUITER_PERMISSIONS.VIEW_CANDIDATES,
    RECRUITER_PERMISSIONS.MANAGE_APPLICATIONS,
    RECRUITER_PERMISSIONS.SCHEDULE_INTERVIEWS,
    RECRUITER_PERMISSIONS.VIEW_ACTIVITY_TIMELINE,
  ],
  INTERVIEWER: [
    RECRUITER_PERMISSIONS.VIEW_COMPANY_RECRUITMENT,
    RECRUITER_PERMISSIONS.VIEW_COMPANY_CONTACTS,
    RECRUITER_PERMISSIONS.VIEW_CANDIDATES,
    RECRUITER_PERMISSIONS.SCHEDULE_INTERVIEWS,
    RECRUITER_PERMISSIONS.VIEW_ACTIVITY_TIMELINE,
  ],
  VIEWER: [
    RECRUITER_PERMISSIONS.VIEW_COMPANY_RECRUITMENT,
    RECRUITER_PERMISSIONS.VIEW_COMPANY_CONTACTS,
    RECRUITER_PERMISSIONS.VIEW_CANDIDATES,
    RECRUITER_PERMISSIONS.VIEW_RECRUITMENT_ANALYTICS,
    RECRUITER_PERMISSIONS.VIEW_ACTIVITY_TIMELINE,
    RECRUITER_PERMISSIONS.VIEW_HIRING_HISTORY,
  ],
});

export const RECRUITER_STATUS = Object.freeze({
  INVITED: "INVITED",
  ACTIVE: "ACTIVE",
  INACTIVE: "INACTIVE",
  SUSPENDED: "SUSPENDED",
  REMOVED: "REMOVED",
});

export const RECRUITER_INVITATION_STATUS = Object.freeze({
  PENDING: "PENDING",
  ACCEPTED: "ACCEPTED",
  EXPIRED: "EXPIRED",
  REVOKED: "REVOKED",
});

export const RECRUITER_ERROR_CODES = Object.freeze({
  COMPANY_NOT_FOUND: "COMPANY_NOT_FOUND",
  RECRUITER_NOT_FOUND: "RECRUITER_NOT_FOUND",
  USER_NOT_FOUND: "USER_NOT_FOUND",
  CONTACT_NOT_FOUND: "CONTACT_NOT_FOUND",
  RECRUITER_ALREADY_EXISTS: "RECRUITER_ALREADY_EXISTS",
  INVITATION_NOT_FOUND: "INVITATION_NOT_FOUND",
  INVITATION_INVALID: "INVITATION_INVALID",
  INVITATION_EXPIRED: "INVITATION_EXPIRED",
  INVITATION_REVOKED: "INVITATION_REVOKED",
  INVITATION_ALREADY_EXISTS: "INVITATION_ALREADY_EXISTS",
  INVALID_RECRUITER_DATA: "INVALID_RECRUITER_DATA",
  RECRUITER_ACCESS_DENIED: "RECRUITER_ACCESS_DENIED",
  PRIVILEGE_ESCALATION_DENIED: "PRIVILEGE_ESCALATION_DENIED",
  PRIMARY_RECRUITER_CONFLICT: "PRIMARY_RECRUITER_CONFLICT",
  PRIMARY_RECRUITER_NOT_FOUND: "PRIMARY_RECRUITER_NOT_FOUND",
  RECRUITER_NOT_ELIGIBLE: "RECRUITER_NOT_ELIGIBLE",
  RECRUITER_NOT_ACTIVE: "RECRUITER_NOT_ACTIVE",
  RECRUITER_NOT_IN_COMPANY: "RECRUITER_NOT_IN_COMPANY",
  PRIMARY_RECRUITER_ACCESS_DENIED: "PRIMARY_RECRUITER_ACCESS_DENIED",
  INVALID_PRIMARY_RECRUITER_STATE: "INVALID_PRIMARY_RECRUITER_STATE",
  INVALID_STATUS_TRANSITION: "INVALID_STATUS_TRANSITION",
});

export const COMPANY_ACTIVITY_CATEGORIES = Object.freeze({
  COMPANY: "COMPANY",
  CONTACT: "CONTACT",
  RECRUITER: "RECRUITER",
  PRIMARY_RECRUITER: "PRIMARY_RECRUITER",
  INVITATION: "INVITATION",
  REMINDER: "REMINDER",
  HIRING_HISTORY: "HIRING_HISTORY",
  JOB: "JOB",
});

export const COMPANY_ACTIVITY_VISIBILITY = Object.freeze({
  COMPANY_TIMELINE: "COMPANY_TIMELINE",
  INSTITUTE_TIMELINE: "INSTITUTE_TIMELINE",
  ADMIN_AUDIT_ONLY: "ADMIN_AUDIT_ONLY",
});

export const COMPANY_ACTIVITY_EVENTS = Object.freeze({
  CREATE_COMPANY_MASTER: {
    category: COMPANY_ACTIVITY_CATEGORIES.COMPANY,
    entityType: "Company",
    defaultVisibility: COMPANY_ACTIVITY_VISIBILITY.INSTITUTE_TIMELINE,
    title: "Company profile created",
  },
  UPDATE_COMPANY_MASTER: {
    category: COMPANY_ACTIVITY_CATEGORIES.COMPANY,
    entityType: "Company",
    defaultVisibility: COMPANY_ACTIVITY_VISIBILITY.INSTITUTE_TIMELINE,
    title: "Company profile updated",
  },
  UPDATE_COMPANY_STATUS: {
    category: COMPANY_ACTIVITY_CATEGORIES.COMPANY,
    entityType: "Company",
    defaultVisibility: COMPANY_ACTIVITY_VISIBILITY.INSTITUTE_TIMELINE,
    title: "Company status changed",
  },
  ARCHIVE_COMPANY_MASTER: {
    category: COMPANY_ACTIVITY_CATEGORIES.COMPANY,
    entityType: "Company",
    defaultVisibility: COMPANY_ACTIVITY_VISIBILITY.COMPANY_TIMELINE,
    title: "Company archived",
  },
  REMOVE_COMPANY_LOGO: {
    category: COMPANY_ACTIVITY_CATEGORIES.COMPANY,
    entityType: "Company",
    defaultVisibility: COMPANY_ACTIVITY_VISIBILITY.COMPANY_TIMELINE,
    title: "Company logo removed",
  },
  CONTACT_CREATED: {
    category: COMPANY_ACTIVITY_CATEGORIES.CONTACT,
    entityType: "CompanyContact",
    defaultVisibility: COMPANY_ACTIVITY_VISIBILITY.INSTITUTE_TIMELINE,
    title: "Company contact added",
  },
  CONTACT_UPDATED: {
    category: COMPANY_ACTIVITY_CATEGORIES.CONTACT,
    entityType: "CompanyContact",
    defaultVisibility: COMPANY_ACTIVITY_VISIBILITY.COMPANY_TIMELINE,
    title: "Company contact updated",
  },
  CONTACT_STATUS_CHANGED: {
    category: COMPANY_ACTIVITY_CATEGORIES.CONTACT,
    entityType: "CompanyContact",
    defaultVisibility: COMPANY_ACTIVITY_VISIBILITY.COMPANY_TIMELINE,
    title: "Company contact status changed",
  },
  CONTACT_ARCHIVED: {
    category: COMPANY_ACTIVITY_CATEGORIES.CONTACT,
    entityType: "CompanyContact",
    defaultVisibility: COMPANY_ACTIVITY_VISIBILITY.COMPANY_TIMELINE,
    title: "Company contact archived",
  },
  CONTACT_PRIMARY_CHANGED: {
    category: COMPANY_ACTIVITY_CATEGORIES.CONTACT,
    entityType: "CompanyContact",
    defaultVisibility: COMPANY_ACTIVITY_VISIBILITY.INSTITUTE_TIMELINE,
    title: "Primary company contact changed",
  },
  CONTACT_LINKED_TO_USER: {
    category: COMPANY_ACTIVITY_CATEGORIES.CONTACT,
    entityType: "CompanyContact",
    defaultVisibility: COMPANY_ACTIVITY_VISIBILITY.COMPANY_TIMELINE,
    title: "Contact linked to user account",
  },
  CONTACT_UNLINKED_FROM_USER: {
    category: COMPANY_ACTIVITY_CATEGORIES.CONTACT,
    entityType: "CompanyContact",
    defaultVisibility: COMPANY_ACTIVITY_VISIBILITY.COMPANY_TIMELINE,
    title: "Contact unlinked from user account",
  },
  RECRUITER_CREATED: {
    category: COMPANY_ACTIVITY_CATEGORIES.RECRUITER,
    entityType: "CompanyRecruiter",
    defaultVisibility: COMPANY_ACTIVITY_VISIBILITY.INSTITUTE_TIMELINE,
    title: "Recruiter associated with company",
  },
  RECRUITER_UPDATED: {
    category: COMPANY_ACTIVITY_CATEGORIES.RECRUITER,
    entityType: "CompanyRecruiter",
    defaultVisibility: COMPANY_ACTIVITY_VISIBILITY.COMPANY_TIMELINE,
    title: "Recruiter details updated",
  },
  RECRUITER_ROLE_CHANGED: {
    category: COMPANY_ACTIVITY_CATEGORIES.RECRUITER,
    entityType: "CompanyRecruiter",
    defaultVisibility: COMPANY_ACTIVITY_VISIBILITY.COMPANY_TIMELINE,
    title: "Recruiter role updated",
  },
  RECRUITER_STATUS_CHANGED: {
    category: COMPANY_ACTIVITY_CATEGORIES.RECRUITER,
    entityType: "CompanyRecruiter",
    defaultVisibility: COMPANY_ACTIVITY_VISIBILITY.COMPANY_TIMELINE,
    title: "Recruiter status changed",
  },
  RECRUITER_REACTIVATED: {
    category: COMPANY_ACTIVITY_CATEGORIES.RECRUITER,
    entityType: "CompanyRecruiter",
    defaultVisibility: COMPANY_ACTIVITY_VISIBILITY.INSTITUTE_TIMELINE,
    title: "Recruiter reactivated",
  },
  RECRUITER_REMOVED: {
    category: COMPANY_ACTIVITY_CATEGORIES.RECRUITER,
    entityType: "CompanyRecruiter",
    defaultVisibility: COMPANY_ACTIVITY_VISIBILITY.COMPANY_TIMELINE,
    title: "Recruiter removed from company",
  },
  RECRUITER_PRIMARY_CHANGED: {
    category: COMPANY_ACTIVITY_CATEGORIES.PRIMARY_RECRUITER,
    entityType: "CompanyRecruiter",
    defaultVisibility: COMPANY_ACTIVITY_VISIBILITY.INSTITUTE_TIMELINE,
    title: "Primary recruiter handed over",
  },
  PRIMARY_RECRUITER_ASSIGNED: {
    category: COMPANY_ACTIVITY_CATEGORIES.PRIMARY_RECRUITER,
    entityType: "CompanyRecruiter",
    defaultVisibility: COMPANY_ACTIVITY_VISIBILITY.INSTITUTE_TIMELINE,
    title: "Primary recruiter assigned",
  },
  PRIMARY_RECRUITER_CHANGED: {
    category: COMPANY_ACTIVITY_CATEGORIES.PRIMARY_RECRUITER,
    entityType: "CompanyRecruiter",
    defaultVisibility: COMPANY_ACTIVITY_VISIBILITY.INSTITUTE_TIMELINE,
    title: "Primary recruiter changed",
  },
  PRIMARY_RECRUITER_UNASSIGNED: {
    category: COMPANY_ACTIVITY_CATEGORIES.PRIMARY_RECRUITER,
    entityType: "CompanyRecruiter",
    defaultVisibility: COMPANY_ACTIVITY_VISIBILITY.COMPANY_TIMELINE,
    title: "Primary recruiter unassigned",
  },
  RECRUITER_INVITED: {
    category: COMPANY_ACTIVITY_CATEGORIES.INVITATION,
    entityType: "RecruiterInvitation",
    defaultVisibility: COMPANY_ACTIVITY_VISIBILITY.COMPANY_TIMELINE,
    title: "Recruiter invitation sent",
  },
  RECRUITER_INVITATION_ACCEPTED: {
    category: COMPANY_ACTIVITY_CATEGORIES.INVITATION,
    entityType: "RecruiterInvitation",
    defaultVisibility: COMPANY_ACTIVITY_VISIBILITY.COMPANY_TIMELINE,
    title: "Recruiter invitation accepted",
  },
  RECRUITER_INVITATION_REVOKED: {
    category: COMPANY_ACTIVITY_CATEGORIES.INVITATION,
    entityType: "RecruiterInvitation",
    defaultVisibility: COMPANY_ACTIVITY_VISIBILITY.COMPANY_TIMELINE,
    title: "Recruiter invitation revoked",
  },
  REMINDER_CREATED: {
    category: COMPANY_ACTIVITY_CATEGORIES.REMINDER,
    entityType: "CompanyReminder",
    defaultVisibility: COMPANY_ACTIVITY_VISIBILITY.COMPANY_TIMELINE,
    title: "Follow-up reminder created",
  },
  REMINDER_COMPLETED: {
    category: COMPANY_ACTIVITY_CATEGORIES.REMINDER,
    entityType: "CompanyReminder",
    defaultVisibility: COMPANY_ACTIVITY_VISIBILITY.COMPANY_TIMELINE,
    title: "Follow-up reminder completed",
  },
  REMINDER_CANCELLED: {
    category: COMPANY_ACTIVITY_CATEGORIES.REMINDER,
    entityType: "CompanyReminder",
    defaultVisibility: COMPANY_ACTIVITY_VISIBILITY.COMPANY_TIMELINE,
    title: "Follow-up reminder cancelled",
  },
  REMINDER_RESCHEDULED: {
    category: COMPANY_ACTIVITY_CATEGORIES.REMINDER,
    entityType: "CompanyReminder",
    defaultVisibility: COMPANY_ACTIVITY_VISIBILITY.COMPANY_TIMELINE,
    title: "Follow-up reminder rescheduled",
  },
  REMINDER_REASSIGNED: {
    category: COMPANY_ACTIVITY_CATEGORIES.REMINDER,
    entityType: "CompanyReminder",
    defaultVisibility: COMPANY_ACTIVITY_VISIBILITY.COMPANY_TIMELINE,
    title: "Follow-up reminder reassigned",
  },
  HIRING_HISTORY_RECORDED: {
    category: COMPANY_ACTIVITY_CATEGORIES.HIRING_HISTORY,
    entityType: "CompanyHiringHistory",
    defaultVisibility: COMPANY_ACTIVITY_VISIBILITY.INSTITUTE_TIMELINE,
    title: "Hiring history recorded",
  },
  HIRING_HISTORY_FINALIZED: {
    category: COMPANY_ACTIVITY_CATEGORIES.HIRING_HISTORY,
    entityType: "CompanyHiringHistory",
    defaultVisibility: COMPANY_ACTIVITY_VISIBILITY.INSTITUTE_TIMELINE,
    title: "Hiring cycle finalized",
  },
  HIRING_HISTORY_CORRECTED: {
    category: COMPANY_ACTIVITY_CATEGORIES.HIRING_HISTORY,
    entityType: "CompanyHiringHistory",
    defaultVisibility: COMPANY_ACTIVITY_VISIBILITY.INSTITUTE_TIMELINE,
    title: "Hiring history corrected",
  },
  HIRING_HISTORY_ARCHIVED: {
    category: COMPANY_ACTIVITY_CATEGORIES.HIRING_HISTORY,
    entityType: "CompanyHiringHistory",
    defaultVisibility: COMPANY_ACTIVITY_VISIBILITY.ADMIN_AUDIT_ONLY,
    title: "Hiring history archived",
  },
  COMPANY_ACTIVATED: {
    category: COMPANY_ACTIVITY_CATEGORIES.COMPANY,
    entityType: "Company",
    defaultVisibility: COMPANY_ACTIVITY_VISIBILITY.INSTITUTE_TIMELINE,
    title: "Company activated",
  },
  COMPANY_DEACTIVATED: {
    category: COMPANY_ACTIVITY_CATEGORIES.COMPANY,
    entityType: "Company",
    defaultVisibility: COMPANY_ACTIVITY_VISIBILITY.INSTITUTE_TIMELINE,
    title: "Company deactivated",
  },
  COMPANY_SUSPENDED: {
    category: COMPANY_ACTIVITY_CATEGORIES.COMPANY,
    entityType: "Company",
    defaultVisibility: COMPANY_ACTIVITY_VISIBILITY.INSTITUTE_TIMELINE,
    title: "Company suspended",
  },
  COMPANY_ARCHIVED: {
    category: COMPANY_ACTIVITY_CATEGORIES.COMPANY,
    entityType: "Company",
    defaultVisibility: COMPANY_ACTIVITY_VISIBILITY.INSTITUTE_TIMELINE,
    title: "Company archived",
  },
  COMPANY_RESTORED: {
    category: COMPANY_ACTIVITY_CATEGORIES.COMPANY,
    entityType: "Company",
    defaultVisibility: COMPANY_ACTIVITY_VISIBILITY.INSTITUTE_TIMELINE,
    title: "Company restored",
  },
  JOB_CREATED: {
    category: COMPANY_ACTIVITY_CATEGORIES.JOB,
    entityType: "Job",
    defaultVisibility: COMPANY_ACTIVITY_VISIBILITY.INSTITUTE_TIMELINE,
    title: "Job created",
  },
  JOB_UPDATED: {
    category: COMPANY_ACTIVITY_CATEGORIES.JOB,
    entityType: "Job",
    defaultVisibility: COMPANY_ACTIVITY_VISIBILITY.COMPANY_TIMELINE,
    title: "Job updated",
  },
  JOB_SUBMITTED: {
    category: COMPANY_ACTIVITY_CATEGORIES.JOB,
    entityType: "Job",
    defaultVisibility: COMPANY_ACTIVITY_VISIBILITY.INSTITUTE_TIMELINE,
    title: "Job submitted for approval",
  },
  JOB_APPROVED: {
    category: COMPANY_ACTIVITY_CATEGORIES.JOB,
    entityType: "Job",
    defaultVisibility: COMPANY_ACTIVITY_VISIBILITY.INSTITUTE_TIMELINE,
    title: "Job approved",
  },
  JOB_REJECTED: {
    category: COMPANY_ACTIVITY_CATEGORIES.JOB,
    entityType: "Job",
    defaultVisibility: COMPANY_ACTIVITY_VISIBILITY.COMPANY_TIMELINE,
    title: "Job returned for revision",
  },
  JOB_PUBLISHED: {
    category: COMPANY_ACTIVITY_CATEGORIES.JOB,
    entityType: "Job",
    defaultVisibility: COMPANY_ACTIVITY_VISIBILITY.INSTITUTE_TIMELINE,
    title: "Job published",
  },
  JOB_PAUSED: {
    category: COMPANY_ACTIVITY_CATEGORIES.JOB,
    entityType: "Job",
    defaultVisibility: COMPANY_ACTIVITY_VISIBILITY.INSTITUTE_TIMELINE,
    title: "Job paused",
  },
  JOB_RESUMED: {
    category: COMPANY_ACTIVITY_CATEGORIES.JOB,
    entityType: "Job",
    defaultVisibility: COMPANY_ACTIVITY_VISIBILITY.INSTITUTE_TIMELINE,
    title: "Job resumed",
  },
  JOB_CLOSED: {
    category: COMPANY_ACTIVITY_CATEGORIES.JOB,
    entityType: "Job",
    defaultVisibility: COMPANY_ACTIVITY_VISIBILITY.INSTITUTE_TIMELINE,
    title: "Job closed",
  },
  JOB_CANCELLED: {
    category: COMPANY_ACTIVITY_CATEGORIES.JOB,
    entityType: "Job",
    defaultVisibility: COMPANY_ACTIVITY_VISIBILITY.INSTITUTE_TIMELINE,
    title: "Job cancelled",
  },
  JOB_EXPIRED: {
    category: COMPANY_ACTIVITY_CATEGORIES.JOB,
    entityType: "Job",
    defaultVisibility: COMPANY_ACTIVITY_VISIBILITY.INSTITUTE_TIMELINE,
    title: "Job expired",
  },
  JOB_ARCHIVED: {
    category: COMPANY_ACTIVITY_CATEGORIES.JOB,
    entityType: "Job",
    defaultVisibility: COMPANY_ACTIVITY_VISIBILITY.COMPANY_TIMELINE,
    title: "Job archived",
  },
  JOB_HIRING_COMPLETED: {
    category: COMPANY_ACTIVITY_CATEGORIES.JOB,
    entityType: "Job",
    defaultVisibility: COMPANY_ACTIVITY_VISIBILITY.INSTITUTE_TIMELINE,
    title: "Opportunity hiring completed",
  },
  JOB_REVIEWER_ASSIGNED: {
    category: COMPANY_ACTIVITY_CATEGORIES.JOB,
    entityType: "Job",
    defaultVisibility: COMPANY_ACTIVITY_VISIBILITY.INSTITUTE_TIMELINE,
    title: "Reviewer assigned to opportunity",
  },
  JOB_CHANGES_REQUESTED: {
    category: COMPANY_ACTIVITY_CATEGORIES.JOB,
    entityType: "Job",
    defaultVisibility: COMPANY_ACTIVITY_VISIBILITY.COMPANY_TIMELINE,
    title: "Changes requested on opportunity",
  },
  JOB_DEADLINE_UPDATED: {
    category: COMPANY_ACTIVITY_CATEGORIES.JOB,
    entityType: "Job",
    defaultVisibility: COMPANY_ACTIVITY_VISIBILITY.COMPANY_TIMELINE,
    title: "Application deadline updated",
  },
  JOB_UNPUBLISHED: {
    category: COMPANY_ACTIVITY_CATEGORIES.JOB,
    entityType: "Job",
    defaultVisibility: COMPANY_ACTIVITY_VISIBILITY.COMPANY_TIMELINE,
    title: "Opportunity unpublished from public discovery",
  },
  JOB_REPUBLISHED: {
    category: COMPANY_ACTIVITY_CATEGORIES.JOB,
    entityType: "Job",
    defaultVisibility: COMPANY_ACTIVITY_VISIBILITY.COMPANY_TIMELINE,
    title: "Opportunity republished",
  },
});

export const STIPEND_FREQUENCY = Object.freeze({
  MONTHLY: "MONTHLY",
  WEEKLY: "WEEKLY",
  LUMP_SUM: "LUMP_SUM",
  UNPAID: "UNPAID",
});

export const JOB_CLOSURE_REASONS = Object.freeze({
  POSITION_FILLED: "POSITION_FILLED",
  HIRING_COMPLETED: "HIRING_COMPLETED",
  NO_LONGER_REQUIRED: "NO_LONGER_REQUIRED",
  EMPLOYER_REQUESTED: "EMPLOYER_REQUESTED",
  DEADLINE_REACHED: "DEADLINE_REACHED",
  ADMINISTRATIVE_ACTION: "ADMINISTRATIVE_ACTION",
  OTHER: "OTHER",
});

export const JOB_LIFECYCLE_STATUS = Object.freeze({
  DRAFT: "DRAFT",
  REVIEW: "REVIEW",
  APPROVED: "APPROVED",
  PUBLISHED: "PUBLISHED",
  PAUSED: "PAUSED",
  HIRING_COMPLETED: "HIRING_COMPLETED",
  CLOSED: "CLOSED",
  EXPIRED: "EXPIRED",
  CANCELLED: "CANCELLED",
  ARCHIVED: "ARCHIVED",
});

export const JOB_LIFECYCLE_ACTIONS = Object.freeze({
  SUBMIT_APPROVAL: "SUBMIT_APPROVAL",
  SUBMIT_REVIEW: "SUBMIT_REVIEW",
  APPROVE: "APPROVE",
  REQUEST_CHANGES: "REQUEST_CHANGES",
  REJECT: "REJECT",
  PUBLISH: "PUBLISH",
  UNPUBLISH: "UNPUBLISH",
  REPUBLISH: "REPUBLISH",
  PAUSE: "PAUSE",
  RESUME: "RESUME",
  COMPLETE_HIRING: "COMPLETE_HIRING",
  CLOSE: "CLOSE",
  CANCEL: "CANCEL",
  EXPIRE: "EXPIRE",
  ARCHIVE: "ARCHIVE",
});

export const JOB_LIFECYCLE_TRANSITIONS = Object.freeze({
  [JOB_LIFECYCLE_STATUS.DRAFT]: [
    JOB_LIFECYCLE_STATUS.REVIEW,
    JOB_LIFECYCLE_STATUS.CANCELLED,
    JOB_LIFECYCLE_STATUS.ARCHIVED,
  ],
  [JOB_LIFECYCLE_STATUS.REVIEW]: [
    JOB_LIFECYCLE_STATUS.APPROVED,
    JOB_LIFECYCLE_STATUS.DRAFT,
    JOB_LIFECYCLE_STATUS.CANCELLED,
  ],
  [JOB_LIFECYCLE_STATUS.APPROVED]: [
    JOB_LIFECYCLE_STATUS.PUBLISHED,
    JOB_LIFECYCLE_STATUS.DRAFT,
    JOB_LIFECYCLE_STATUS.CANCELLED,
  ],
  [JOB_LIFECYCLE_STATUS.PUBLISHED]: [
    JOB_LIFECYCLE_STATUS.PAUSED,
    JOB_LIFECYCLE_STATUS.HIRING_COMPLETED,
    JOB_LIFECYCLE_STATUS.CLOSED,
    JOB_LIFECYCLE_STATUS.EXPIRED,
    JOB_LIFECYCLE_STATUS.CANCELLED,
  ],
  [JOB_LIFECYCLE_STATUS.PAUSED]: [
    JOB_LIFECYCLE_STATUS.PUBLISHED,
    JOB_LIFECYCLE_STATUS.HIRING_COMPLETED,
    JOB_LIFECYCLE_STATUS.CLOSED,
    JOB_LIFECYCLE_STATUS.CANCELLED,
  ],
  [JOB_LIFECYCLE_STATUS.HIRING_COMPLETED]: [JOB_LIFECYCLE_STATUS.ARCHIVED],
  [JOB_LIFECYCLE_STATUS.CLOSED]: [JOB_LIFECYCLE_STATUS.ARCHIVED],
  [JOB_LIFECYCLE_STATUS.EXPIRED]: [
    JOB_LIFECYCLE_STATUS.CLOSED,
    JOB_LIFECYCLE_STATUS.ARCHIVED,
  ],
  [JOB_LIFECYCLE_STATUS.CANCELLED]: [JOB_LIFECYCLE_STATUS.ARCHIVED],
  [JOB_LIFECYCLE_STATUS.ARCHIVED]: [],
});

export const COMPANY_LIFECYCLE_ACTIONS = Object.freeze({
  ACTIVATE: "ACTIVATE",
  DEACTIVATE: "DEACTIVATE",
  SUSPEND: "SUSPEND",
  ARCHIVE: "ARCHIVE",
  RESTORE: "RESTORE",
});

export const COMPANY_LIFECYCLE_TRANSITION_MATRIX = Object.freeze({
  [COMPANY_LIFECYCLE_ACTIONS.ACTIVATE]: {
    fromStates: [COMPANY_MASTER_STATUS.INACTIVE, COMPANY_MASTER_STATUS.SUSPENDED],
    toState: COMPANY_MASTER_STATUS.ACTIVE,
    allowedRoles: ["Admin", "Company"],
    adminOnlyFromStates: [COMPANY_MASTER_STATUS.SUSPENDED],
    requiresReason: false,
    auditAction: "COMPANY_ACTIVATED",
    label: "Activate",
  },
  [COMPANY_LIFECYCLE_ACTIONS.DEACTIVATE]: {
    fromStates: [COMPANY_MASTER_STATUS.ACTIVE, COMPANY_MASTER_STATUS.SUSPENDED],
    toState: COMPANY_MASTER_STATUS.INACTIVE,
    allowedRoles: ["Admin", "Company"],
    adminOnlyFromStates: [COMPANY_MASTER_STATUS.SUSPENDED],
    requiresReason: false,
    auditAction: "COMPANY_DEACTIVATED",
    label: "Deactivate",
  },
  [COMPANY_LIFECYCLE_ACTIONS.SUSPEND]: {
    fromStates: [COMPANY_MASTER_STATUS.ACTIVE, COMPANY_MASTER_STATUS.INACTIVE],
    toState: COMPANY_MASTER_STATUS.SUSPENDED,
    allowedRoles: ["Admin"],
    adminOnlyFromStates: [COMPANY_MASTER_STATUS.ACTIVE, COMPANY_MASTER_STATUS.INACTIVE],
    requiresReason: true,
    auditAction: "COMPANY_SUSPENDED",
    label: "Suspend",
  },
  [COMPANY_LIFECYCLE_ACTIONS.ARCHIVE]: {
    fromStates: [
      COMPANY_MASTER_STATUS.ACTIVE,
      COMPANY_MASTER_STATUS.INACTIVE,
      COMPANY_MASTER_STATUS.SUSPENDED,
    ],
    toState: COMPANY_MASTER_STATUS.ARCHIVED,
    allowedRoles: ["Admin"],
    adminOnlyFromStates: [
      COMPANY_MASTER_STATUS.ACTIVE,
      COMPANY_MASTER_STATUS.INACTIVE,
      COMPANY_MASTER_STATUS.SUSPENDED,
    ],
    requiresReason: true,
    auditAction: "COMPANY_ARCHIVED",
    label: "Archive",
  },
  [COMPANY_LIFECYCLE_ACTIONS.RESTORE]: {
    fromStates: [COMPANY_MASTER_STATUS.ARCHIVED],
    toState: COMPANY_MASTER_STATUS.INACTIVE,
    allowedRoles: ["Admin"],
    adminOnlyFromStates: [COMPANY_MASTER_STATUS.ARCHIVED],
    requiresReason: true,
    auditAction: "COMPANY_RESTORED",
    label: "Restore to Inactive",
  },
});

export const COMPANY_ACTIVITY_ERROR_CODES = Object.freeze({
  COMPANY_NOT_FOUND: "COMPANY_NOT_FOUND",
  INVALID_ACTIVITY_QUERY: "INVALID_ACTIVITY_QUERY",
  ACTIVITY_ACCESS_DENIED: "ACTIVITY_ACCESS_DENIED",
  ACTIVITY_IMMUTABLE: "ACTIVITY_IMMUTABLE",
});

export const REMINDER_TARGET_TYPES = Object.freeze({
  COMPANY: "COMPANY",
  CONTACT: "CONTACT",
  RECRUITER: "RECRUITER",
  HIRING_HISTORY: "HIRING_HISTORY",
});

export const HIRING_HISTORY_OUTCOMES = Object.freeze({
  COMPLETED: "COMPLETED",
  FULFILLED: "FULFILLED",
  PARTIALLY_FULFILLED: "PARTIALLY_FULFILLED",
  CANCELLED: "CANCELLED",
});

export const HIRING_HISTORY_SOURCES = Object.freeze({
  JOB_POST: "JOB_POST",
  CAMPUS_DRIVE: "CAMPUS_DRIVE",
  MANUAL_RECORD: "MANUAL_RECORD",
});

export const HIRING_HISTORY_METRICS_SOURCE = Object.freeze({
  DERIVED_FROM_RECRUITMENT: "DERIVED_FROM_RECRUITMENT",
  VERIFIED_MANUAL: "VERIFIED_MANUAL",
  BACKFILL_MIGRATION: "BACKFILL_MIGRATION",
});

export const HIRING_HISTORY_ERROR_CODES = Object.freeze({
  HISTORY_NOT_FOUND: "HISTORY_NOT_FOUND",
  DUPLICATE_HIRING_HISTORY: "DUPLICATE_HIRING_HISTORY",
  IMMUTABLE_HIRING_HISTORY: "IMMUTABLE_HIRING_HISTORY",
  INVALID_HIRING_OUTCOME: "INVALID_HIRING_OUTCOME",
  INVALID_HIRING_METRICS: "INVALID_HIRING_METRICS",
  INVALID_SOURCE_JOB: "INVALID_SOURCE_JOB",
  CORRECTION_REASON_REQUIRED: "CORRECTION_REASON_REQUIRED",
  HIRING_HISTORY_ACCESS_DENIED: "HIRING_HISTORY_ACCESS_DENIED",
  CONCURRENT_MODIFICATION: "CONCURRENT_MODIFICATION",
});

export const REMINDER_STATUS = Object.freeze({
  PENDING: "PENDING",
  COMPLETED: "COMPLETED",
  CANCELLED: "CANCELLED",
});

export const REMINDER_NOTIFICATION_OFFSETS = Object.freeze([0, 15, 30, 60, 1440]);

export const REMINDER_NOTIFICATION_CHANNELS = Object.freeze({
  IN_APP: "IN_APP",
  EMAIL: "EMAIL",
  BOTH: "BOTH",
});

export const REMINDER_DELIVERY_STATUS = Object.freeze({
  SCHEDULED: "SCHEDULED",
  PROCESSING: "PROCESSING",
  SENT: "SENT",
  DELIVERED: "DELIVERED",
  FAILED: "FAILED",
  CANCELLED: "CANCELLED",
});

export const REMINDER_ERROR_CODES = Object.freeze({
  REMINDER_NOT_FOUND: "REMINDER_NOT_FOUND",
  INVALID_DUE_AT: "INVALID_DUE_AT",
  INVALID_TIMEZONE: "INVALID_TIMEZONE",
  INVALID_TARGET_ENTITY: "INVALID_TARGET_ENTITY",
  INVALID_ASSIGNEE: "INVALID_ASSIGNEE",
  INVALID_NOTIFICATION_CONFIG: "INVALID_NOTIFICATION_CONFIG",
  INVALID_STATUS_TRANSITION: "INVALID_STATUS_TRANSITION",
  REMINDER_ACCESS_DENIED: "REMINDER_ACCESS_DENIED",
  CONCURRENT_REMINDER_MODIFICATION: "CONCURRENT_REMINDER_MODIFICATION",
});

export const SORT_BY = {
  NEWEST_FIRST: "newest",
  OLDEST_FIRST: "oldest",
  ASCENDING: "a-z",
  DESCENDING: "z-a",
};

export const USER = {
  Student: "Student",
  University: "University",
  College: "College",
  TPO: "TPO",
  Company: "Company",
  Recruiter: "Recruiter",
  Admin: "Admin",
};

export const EXAM_STATUS = {
  DRAFT: "draft",
  PUBLISHED: "published",
  ACTIVE: "active",
  COMPLETED: "completed",
  ARCHIVED: "archived",
};

export const PROCTORING_VIOLATION = {
  TAB_SWITCH: "tab_switch",
  FACE_NOT_DETECTED: "face_not_detected",
  MULTIPLE_FACES: "multiple_faces",
  BROWSER_RESIZE: "browser_resize",
  COPY_PASTE: "copy_paste",
  RIGHT_CLICK: "right_click",
  SCREENSHOT_ATTEMPT: "screenshot_attempt",
  DEVTOOLS_OPEN: "devtools_open",
};

export const DIFFICULTY_LEVEL = {
  EASY: "easy",
  MEDIUM: "medium",
  HARD: "hard",
};

export const ROUND_TYPE = {
  MCQ: "mcq",
  TECHNICAL_INTERVIEW: "technical_interview",
  HR_INTERVIEW: "hr_interview",
  CODING_TEST: "coding_test",
  GROUP_DISCUSSION: "group_discussion",
  APTITUDE_TEST: "aptitude_test",
  VIDEO_INTERVIEW: "video_interview",
  ASSIGNMENT: "assignment",
  CUSTOM: "custom",
};

export const ROUND_STATUS = {
  PENDING: "pending",
  ACTIVE: "active",
  COMPLETED: "completed",
  CANCELLED: "cancelled",
};

export const CANDIDATE_ROUND_STATUS = {
  PENDING: "pending",
  IN_PROGRESS: "in_progress",
  COMPLETED: "completed",
  PASSED: "passed",
  FAILED: "failed",
  ABSENT: "absent",
  ON_HOLD: "on_hold",
};

export const INTERVIEW_STATUS = {
  SCHEDULED: "scheduled",
  IN_PROGRESS: "in_progress",
  COMPLETED: "completed",
  CANCELLED: "cancelled",
  NO_SHOW: "no_show",
};

export const ACADEMIC_STATUS = {
  ACTIVE: "Active",
  COMPLETED: "Completed",
  ON_HOLD: "On Hold",
  DETAINED: "Detained",
  DROPPED: "Dropped",
};

export const ACADEMIC_HISTORY_STAGE = {
  TENTH: "10th",
  TWELFTH: "12th",
  DIPLOMA: "Diploma",
  UNDERGRADUATE: "Undergraduate",
  POSTGRADUATE: "Postgraduate",
  PREVIOUS_ENROLLMENT: "Previous Enrollment",
  OTHER: "Other",
};

export const ACADEMIC_HISTORY_STATUS = {
  COMPLETED: "Completed",
  TRANSFERRED: "Transferred",
  PURSUING: "Pursuing",
  DISCONTINUED: "Discontinued",
};

export const SCORE_TYPE = {
  CGPA: "CGPA",
  PERCENTAGE: "Percentage",
  GRADE: "Grade",
};

export const SKILL_CATEGORIES = [
  "Programming Languages",
  "Frameworks",
  "Libraries",
  "Databases",
  "Cloud",
  "DevOps",
  "Mobile",
  "Web",
  "AI/ML",
  "Data",
  "Security",
  "Testing",
  "Tools",
  "Other",
];

export const SKILL_PROFICIENCY = {
  BEGINNER: "Beginner",
  INTERMEDIATE: "Intermediate",
  ADVANCED: "Advanced",
  EXPERT: "Expert",
};

export const SKILL_PROFICIENCY_ORDER = {
  Beginner: 1,
  Intermediate: 2,
  Advanced: 3,
  Expert: 4,
};

export const SKILL_PROFICIENCY_LEVELS = [
  {
    code: "BEGINNER",
    name: "Beginner",
    order: 1,
    description: "Foundational understanding and guided usage",
    is_active: true,
  },
  {
    code: "INTERMEDIATE",
    name: "Intermediate",
    order: 2,
    description: "Independent practical application in projects",
    is_active: true,
  },
  {
    code: "ADVANCED",
    name: "Advanced",
    order: 3,
    description: "Deep proficiency and complex problem solving",
    is_active: true,
  },
  {
    code: "EXPERT",
    name: "Expert",
    order: 4,
    description: "Mastery, architecture design, and mentoring",
    is_active: true,
  },
];

export const PROJECT_STATUS = {
  PLANNED: "Planned",
  IN_PROGRESS: "In Progress",
  COMPLETED: "Completed",
  ARCHIVED: "Archived",
};

export const PROJECT_VISIBILITY = {
  PUBLIC: "Public",
  COLLEGE_ONLY: "College Only",
  PRIVATE: "Private",
};

export const PROJECT_LINK_TYPES = {
  GITHUB_REPOSITORY: "GITHUB_REPOSITORY",
  GITLAB_REPOSITORY: "GITLAB_REPOSITORY",
  BITBUCKET_REPOSITORY: "BITBUCKET_REPOSITORY",
  LIVE_DEMO: "LIVE_DEMO",
  PROJECT_WEBSITE: "PROJECT_WEBSITE",
  DOCUMENTATION: "DOCUMENTATION",
};

export const PROJECT_LINK_TYPE_META = [
  {
    code: "GITHUB_REPOSITORY",
    label: "GitHub Repository",
    single_per_project: true,
    allowed_hosts: ["github.com", "www.github.com"],
  },
  {
    code: "GITLAB_REPOSITORY",
    label: "GitLab Repository",
    single_per_project: false,
    allowed_hosts: ["gitlab.com", "www.gitlab.com"],
  },
  {
    code: "BITBUCKET_REPOSITORY",
    label: "Bitbucket Repository",
    single_per_project: false,
    allowed_hosts: ["bitbucket.org", "www.bitbucket.org"],
  },
  {
    code: "LIVE_DEMO",
    label: "Live Demo",
    single_per_project: false,
    allowed_hosts: null,
  },
  {
    code: "PROJECT_WEBSITE",
    label: "Project Website",
    single_per_project: false,
    allowed_hosts: null,
  },
  {
    code: "DOCUMENTATION",
    label: "Documentation",
    single_per_project: false,
    allowed_hosts: null,
  },
];

export const CERTIFICATION_CATEGORIES = [
  "Technical",
  "Cloud & DevOps",
  "Data & AI",
  "Security",
  "Academic",
  "Professional",
  "Language",
  "Competition",
  "Other",
];

export const CERTIFICATION_STATUS = {
  ACTIVE: "Active",
  ARCHIVED: "Archived",
};

export const CERTIFICATION_VISIBILITY = {
  PUBLIC: "Public",
  INSTITUTE_ONLY: "Institute Only",
  PRIVATE: "Private",
};

export const INTERNSHIP_STATUS = {
  ACTIVE: "Active",
  ARCHIVED: "Archived",
};

export const INTERNSHIP_VISIBILITY = {
  PUBLIC: "Public",
  INSTITUTE_ONLY: "Institute Only",
  PRIVATE: "Private",
};

export const INTERNSHIP_LINK_TYPES = {
  COMPANY_WEBSITE: "COMPANY_WEBSITE",
  VERIFICATION_PAGE: "VERIFICATION_PAGE",
  OFFER_OR_COMPLETION: "OFFER_OR_COMPLETION",
  WORK_SAMPLE: "WORK_SAMPLE",
  OTHER: "OTHER",
};

export const RESUME_VERSION_STATUS = {
  ACTIVE: "Active",
  ARCHIVED: "Archived",
};

export const RESUME_VERSION_VISIBILITY = {
  PUBLIC: "Public",
  INSTITUTE_ONLY: "Institute Only",
  PRIVATE: "Private",
  SHARED: "Shared",
};

export const RESUME_SECTION_KEYS = [
  "summary",
  "skills",
  "projects",
  "internships",
  "certifications",
  "education",
];

export const RESUME_FONT_FAMILIES = [
  "Inter",
  "Outfit",
  "Playfair Display",
  "Roboto",
];

export const RESUME_LAYOUT_COLUMNS = [
  "two_column_left",
  "two_column_right",
  "single_column",
];

export const RESUME_PAGE_MARGINS = ["small", "medium", "large"];

export const MAX_RESUME_VERSIONS_PER_STUDENT = 20;

export const DOCUMENT_TYPES = {
  RESUME: "RESUME",
  CERTIFICATE: "CERTIFICATE",
  ACADEMIC_DOCUMENT: "ACADEMIC_DOCUMENT",
  OTHER: "OTHER",
};

export const DOCUMENT_STATUS = {
  AVAILABLE: "Available",
  ARCHIVED: "Archived",
  REJECTED: "Rejected",
};

export const DOCUMENT_VISIBILITY = {
  PRIVATE: "Private",
  INSTITUTE_ONLY: "Institute Only",
  PUBLIC: "Public",
};

export const PROFILE_VISIBILITY = {
  PRIVATE: "Private",
  INSTITUTE_ONLY: "Institute Only",
  PUBLIC: "Public",
};

export const PROFILE_LIFECYCLE_STATES = {
  DRAFT: "DRAFT",
  INVALID: "INVALID",
  VALID: "VALID",
  PUBLISHED: "PUBLISHED",
  SUSPENDED: "SUSPENDED",
};

export const PROFILE_VISIBILITY_OVERRIDE = {
  NONE: "NONE",
  RESTRICTED_PRIVATE: "RESTRICTED_PRIVATE",
  SUSPENDED: "SUSPENDED",
};

export const VALIDATION_SEVERITY = {
  ERROR: "ERROR",
  WARNING: "WARNING",
};

export const PROFILE_VALIDATION_CODES = {
  REQUIRED_FIELD: "REQUIRED_FIELD",
  INVALID_FORMAT: "INVALID_FORMAT",
  INVALID_DATE_RANGE: "INVALID_DATE_RANGE",
  INVALID_REFERENCE: "INVALID_REFERENCE",
  DUPLICATE_ENTRY: "DUPLICATE_ENTRY",
  UNSUPPORTED_STATE: "UNSUPPORTED_STATE",
  INVALID_URL: "INVALID_URL",
  NOT_PUBLISHABLE: "NOT_PUBLISHABLE",
  ACCOUNT_RESTRICTED: "ACCOUNT_RESTRICTED",
  MISSING_RECOMMENDATION: "MISSING_RECOMMENDATION",
  EXPIRED_CREDENTIAL: "EXPIRED_CREDENTIAL",
};

export const MAX_DOCUMENT_FILE_BYTES = 10 * 1024 * 1024; // 10MB
export const MAX_DOCUMENTS_PER_USER = 25;
export const MAX_TOTAL_STORAGE_BYTES_PER_USER = 50 * 1024 * 1024; // 50MB

export const DEFAULT_CANONICAL_SKILLS = [
  { name: "JavaScript", category: "Programming Languages" },
  { name: "TypeScript", category: "Programming Languages" },
  { name: "Python", category: "Programming Languages" },
  { name: "Java", category: "Programming Languages" },
  { name: "C", category: "Programming Languages" },
  { name: "C++", category: "Programming Languages" },
  { name: "C#", category: "Programming Languages" },
  { name: "Go", category: "Programming Languages" },
  { name: "Dart", category: "Programming Languages" },
  { name: "SQL", category: "Databases" },
  { name: "HTML/CSS", category: "Web" },
  { name: "Tailwind CSS", category: "Web" },
  { name: "React", category: "Frameworks" },
  { name: "Next.js", category: "Frameworks" },
  { name: "Angular", category: "Frameworks" },
  { name: "Vue.js", category: "Frameworks" },
  { name: "Node.js", category: "Frameworks" },
  { name: "Express.js", category: "Frameworks" },
  { name: "Django", category: "Frameworks" },
  { name: "Spring Boot", category: "Frameworks" },
  { name: "Flutter", category: "Mobile" },
  { name: "React Native", category: "Mobile" },
  { name: "Android", category: "Mobile" },
  { name: "iOS", category: "Mobile" },
  { name: "Redux", category: "Libraries" },
  { name: "NumPy", category: "Libraries" },
  { name: "Pandas", category: "Libraries" },
  { name: "MongoDB", category: "Databases" },
  { name: "PostgreSQL", category: "Databases" },
  { name: "MySQL", category: "Databases" },
  { name: "Redis", category: "Databases" },
  { name: "Firebase", category: "Cloud" },
  { name: "AWS", category: "Cloud" },
  { name: "Azure", category: "Cloud" },
  { name: "Google Cloud", category: "Cloud" },
  { name: "Docker", category: "DevOps" },
  { name: "Kubernetes", category: "DevOps" },
  { name: "CI/CD", category: "DevOps" },
  { name: "Machine Learning", category: "AI/ML" },
  { name: "Deep Learning", category: "AI/ML" },
  { name: "TensorFlow", category: "AI/ML" },
  { name: "PyTorch", category: "AI/ML" },
  { name: "Data Analysis", category: "Data" },
  { name: "Power BI", category: "Data" },
  { name: "Cybersecurity", category: "Security" },
  { name: "OAuth / JWT", category: "Security" },
  { name: "Jest", category: "Testing" },
  { name: "Cypress", category: "Testing" },
  { name: "Git", category: "Tools" },
  { name: "REST APIs", category: "Web" },
  { name: "GraphQL", category: "Web" },
  { name: "Figma", category: "Tools" },
];
