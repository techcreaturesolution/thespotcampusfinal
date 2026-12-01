import mongoose from "mongoose";
import tbl_student from "../student/student.model.js";
import StudentSkill from "../skills/studentSkill.model.js";
import Certification from "../certifications/certification.model.js";
import { resolveCanonicalStudentInstituteId } from "../../utils/instituteScope.js";
import { BadRequestError, NotFoundError } from "../../errors/customErrors.js";

const RESOLVED_BACKLOG_STATUSES = new Set(["CLEARED", "PASSED", "RESOLVED"]);
const ACTIVE_BACKLOG_STATUSES = new Set(["ACTIVE", "PENDING", "UNRESOLVED", "OPEN", "FAILED"]);
const NON_BACKLOG_STATUSES = new Set(["NO_BACKLOG", "NONE"]);

/**
 * Authoritative active-backlog counter for structured backlog records.
 * Excludes CLEARED/PASSED/RESOLVED records; returns null if any record has missing/unknown status.
 */
export function countActiveBacklogRecords(records) {
  if (!Array.isArray(records)) return null;
  const keyedStates = new Map();
  let anonymousActiveCount = 0;

  for (const record of records) {
    if (!record || typeof record !== "object") {
      return null;
    }
    if (record.is_backlog === false || record.had_backlog === false) {
      continue;
    }

    let isActive = null;
    if (record.cleared === true || record.is_cleared === true) {
      isActive = false;
    } else if (record.cleared === false || record.is_cleared === false) {
      isActive = true;
    } else {
      const rawStatus = record.status !== undefined ? String(record.status).trim().toUpperCase() : "";
      if (!rawStatus) {
        return null;
      }
      if (NON_BACKLOG_STATUSES.has(rawStatus) || RESOLVED_BACKLOG_STATUSES.has(rawStatus)) {
        isActive = false;
      } else if (ACTIVE_BACKLOG_STATUSES.has(rawStatus)) {
        isActive = true;
      } else {
        return null;
      }
    }

    const rawKey = record.backlog_id ?? record.subject_id ?? record.subject_code ?? record.subject;
    if (rawKey !== undefined && rawKey !== null && String(rawKey).trim() !== "") {
      keyedStates.set(String(rawKey).trim().toUpperCase(), isActive);
    } else if (isActive) {
      anonymousActiveCount += 1;
    }
  }

  let keyedActiveCount = 0;
  for (const active of keyedStates.values()) {
    if (active) keyedActiveCount += 1;
  }
  return keyedActiveCount + anonymousActiveCount;
}

/**
 * Authoritative historical-backlog counter for structured backlog records.
 * Counts both active and cleared historical backlog events, deduplicated by subject/backlog key
 * so reattempts for the same subject count once. Excludes non-backlog subjects and returns null on malformed records.
 */
export function countHistoricalBacklogRecords(records) {
  if (!Array.isArray(records)) return null;
  const seenKeys = new Set();
  let anonymousCount = 0;

  for (const record of records) {
    if (!record || typeof record !== "object") {
      return null;
    }
    if (record.is_backlog === false || record.had_backlog === false) {
      continue;
    }
    const rawStatus = record.status !== undefined ? String(record.status).trim().toUpperCase() : "";
    const hasClearedFlag = typeof record.cleared === "boolean" || typeof record.is_cleared === "boolean";

    if (!rawStatus && !hasClearedFlag) {
      return null;
    }
    if (NON_BACKLOG_STATUSES.has(rawStatus)) {
      continue;
    }
    if (
      rawStatus &&
      !ACTIVE_BACKLOG_STATUSES.has(rawStatus) &&
      !RESOLVED_BACKLOG_STATUSES.has(rawStatus)
    ) {
      return null;
    }

    const rawKey = record.backlog_id ?? record.subject_id ?? record.subject_code ?? record.subject;
    if (rawKey !== undefined && rawKey !== null && String(rawKey).trim() !== "") {
      seenKeys.add(String(rawKey).trim().toUpperCase());
    } else {
      anonymousCount += 1;
    }
  }

  return seenKeys.size + anonymousCount;
}

function parseStrictNonNegativeInt(raw) {
  if (raw === undefined || raw === null || typeof raw === "boolean" || Array.isArray(raw)) {
    return null;
  }
  const str = String(raw).trim();
  if (!str) return null;
  const parsed = Number(str);
  if (!Number.isInteger(parsed) || parsed < 0) {
    return null;
  }
  return parsed;
}

/**
 * Authoritative active-backlog resolver for a student record.
 * Precedence:
 *  1. Structured backlog records (excludes cleared/passed/resolved)
 *  2. Explicit active_backlogs field
 *  3. Canonical student_total_backlog field
 * Returns null for missing, malformed, negative, or non-integer values.
 */
