import crypto from "crypto";
import mongoose from "mongoose";
import { BadRequestError, UnauthorizedError } from "../errors/customErrors.js";
import {
  CANONICAL_ROLES,
  PERMISSIONS,
  ROLE_PERMISSION_CATALOG,
  getDefaultPermissionsForRole,
  isTargetRoleAllowedForCreator,
  normalizeRole,
} from "./roleRegistry.js";

function toIdString(val) {
  if (!val) return null;
  if (typeof val === "object" && val._id) return String(val._id);
  return String(val);
}

function toIdStringArray(list) {
  if (!Array.isArray(list)) return [];
  return list.map(toIdString).filter(Boolean);
}

export function extractUserPermissions(userDoc, roleInput) {
  const canonical = normalizeRole(userDoc?.canonical_role || roleInput || userDoc?.role);
  if (canonical === CANONICAL_ROLES.SUPER_ADMIN) {
    return [...(ROLE_PERMISSION_CATALOG[CANONICAL_ROLES.SUPER_ADMIN] || [])];
  }
  if (Array.isArray(userDoc?.permissions) && userDoc.permissions.length > 0) {
    return [...new Set(userDoc.permissions)];
  }
  if (Array.isArray(userDoc?.permissions) && (
    canonical === CANONICAL_ROLES.ACADEMIC_TRAINING_COORDINATOR ||
    canonical === CANONICAL_ROLES.EVALUATOR_MENTOR
  )) {
    // Explicit empty array on merged roles means zero permissions granted until assigned
    return [];
  }
  return getDefaultPermissionsForRole(userDoc?.legacy_role || roleInput || canonical);
}

export function extractUserScope(userDoc = {}, roleInput = null) {
  const canonical = normalizeRole(roleInput || userDoc?.canonical_role || userDoc?.role);
  let universityId = toIdString(userDoc.university_id || userDoc.college_university_id);
  let collegeId = toIdString(userDoc.college_id || userDoc.institute_id || userDoc.tpo_college_id);

  if (!universityId && canonical === CANONICAL_ROLES.UNIVERSITY_ADMIN && userDoc._id) {
    universityId = toIdString(userDoc._id);
  }
  if (!collegeId && canonical === CANONICAL_ROLES.COLLEGE_ADMIN && userDoc._id) {
    collegeId = toIdString(userDoc._id);
  }

  return {
    universityId,
    collegeId,
    departmentIds: toIdStringArray(userDoc.department_ids || (userDoc.branch_id ? [userDoc.branch_id] : [])),
    assignedBatches: Array.isArray(userDoc.assigned_batches) ? userDoc.assigned_batches.map(String) : [],
    assignedStudentIds: toIdStringArray(userDoc.assigned_student_ids),
    assignedExamIds: toIdStringArray(userDoc.assigned_exam_ids),
    assignedInterviewIds: toIdStringArray(userDoc.assigned_interview_ids),
  };
}

export function hasAllPermissions(userPermissions = [], required = []) {
  if (!Array.isArray(required) || required.length === 0) return true;
  const set = new Set(Array.isArray(userPermissions) ? userPermissions : []);
  return required.every((perm) => set.has(perm));
}

export function enforceResourceScope(actor, resource = {}) {
  if (!actor) throw new UnauthorizedError("Authentication required");
  const canonical = normalizeRole(actor.canonicalRole || actor.role);
  if (canonical === CANONICAL_ROLES.SUPER_ADMIN) {
    return true;
  }

  const scope = actor.scope || {};

  // University scope check
  if (resource.universityId && scope.universityId) {
    if (String(resource.universityId) !== String(scope.universityId)) {
      throw new UnauthorizedError("Cross-university access denied");
    }
  }

  // College scope check
  if (resource.collegeId) {
    if (scope.collegeId && String(resource.collegeId) !== String(scope.collegeId)) {
      throw new UnauthorizedError("Cross-college access denied");
    }
    if (
      !scope.collegeId &&
      (canonical === CANONICAL_ROLES.COLLEGE_ADMIN ||
        canonical === CANONICAL_ROLES.TPO_PLACEMENT_OFFICER ||
        canonical === CANONICAL_ROLES.DEPARTMENT_PLACEMENT_COORDINATOR ||
        canonical === CANONICAL_ROLES.ACADEMIC_TRAINING_COORDINATOR)
    ) {
      throw new UnauthorizedError("College assignment required for this resource");
    }
  }

  // Department scope check
  if (resource.departmentId) {
    if (
      canonical === CANONICAL_ROLES.DEPARTMENT_PLACEMENT_COORDINATOR ||
      (Array.isArray(scope.departmentIds) && scope.departmentIds.length > 0)
    ) {
      if (!scope.departmentIds?.includes(String(resource.departmentId))) {
        throw new UnauthorizedError("Cross-department access denied");
      }
    }
  }

  // Exam assignment check for Evaluator & Mentor
  if (resource.examId && canonical === CANONICAL_ROLES.EVALUATOR_MENTOR) {
    if (!scope.assignedExamIds?.includes(String(resource.examId))) {
      throw new UnauthorizedError("Unassigned exam access denied");
    }
  }

  // Interview assignment check for Evaluator & Mentor
  if (resource.interviewId && canonical === CANONICAL_ROLES.EVALUATOR_MENTOR) {
    if (!scope.assignedInterviewIds?.includes(String(resource.interviewId))) {
      throw new UnauthorizedError("Unassigned interview access denied");
    }
  }

  // Student assignment check for Evaluator & Mentor
  if (resource.studentId && canonical === CANONICAL_ROLES.EVALUATOR_MENTOR) {
    if (!scope.assignedStudentIds?.includes(String(resource.studentId))) {
      throw new UnauthorizedError("Unassigned student access denied");
    }
  }

  return true;
}

