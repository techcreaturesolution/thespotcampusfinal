import { NotFoundError } from "../errors/customErrors.js";

/**
 * Canonical Institute Scope & Legacy Compatibility Helper (Step 3 Remediation)
 *
 * Canonical Step 3 identifier is `institute_id`.
 * Legacy `college_id` / `tpo_college_id` / `approved_colleges` / `job_college`
 * fallbacks are isolated here solely for backward compatibility with unmigrated records.
 */

export function resolveCanonicalStudentInstituteId(student) {
  if (!student) return null;
  if (student.institute_id) {
    return typeof student.institute_id === "object" && student.institute_id._id
      ? String(student.institute_id._id)
      : String(student.institute_id);
  }
  if (student.college_id) {
    return typeof student.college_id === "object" && student.college_id._id
      ? String(student.college_id._id)
      : String(student.college_id);
  }
  return null;
}

export function resolveCanonicalTpoInstituteId(tpo) {
  if (!tpo) return null;
  if (tpo.institute_id) return String(tpo.institute_id);
  if (tpo.tpo_college_id) return String(tpo.tpo_college_id);
  return null;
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