export function resolveActiveBacklogCount(student) {
  if (!student || typeof student !== "object") return null;

  const records = student.backlog_records ?? student.backlogs;
  if (records !== undefined && records !== null) {
    return countActiveBacklogRecords(records);
  }

  if (student.active_backlogs !== undefined && student.active_backlogs !== null) {
    return parseStrictNonNegativeInt(student.active_backlogs);
  }

  return parseStrictNonNegativeInt(student.student_total_backlog);
}

/**
 * Authoritative historical-backlog resolver for a student record.
 * Distinct from active backlogs: includes cleared historical backlogs and never falls back to active_backlogs.
 */
export function resolveHistoricalBacklogCount(student) {
  if (!student || typeof student !== "object") return null;

  const records = student.backlog_records ?? student.backlogs;
  if (records !== undefined && records !== null) {
    return countHistoricalBacklogRecords(records);
  }

  const explicitHistorical = student.historical_backlogs ?? student.total_historical_backlogs;
  if (explicitHistorical !== undefined && explicitHistorical !== null) {
    return parseStrictNonNegativeInt(explicitHistorical);
  }

  if (student.active_backlogs !== undefined && student.active_backlogs !== null) {
    return null;
  }

  return parseStrictNonNegativeInt(student.student_total_backlog);
}

/**
 * S4-01 — Normalized Student Eligibility Context Builder
 * Separates DB access from rule evaluation and strips sensitive PII.
 */
export function buildStudentEligibilityContextFromData({
  student,
  studentSkills = [],
  studentCertifications = [],
} = {}) {
  if (!student) {
    throw new NotFoundError("Student not found");
  }

  const canonicalInstituteId = resolveCanonicalStudentInstituteId(student);

  const parsedSkills = new Set();
  const parsedSkillIds = new Set();
  if (Array.isArray(studentSkills)) {
    for (const entry of studentSkills) {
      const skillId = entry?.skill_id?._id
        ? String(entry.skill_id._id)
        : entry?.skill_id && typeof entry.skill_id === "string"
          ? entry.skill_id.trim()
          : entry?.skill_id && typeof entry.skill_id === "object" && !entry.skill_id.skill_name && !entry.skill_id.name
            ? String(entry.skill_id)
            : null;
      if (skillId) {
        parsedSkillIds.add(skillId);
      }
      const label = entry?.skill_id?.skill_name || entry?.skill_id?.name || entry?.skill_name;
      if (typeof label === "string" && label.trim()) {
        parsedSkills.add(label.trim());
      }
    }
  }
  if (typeof student.student_skills === "string" && student.student_skills.trim()) {
    for (const token of student.student_skills.split(",")) {
      if (token.trim()) parsedSkills.add(token.trim());
    }
  }

  const backlogTotal = parseStrictNonNegativeInt(student.student_total_backlog);
  const activeBacklogs = resolveActiveBacklogCount(student);
  const historicalBacklogs = resolveHistoricalBacklogCount(student);

  const branchId = student.branch_id?._id
    ? String(student.branch_id._id)
    : student.branch_id
      ? String(student.branch_id)
      : null;
  const branchName = student.branch_id?.branch_name || null;

  const departmentId = student.department_id?._id
    ? String(student.department_id._id)
    : student.department_id
      ? String(student.department_id)
      : branchId;
  const departmentName =
    student.department_id?.department_name ||
    student.department_id?.branch_name ||
    branchName ||
    null;

  const degreeId = student.degree_id?._id
    ? String(student.degree_id._id)
    : student.degree_id
      ? String(student.degree_id)
      : null;
  const degreeName = student.degree_id?.degree_name || null;

  const courseId = student.course_id?._id
    ? String(student.course_id._id)
    : student.course_id
      ? String(student.course_id)
      : degreeId;
  const courseName =
    student.course_id?.course_name ||
    student.course_id?.degree_name ||
    degreeName ||
    null;

  const normalizedCerts = [];
  if (Array.isArray(studentCertifications)) {
    for (const cert of studentCertifications) {
      if (!cert || typeof cert !== "object" || cert.is_deleted === true) continue;
      const title = String(cert.title || "").trim();
      if (!title) continue;
      const issuer = String(cert.issuing_organization || "").trim();
      normalizedCerts.push({
        id: cert._id ? String(cert._id) : null,
        studentId: cert.student_id ? String(cert.student_id) : null,
        title,
        normalizedTitle: String(cert.normalized_title || title).trim().toLowerCase(),
        issuer,
        normalizedIssuer: String(cert.normalized_issuer || issuer).trim().toLowerCase(),
        status: cert.status || "Active",
        expiryDate: cert.expiry_date || null,
        doesNotExpire: cert.does_not_expire === true,
      });
    }
  }

  return {
    studentId: student._id ? String(student._id) : null,
    institute: {
      id: canonicalInstituteId,
    },
    program: {
      id: degreeId,
      name: degreeName,
    },
    course: {
      id: courseId,
      name: courseName,
    },
    branch: {
      id: branchId,
      name: branchName,
    },
    department: {
      id: departmentId,
      name: departmentName,
    },
    graduation: {
      expectedYear:
        student.expected_graduation_year !== undefined && student.expected_graduation_year !== null
          ? Number(student.expected_graduation_year)
          : null,
      admissionYear:
        student.admission_year !== undefined && student.admission_year !== null
          ? Number(student.admission_year)
          : null,
    },
    batch: {
      value:
        student.academic_batch !== undefined &&
        student.academic_batch !== null &&
        String(student.academic_batch).trim() !== ""
          ? String(student.academic_batch).trim()
          : null,
    },
    academic: {
      cgpa:
        student.cgpa !== undefined &&
          student.cgpa !== null &&
          String(student.cgpa).trim() !== "" &&
          Number.isFinite(Number(student.cgpa))
          ? Number(student.cgpa)
          : null,
      percentage:
        student.percentage !== undefined &&
          student.percentage !== null &&
          String(student.percentage).trim() !== "" &&
          Number.isFinite(Number(student.percentage))
          ? Number(student.percentage)
          : null,
      currentSemester: student.student_current_sem || null,
      academicStatus: student.academic_status || null,
    },
    backlog: {
      active: activeBacklogs,
      historical: historicalBacklogs,
      total: backlogTotal ?? activeBacklogs,
    },
    skills: [...parsedSkills],
    skillIds: [...parsedSkillIds],
    certifications: normalizedCerts,
  };
}