const WEAK_PASSWORDS = new Set([
  "123456",
  "12345678",
  "123456789",
  "password",
  "password123",
  "admin123",
  "qwerty123",
  "welcome123",
]);

export function validatePasswordStrength(password) {
  if (typeof password !== "string" || password.length < 8) {
    throw new BadRequestError("Password must be at least 8 characters long");
  }
  if (WEAK_PASSWORDS.has(password.toLowerCase())) {
    throw new BadRequestError("Password is too weak or commonly used");
  }
  const hasUpper = /[A-Z]/.test(password);
  const hasLower = /[a-z]/.test(password);
  const hasDigitOrSymbol = /[\d!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?]/.test(password);
  if (!hasUpper || !hasLower || !hasDigitOrSymbol) {
    throw new BadRequestError(
      "Password must include uppercase, lowercase, and at least one number or special character",
    );
  }
  return true;
}

export function hashInvitationToken(rawToken) {
  return crypto.createHash("sha256").update(String(rawToken || "")).digest("hex");
}

export function generateInvitationTokenPair(ttlHours = 48) {
  const rawToken = crypto.randomBytes(32).toString("hex");
  const tokenHash = hashInvitationToken(rawToken);
  const expiresAt = new Date(Date.now() + ttlHours * 60 * 60 * 1000);
  return { rawToken, tokenHash, expiresAt };
}

export function validateActorCanProvisionTarget(actor, targetRole) {
  const actorCanonical = normalizeRole(actor?.canonicalRole || actor?.role);
  const targetCanonical = normalizeRole(targetRole);
  if (!targetCanonical) {
    throw new BadRequestError("Valid canonical or legacy role is required");
  }
  if (
    targetCanonical === CANONICAL_ROLES.STUDENT ||
    targetCanonical === CANONICAL_ROLES.RECRUITER_COMPANY_HR
  ) {
    throw new BadRequestError(
      `${targetCanonical} accounts must be provisioned through their dedicated workflow`,
    );
  }
  if (!isTargetRoleAllowedForCreator(actorCanonical, targetCanonical)) {
    throw new UnauthorizedError(
      `Role ${actorCanonical || "Unknown"} is not authorized to provision ${targetCanonical}`,
    );
  }
  return targetCanonical;
}

export function validatePermissionsGrantableByActor(actor, targetCanonicalRole, permissions = []) {
  if (!Array.isArray(permissions)) {
    throw new BadRequestError("permissions must be an array");
  }
  const allowedForTarget = new Set(ROLE_PERMISSION_CATALOG[targetCanonicalRole] || []);
  const invalidForTarget = permissions.filter((p) => !allowedForTarget.has(p));
  if (invalidForTarget.length > 0) {
    throw new BadRequestError(
      `Permissions [${invalidForTarget.join(", ")}] are not valid for role ${targetCanonicalRole}`,
    );
  }

  const actorCanonical = normalizeRole(actor?.canonicalRole || actor?.role);
  if (actorCanonical !== CANONICAL_ROLES.SUPER_ADMIN) {
    if (permissions.includes(PERMISSIONS.RBAC_MANAGE)) {
      throw new UnauthorizedError("Only Super Admin may grant RBAC_MANAGE permission");
    }
    const actorPerms = new Set(actor?.permissions || []);
    const isTpoOrCollegeOrUni =
      actorCanonical === CANONICAL_ROLES.TPO_PLACEMENT_OFFICER ||
      actorCanonical === CANONICAL_ROLES.COLLEGE_ADMIN ||
      actorCanonical === CANONICAL_ROLES.UNIVERSITY_ADMIN;
    if (!isTpoOrCollegeOrUni) {
      const unowned = permissions.filter((p) => !actorPerms.has(p));
      if (unowned.length > 0) {
        throw new UnauthorizedError(
          `Cannot grant permissions you do not hold: ${unowned.join(", ")}`,
        );
      }
    }
  }

  return [...new Set(permissions)];
}

