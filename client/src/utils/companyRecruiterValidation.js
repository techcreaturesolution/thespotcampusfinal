export const RECRUITER_ROLES = [
  "COMPANY_ADMIN",
  "SENIOR_RECRUITER",
  "HIRING_MANAGER",
  "RECRUITMENT_COORDINATOR",
  "RECRUITER",
  "INTERVIEWER",
  "VIEWER",
];

export const RECRUITER_ROLE_LABELS = {
  COMPANY_ADMIN: "Company Admin",
  SENIOR_RECRUITER: "Senior Recruiter",
  HIRING_MANAGER: "Hiring Manager",
  RECRUITMENT_COORDINATOR: "Recruitment Coordinator",
  RECRUITER: "Recruiter",
  INTERVIEWER: "Interviewer",
  VIEWER: "Viewer",
};

export const RECRUITER_ROLE_RANK = {
  COMPANY_ADMIN: 100,
  SENIOR_RECRUITER: 70,
  HIRING_MANAGER: 65,
  RECRUITMENT_COORDINATOR: 55,
  RECRUITER: 50,
  INTERVIEWER: 30,
  VIEWER: 10,
};

export const RECRUITER_PERMISSIONS = [
  "VIEW_COMPANY_RECRUITMENT",
  "MANAGE_RECRUITERS",
  "MANAGE_PRIMARY_RECRUITER",
  "MANAGE_COMPANY_CONTACTS",
  "CREATE_JOBS",
  "EDIT_JOBS",
  "PUBLISH_JOBS",
  "MANAGE_APPLICATIONS",
  "VIEW_CANDIDATES",
  "SCHEDULE_INTERVIEWS",
  "MANAGE_OFFERS",
  "VIEW_RECRUITMENT_ANALYTICS",
];

export const PRIMARY_ELIGIBLE_RECRUITER_ROLES = [
  "COMPANY_ADMIN",
  "SENIOR_RECRUITER",
  "HIRING_MANAGER",
  "RECRUITMENT_COORDINATOR",
  "RECRUITER",
];

export const RECRUITER_ROLE_DEFAULT_PERMISSIONS = {
  COMPANY_ADMIN: [...RECRUITER_PERMISSIONS],
  SENIOR_RECRUITER: [
    "VIEW_COMPANY_RECRUITMENT",
    "MANAGE_COMPANY_CONTACTS",
    "CREATE_JOBS",
    "EDIT_JOBS",
    "PUBLISH_JOBS",
    "MANAGE_APPLICATIONS",
    "VIEW_CANDIDATES",
    "SCHEDULE_INTERVIEWS",
    "MANAGE_OFFERS",
    "VIEW_RECRUITMENT_ANALYTICS",
  ],
  HIRING_MANAGER: [
    "VIEW_COMPANY_RECRUITMENT",
    "CREATE_JOBS",
    "EDIT_JOBS",
    "VIEW_CANDIDATES",
    "MANAGE_APPLICATIONS",
    "SCHEDULE_INTERVIEWS",
    "MANAGE_OFFERS",
    "VIEW_RECRUITMENT_ANALYTICS",
  ],
  RECRUITMENT_COORDINATOR: [
    "VIEW_COMPANY_RECRUITMENT",
    "MANAGE_COMPANY_CONTACTS",
    "VIEW_CANDIDATES",
    "SCHEDULE_INTERVIEWS",
    "MANAGE_APPLICATIONS",
  ],
  RECRUITER: [
    "VIEW_COMPANY_RECRUITMENT",
    "CREATE_JOBS",
    "EDIT_JOBS",
    "VIEW_CANDIDATES",
    "MANAGE_APPLICATIONS",
    "SCHEDULE_INTERVIEWS",
  ],
  INTERVIEWER: [
    "VIEW_COMPANY_RECRUITMENT",
    "VIEW_CANDIDATES",
    "SCHEDULE_INTERVIEWS",
  ],
  VIEWER: [
    "VIEW_COMPANY_RECRUITMENT",
    "VIEW_CANDIDATES",
    "VIEW_RECRUITMENT_ANALYTICS",
  ],
};

export const RECRUITER_STATUSES = ["INVITED", "ACTIVE", "INACTIVE", "SUSPENDED", "REMOVED"];
export const RECRUITER_INVITATION_STATUSES = ["PENDING", "ACCEPTED", "EXPIRED", "REVOKED"];

export const validateRecruiterInviteForm = (form = {}) => {
  const errors = {};
  const email = String(form.email || "").trim();
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    errors.email = "A valid work email address is required.";
  }
  if (!form.recruiter_role || !RECRUITER_ROLES.includes(form.recruiter_role)) {
    errors.recruiter_role = "Select a valid recruiter role.";
  }
  return errors;
};

export const validateLinkExistingRecruiterForm = (form = {}) => {
  const errors = {};
  const email = String(form.email || "").trim();
  const userId = String(form.user_id || "").trim();
  if (!userId && (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) {
    errors.email = "Provide either an existing user email or valid User ID.";
  }
  if (!form.recruiter_role || !RECRUITER_ROLES.includes(form.recruiter_role)) {
    errors.recruiter_role = "Select a valid recruiter role.";
  }
  return errors;
};
