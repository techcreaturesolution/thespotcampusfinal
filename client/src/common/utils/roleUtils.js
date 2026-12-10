// Canonical roles + backward-compatible legacy aliases
export const CANONICAL_ROLES = [
  "Super Admin",
  "University Admin",
  "College Admin",
  "TPO / Placement Officer",
  "Department Placement Coordinator",
  "Academic & Training Coordinator",
  "Student",
  "Recruiter / Company HR",
  "Evaluator & Mentor",
];

const ROLE_ALIAS_TO_CANONICAL = {
  "Admin": "Super Admin",
  "Super Admin": "Super Admin",
  "University": "University Admin",
  "University Admin": "University Admin",
  "College": "College Admin",
  "College Admin": "College Admin",
  "TPO": "TPO / Placement Officer",
  "TPO / Placement Officer": "TPO / Placement Officer",
  "Department Placement Coordinator": "Department Placement Coordinator",
  "Academic & Training Coordinator": "Academic & Training Coordinator",
  "Faculty": "Academic & Training Coordinator",
  "Trainer": "Academic & Training Coordinator",
  "Exam Coordinator": "Academic & Training Coordinator",
  "Student": "Student",
  "Company": "Recruiter / Company HR",
  "Recruiter": "Recruiter / Company HR",
  "Recruiter / Company HR": "Recruiter / Company HR",
  "Evaluator": "Evaluator & Mentor",
  "Mentor": "Evaluator & Mentor",
  "Evaluator & Mentor": "Evaluator & Mentor",
};

export const ALL_VALID_ROLES = Object.keys(ROLE_ALIAS_TO_CANONICAL);

export function normalizeRole(role) {
  if (!role || typeof role !== "string") return null;
  return ROLE_ALIAS_TO_CANONICAL[role.trim()] || null;
}

export function hasAllowedRole(effectiveRole, allowedRoles = []) {
  const canonicalUser = normalizeRole(effectiveRole);
  if (!canonicalUser) return false;
  if (!allowedRoles || allowedRoles.length === 0) return true;
  const canonicalAllowed = allowedRoles.map(normalizeRole).filter(Boolean);
  return canonicalAllowed.includes(canonicalUser);
}

export function hasRequiredPermissions(userPermissions = [], requiredPermissions = []) {
  if (!requiredPermissions || requiredPermissions.length === 0) return true;
  const permSet = new Set(Array.isArray(userPermissions) ? userPermissions : []);
  return requiredPermissions.every((p) => permSet.has(p));
}

export function hasAnyPermission(userPermissions = [], candidatePermissions = []) {
  if (!candidatePermissions || candidatePermissions.length === 0) return true;
  const permSet = new Set(Array.isArray(userPermissions) ? userPermissions : []);
  return candidatePermissions.some((p) => permSet.has(p));
}

export const PERMISSIONS = {
  EXAM_MANAGE: "EXAM_MANAGE",
  QUESTION_BANK_MANAGE: "QUESTION_BANK_MANAGE",
  TEST_SERIES_MANAGE: "TEST_SERIES_MANAGE",
  PRACTICE_TEST_MANAGE: "PRACTICE_TEST_MANAGE",
  ASSIGNMENT_MANAGE: "ASSIGNMENT_MANAGE",
  EXAM_EVALUATION_MANAGE: "EXAM_EVALUATION_MANAGE",
  TRAINING_PROGRAM_MANAGE: "TRAINING_PROGRAM_MANAGE",
  TRAINING_BATCH_MANAGE: "TRAINING_BATCH_MANAGE",
  ATTENDANCE_MANAGE: "ATTENDANCE_MANAGE",
  TRAINING_ASSESSMENT_MANAGE: "TRAINING_ASSESSMENT_MANAGE",
  CERTIFICATE_MANAGE: "CERTIFICATE_MANAGE",
  STUDENT_PERFORMANCE_VIEW: "STUDENT_PERFORMANCE_VIEW",
  ASSIGNED_EXAM_EVALUATE: "ASSIGNED_EXAM_EVALUATE",
  ASSIGNED_INTERVIEW_EVALUATE: "ASSIGNED_INTERVIEW_EVALUATE",
  CANDIDATE_SCORING: "CANDIDATE_SCORING",
  INTERVIEW_FEEDBACK_WRITE: "INTERVIEW_FEEDBACK_WRITE",
  ASSIGNED_STUDENT_MENTOR: "ASSIGNED_STUDENT_MENTOR",
  CAREER_GUIDANCE_WRITE: "CAREER_GUIDANCE_WRITE",
  IMPROVEMENT_PLAN_MANAGE: "IMPROVEMENT_PLAN_MANAGE",
  EVALUATION_HISTORY_VIEW: "EVALUATION_HISTORY_VIEW",
  DEPARTMENT_STUDENT_VIEW: "DEPARTMENT_STUDENT_VIEW",
  DEPARTMENT_ELIGIBILITY_VIEW: "DEPARTMENT_ELIGIBILITY_VIEW",
  DEPARTMENT_DRIVE_COORDINATE: "DEPARTMENT_DRIVE_COORDINATE",
  DEPARTMENT_REPORT_VIEW: "DEPARTMENT_REPORT_VIEW",
  RBAC_MANAGE: "RBAC_MANAGE",
  PREP_SUBJECT_VIEW: "preparation.subject.view",
  PREP_SUBJECT_CREATE: "preparation.subject.create",
  PREP_SUBJECT_UPDATE: "preparation.subject.update",
  PREP_SUBJECT_DELETE: "preparation.subject.delete",
  PREP_QUESTION_VIEW: "preparation.question.view",
  PREP_QUESTION_CREATE: "preparation.question.create",
  PREP_QUESTION_UPDATE: "preparation.question.update",
  PREP_QUESTION_DELETE: "preparation.question.delete",
  PREP_EXAM_VIEW: "preparation.exam.view",
  PREP_EXAM_CREATE: "preparation.exam.create",
  PREP_EXAM_PUBLISH: "preparation.exam.publish",
  PREP_EXAM_ASSIGN: "preparation.exam.assign",
  PREP_EXAM_EVALUATE: "preparation.exam.evaluate",
  PREP_MATERIAL_VIEW: "preparation.material.view",
  PREP_MATERIAL_MANAGE: "preparation.material.manage",
  PREP_ANALYTICS_VIEW: "preparation.analytics.view",
};