export async function ensureUniqueEmailAcrossCollections(normalizedEmail, models = {}) {
  const email = String(normalizedEmail || "").trim().toLowerCase();
  if (!email) throw new BadRequestError("Valid email is required");

  const checks = [
    models.User?.findOne({ normalized_email: email }).select("_id").lean(),
    models.Admin?.findOne({ admin_email: email }).select("_id").lean(),
    models.Student?.findOne({ student_email: email }).select("_id").lean(),
    models.Company?.findOne({ company_email: email }).select("_id").lean(),
    models.College?.findOne({ college_email: email }).select("_id").lean(),
    models.University?.findOne({ university_email: email }).select("_id").lean(),
    models.TPO?.findOne({ tpo_email: email }).select("_id").lean(),
  ].filter(Boolean);

  const results = await Promise.all(checks);
  if (results.some(Boolean)) {
    const err = new BadRequestError("An account with this email already exists");
    err.statusCode = 409;
    throw err;
  }
}

function assertValidObjectIdList(ids = [], label = "ID") {
  if (!Array.isArray(ids)) {
    throw new BadRequestError(`${label} must be an array`);
  }
  const unique = [...new Set(ids.map((id) => String(id).trim()).filter(Boolean))];
  for (const id of unique) {
    if (!mongoose.Types.ObjectId.isValid(id)) {
      throw new BadRequestError(`Invalid ${label}: ${id}`);
    }
  }
  return unique;
}