/**
 * Loads canonical student + skills + certifications in parallel with minimal projection (no N+1 queries).
 */
export async function loadStudentEligibilityContext(studentId) {
  if (!studentId || !mongoose.Types.ObjectId.isValid(studentId)) {
    throw new BadRequestError("Invalid student ID");
  }

  const [student, studentSkills, studentCertifications] = await Promise.all([
    tbl_student
      .findById(studentId)
      .select(
        "_id institute_id college_id degree_id branch_id cgpa percentage academic_batch admission_year expected_graduation_year student_total_backlog student_current_sem academic_status student_skills is_deleted",
      )
      .populate("degree_id", "degree_name")
      .populate("branch_id", "branch_name")
      .lean(),
    StudentSkill.find({ student_id: studentId, is_deleted: { $ne: true } })
      .select("skill_id")
      .populate("skill_id", "skill_name name")
      .lean(),
    Certification.find({ student_id: studentId, is_deleted: { $ne: true } })
      .select(
        "_id student_id title normalized_title issuing_organization normalized_issuer status expiry_date does_not_expire",
      )
      .lean(),
  ]);

  if (!student || student.is_deleted) {
    throw new NotFoundError("Student not found");
  }

  return buildStudentEligibilityContextFromData({
    student,
    studentSkills,
    studentCertifications,
  });
}

/**
 * Batch-loads canonical student + skills + certifications in 3 parallel queries (zero N+1).
 */
export async function loadBatchStudentEligibilityContexts({ studentIds = null, instituteId = null } = {}) {
  const query = { is_deleted: { $ne: true } };
  if (Array.isArray(studentIds) && studentIds.length > 0) {
    const validIds = studentIds.filter((id) => mongoose.Types.ObjectId.isValid(id));
    if (validIds.length === 0) return [];
    query._id = { $in: validIds };
  }
  if (instituteId) {
    query.institute_id = instituteId;
  }

  const students = await tbl_student
    .find(query)
    .select(
      "_id institute_id college_id degree_id branch_id cgpa percentage academic_batch admission_year expected_graduation_year student_total_backlog student_current_sem academic_status student_skills is_deleted",
    )
    .populate("degree_id", "degree_name")
    .populate("branch_id", "branch_name")
    .lean();

  if (!students.length) return [];

  const loadedIds = students.map((s) => s._id);
  const [allSkills, allCerts] = await Promise.all([
    StudentSkill.find({ student_id: { $in: loadedIds }, is_deleted: { $ne: true } })
      .select("student_id skill_id")
      .populate("skill_id", "skill_name name")
      .lean(),
    Certification.find({ student_id: { $in: loadedIds }, is_deleted: { $ne: true } })
      .select(
        "_id student_id title normalized_title issuing_organization normalized_issuer status expiry_date does_not_expire",
      )
      .lean(),
  ]);

  const skillsByStudent = new Map();
  for (const sk of allSkills) {
    const key = String(sk.student_id);
    if (!skillsByStudent.has(key)) skillsByStudent.set(key, []);
    skillsByStudent.get(key).push(sk);
  }

  const certsByStudent = new Map();
  for (const cert of allCerts) {
    const key = String(cert.student_id);
    if (!certsByStudent.has(key)) certsByStudent.set(key, []);
    certsByStudent.get(key).push(cert);
  }

  return students.map((student) => {
    const key = String(student._id);
    return buildStudentEligibilityContextFromData({
      student,
      studentSkills: skillsByStudent.get(key) || [],
      studentCertifications: certsByStudent.get(key) || [],
    });
  });
}
