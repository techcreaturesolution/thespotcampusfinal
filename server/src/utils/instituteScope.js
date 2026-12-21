import { NotFoundError } from "../errors/customErrors.js";

/**
 * Canonical Institute Scope & Legacy Compatibility Helper (Step 3 Remediation)
 *
 * Canonical Step 3 identifier is `institute_id`.
 * Legacy `college_id` / `tpo_college_id` / `approved_colleges` / `job_college`
 * fallbacks are isolated here solely for backward compatibility with unmigrated records.
 */

function extractIdString(val) {
  if (!val) return null;
  if (typeof val === "string") {
    return /^[a-fA-F0-9]{24}$/.test(val.trim()) ? val.trim() : null;
  }
  if (typeof val === "object") {
    if (val._id && val._id !== val) {
      return extractIdString(val._id);
    }
    if (typeof val.toHexString === "function") {
      return val.toHexString();
    }
    const str = String(val);
    return /^[a-fA-F0-9]{24}$/.test(str) ? str : null;
  }
  return null;
}

export function resolveCanonicalStudentInstituteId(student) {
  if (!student) return null;
  return extractIdString(student.institute_id) || extractIdString(student.college_id) || null;
}

export function resolveCanonicalTpoInstituteId(tpo) {
  if (!tpo) return null;
  return extractIdString(tpo.institute_id) || extractIdString(tpo.tpo_college_id) || null;
}

export function doesJobMatchInstitute(job, instituteId) {
  if (!job || !instituteId) return false;
  const sid = String(instituteId);

  if (job.institute_id && String(job.institute_id) === sid) {
    return true;
  }
  if (
    Array.isArray(job.approved_colleges) &&
    job.approved_colleges.some((id) => String(id) === sid)
  ) {
    return true;
  }
  if (
    Array.isArray(job.job_college) &&
    job.job_college.some((entry) => String(entry?.job_college_id || "") === sid)
  ) {
    return true;
  }
  return false;
}

export function hasJobInstituteScope(job) {
  if (!job) return false;
  return (
    Boolean(job.institute_id) ||
    (Array.isArray(job.approved_colleges) && job.approved_colleges.length > 0) ||
    (Array.isArray(job.job_college) && job.job_college.length > 0)
  );
}

export function assertStudentInJobInstituteScope(job, student) {
  const studentInstituteId = resolveCanonicalStudentInstituteId(student);
  if (studentInstituteId && hasJobInstituteScope(job) && !doesJobMatchInstitute(job, studentInstituteId)) {
    throw new NotFoundError("Opportunity not found");
  }
  return studentInstituteId;
}

export function resolveUserInstituteId(user, canonicalRole, scope = {}) {
  if (!user) return null;
  if (canonicalRole === "Super Admin") return null;
  if (canonicalRole === "Student") return resolveCanonicalStudentInstituteId(user);
  if (canonicalRole === "College Admin") {
    return user._id ? String(user._id) : null;
  }
  if (canonicalRole === "TPO / Placement Officer") {
    return resolveCanonicalTpoInstituteId(user);
  }
  if (canonicalRole === "University Admin") {
    return null;
  }
  if (scope?.collegeId) return String(scope.collegeId);
  if (user.institute_id) {
    return typeof user.institute_id === "object" && user.institute_id._id
      ? String(user.institute_id._id)
      : String(user.institute_id);
  }
  if (user.college_id) {
    return typeof user.college_id === "object" && user.college_id._id
      ? String(user.college_id._id)
      : String(user.college_id);
  }
  return null;
}

export function resolveUserUniversityId(user, canonicalRole, scope = {}) {
  if (!user) return null;
  if (canonicalRole === "University Admin") {
    return user._id ? String(user._id) : null;
  }
  if (canonicalRole === "College Admin" && user.college_university_id) {
    return typeof user.college_university_id === "object" && user.college_university_id._id
      ? String(user.college_university_id._id)
      : String(user.college_university_id);
  }
  if (canonicalRole === "Student" && user.university_id) {
    return typeof user.university_id === "object" && user.university_id._id
      ? String(user.university_id._id)
      : String(user.university_id);
  }
  if (scope?.universityId) return String(scope.universityId);
  if (user.university_id) {
    return typeof user.university_id === "object" && user.university_id._id
      ? String(user.university_id._id)
      : String(user.university_id);
  }
  return null;
}