export async function resolveAndValidateProvisioningScope(actor, rawScope = {}, models = {}) {
  const actorCanonical = normalizeRole(actor?.canonicalRole || actor?.role);
  const actorScope = actor?.scope || {};

  let universityId = rawScope.university_id ? String(rawScope.university_id).trim() : null;
  let collegeId = rawScope.college_id ? String(rawScope.college_id).trim() : null;

  if (universityId && !mongoose.Types.ObjectId.isValid(universityId)) {
    throw new BadRequestError("Invalid university_id");
  }
  if (collegeId && !mongoose.Types.ObjectId.isValid(collegeId)) {
    throw new BadRequestError("Invalid college_id");
  }

  // Enforce actor's tenant boundaries
  if (actorCanonical === CANONICAL_ROLES.UNIVERSITY_ADMIN) {
    if (!actorScope.universityId) {
      throw new UnauthorizedError("University scope required for University Admin");
    }
    if (universityId && universityId !== String(actorScope.universityId)) {
      throw new UnauthorizedError("Cross-university provisioning denied");
    }
    universityId = String(actorScope.universityId);
  } else if (
    actorCanonical === CANONICAL_ROLES.COLLEGE_ADMIN ||
    actorCanonical === CANONICAL_ROLES.TPO_PLACEMENT_OFFICER
  ) {
    if (!actorScope.collegeId) {
      throw new UnauthorizedError("College scope required for this operation");
    }
    if (collegeId && collegeId !== String(actorScope.collegeId)) {
      throw new UnauthorizedError("Cross-college provisioning denied");
    }
    collegeId = String(actorScope.collegeId);
    if (universityId && actorScope.universityId && universityId !== String(actorScope.universityId)) {
      throw new UnauthorizedError("Cross-university provisioning denied");
    }
    if (!universityId && actorScope.universityId) {
      universityId = String(actorScope.universityId);
    }
  }

  // Validate university in DB
  if (universityId && models.University) {
    const uniDoc = await models.University.findById(universityId).select("_id").lean();
    if (!uniDoc) throw new BadRequestError("Selected university does not exist");
  }

  // Validate college in DB and University-to-College relationship
  if (collegeId && models.College) {
    const collegeDoc = await models.College.findById(collegeId)
      .select("_id college_university_id")
      .lean();
    if (!collegeDoc) throw new BadRequestError("Selected college does not exist");
    const collegeUniId = collegeDoc.college_university_id ? String(collegeDoc.college_university_id) : null;
    if (universityId && collegeUniId && collegeUniId !== String(universityId)) {
      throw new BadRequestError("Selected college does not belong to the specified university");
    }
    if (!universityId && collegeUniId) {
      universityId = collegeUniId;
    }
    if (
      actorCanonical === CANONICAL_ROLES.UNIVERSITY_ADMIN &&
      collegeUniId !== String(actorScope.universityId)
    ) {
      throw new UnauthorizedError("Cross-university college assignment denied");
    }
  }

  // Validate departments (tbl_branch) and College-to-Department relationship
  const departmentIds = assertValidObjectIdList(rawScope.department_ids || [], "department_id");
  if (departmentIds.length > 0) {
    if (!collegeId) {
      throw new BadRequestError("college_id is required when assigning departments");
    }
    if (models.Branch) {
      const branches = await models.Branch.find({ _id: { $in: departmentIds } })
        .select("_id college_id")
        .lean();
      if (branches.length !== departmentIds.length) {
        throw new BadRequestError("One or more selected departments do not exist");
      }
      const foreign = branches.find((b) => String(b.college_id) !== String(collegeId));
      if (foreign) {
        throw new BadRequestError("Selected department does not belong to the specified college");
      }
    }
  }

  // Validate batches
  const rawBatches = Array.isArray(rawScope.assigned_batches) ? rawScope.assigned_batches : [];
  const assignedBatches = [...new Set(rawBatches.map((b) => String(b || "").trim()).filter(Boolean))];
  if (assignedBatches.some((b) => b.length > 40)) {
    throw new BadRequestError("Batch identifier must be 40 characters or fewer");
  }

  // Validate assigned exams and ownership
  const assignedExamIds = assertValidObjectIdList(rawScope.assigned_exam_ids || [], "exam_id");
  if (assignedExamIds.length > 0 && models.Exam) {
    const exams = await models.Exam.find({ _id: { $in: assignedExamIds } })
      .select("_id institute_id")
      .lean();
    if (exams.length !== assignedExamIds.length) {
      throw new BadRequestError("One or more assigned exams do not exist");
    }
    if (collegeId) {
      const foreignExam = exams.find((e) => e.institute_id && String(e.institute_id) !== String(collegeId));
      if (foreignExam) {
        throw new UnauthorizedError("Assigned exam does not belong to the specified college");
      }
    }
  }

  // Validate assigned interviews and ownership
  const assignedInterviewIds = assertValidObjectIdList(rawScope.assigned_interview_ids || [], "interview_id");
  if (assignedInterviewIds.length > 0 && models.Interview) {
    const interviews = await models.Interview.find({ _id: { $in: assignedInterviewIds } })
      .select("_id institute_id")
      .lean();
    if (interviews.length !== assignedInterviewIds.length) {
      throw new BadRequestError("One or more assigned interviews do not exist");
    }
    if (collegeId) {
      const foreignInterview = interviews.find(
        (i) => i.institute_id && String(i.institute_id) !== String(collegeId),
      );
      if (foreignInterview) {
        throw new UnauthorizedError("Assigned interview does not belong to the specified college");
      }
    }
  }

  // Validate assigned students and ownership
  const assignedStudentIds = assertValidObjectIdList(rawScope.assigned_student_ids || [], "student_id");
  if (assignedStudentIds.length > 0 && models.Student) {
    const students = await models.Student.find({ _id: { $in: assignedStudentIds } })
      .select("_id college_id institute_id branch_id")
      .lean();
    if (students.length !== assignedStudentIds.length) {
      throw new BadRequestError("One or more assigned students do not exist");
    }
    if (collegeId) {
      const foreignStudent = students.find(
        (s) => String(s.college_id || s.institute_id || "") !== String(collegeId),
      );
      if (foreignStudent) {
        throw new UnauthorizedError("Assigned student does not belong to the specified college");
      }
    }
    if (departmentIds.length > 0) {
      const deptSet = new Set(departmentIds);
      const foreignDeptStudent = students.find((s) => s.branch_id && !deptSet.has(String(s.branch_id)));
      if (foreignDeptStudent) {
        throw new BadRequestError("Assigned student does not belong to the selected departments");
      }
    }
  }

  return {
    university_id: universityId,
    college_id: collegeId,
    department_ids: departmentIds,
    assigned_batches: assignedBatches,
    assigned_student_ids: assignedStudentIds,
    assigned_exam_ids: assignedExamIds,
    assigned_interview_ids: assignedInterviewIds,
  };
}

export function enforceTargetUserManagementAuthority(actor, targetUser) {
  const actorCanonical = normalizeRole(actor?.canonicalRole || actor?.role);
  const targetCanonical = normalizeRole(targetUser?.canonical_role || targetUser?.role);

  if (actorCanonical !== CANONICAL_ROLES.SUPER_ADMIN) {
    if (!isTargetRoleAllowedForCreator(actorCanonical, targetCanonical)) {
      throw new UnauthorizedError(`Not authorized to manage ${targetCanonical || "target"} account`);
    }
    if (actorCanonical === CANONICAL_ROLES.UNIVERSITY_ADMIN) {
      enforceResourceScope(actor, { universityId: targetUser.university_id });
    } else {
      enforceResourceScope(actor, { collegeId: targetUser.college_id });
    }
  }
  return targetCanonical;
}
