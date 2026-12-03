import mongoose from "mongoose";
import tbl_student from "../student/student.model.js";
import tbl_branch from "../branch/branch.model.js";
import tbl_company from "../company/company.model.js";
import tbl_offer from "../offer/offer.model.js";
import tbl_joining_status from "../offer/joiningStatus.model.js";
import tbl_placement_record from "../offer/placementRecord.model.js";
import { toObjectId } from "../exam/aptitude.service.js";
import {
  ACADEMIC_STATUS,
  DREAM_COMPANY_CLASSIFICATION,
  JOINING_STATUS,
  OFFER_STATUS,
  PLACEMENT_RECORD_STATUS,
  PLACEMENT_TYPE,
  PLACEMENT_VERIFICATION_STATUS,
  STATUS,
} from "../../utils/constants.js";
import {
  authorizeAnalyticsActor,
  escapeCsvCell,
  httpError,
  isModelActive,
  parseOptionalDate,
  resolveQuery,
} from "./placementAnalytics.service.js";

function isAggregateActive(model) {
  return (
    mongoose.connection.readyState === 1 ||
    model.aggregate !== mongoose.Model.aggregate
  );
}

function parseUniqueFilters(filters = {}) {
  const startDate = parseOptionalDate(filters.start_date || filters.fromDate, "start_date");
  const endDate = parseOptionalDate(filters.end_date || filters.toDate, "end_date");
  if (startDate && endDate && endDate.getTime() < startDate.getTime()) {
    throw httpError(400, "end_date cannot precede start_date");
  }

  let placementType = null;
  const rawType = filters.placement_type || filters.placementType;
  if (rawType) {
    const upper = String(rawType).trim().toUpperCase();
    if (!Object.values(PLACEMENT_TYPE).includes(upper)) {
      throw httpError(400, `Invalid placement_type: ${rawType}`);
    }
    placementType = upper;
  }

  let dreamType = null;
  const rawDream = filters.dream_classification || filters.dream_company_type;
  if (rawDream) {
    const upper = String(rawDream).trim().toUpperCase();
    if (!Object.values(DREAM_COMPANY_CLASSIFICATION).includes(upper)) {
      throw httpError(400, `Invalid dream_classification: ${rawDream}`);
    }
    dreamType = upper;
  }

  let verificationFilter = null;
  const rawVer = filters.verification_status || filters.verificationStatus;
  if (rawVer) {
    const upper = String(rawVer).trim().toUpperCase();
    if (!Object.values(PLACEMENT_VERIFICATION_STATUS).includes(upper)) {
      throw httpError(400, `Invalid verification_status: ${rawVer}`);
    }
    verificationFilter = upper;
  }

  return {
    academicYear: filters.academic_year || filters.academicYear || null,
    batchVal:
      filters.batch_id || filters.batch || filters.academic_batch || null,
    departmentId:
      filters.department_id || filters.departmentId || filters.branch_id
        ? toObjectId(
            filters.department_id || filters.departmentId || filters.branch_id,
            "department_id",
          )
        : null,
    courseId:
      filters.course_id || filters.degree_id || filters.program_id
        ? toObjectId(
            filters.course_id || filters.degree_id || filters.program_id,
            "course_id",
          )
        : null,
    companyId:
      filters.company_id || filters.companyId
        ? toObjectId(filters.company_id || filters.companyId, "company_id")
        : null,
    driveId:
      filters.placement_drive_id || filters.driveId
        ? toObjectId(filters.placement_drive_id || filters.driveId, "placement_drive_id")
        : null,
    jobId:
      filters.job_id || filters.jobId
        ? toObjectId(filters.job_id || filters.jobId, "job_id")
        : null,
    placementType,
    dreamType,
    verificationFilter,
    startDate,
    endDate,
  };
}

/**
 * S9-05 — Unique Students Placed
 * Uses exact S9-01 numerator semantics:
 *   Eligible active students in tbl_student
 *   intersected with
 *   CONFIRMED, non-revoked/non-rejected tbl_placement_record grouped by DISTINCT student_id.
 */
export async function getUniqueStudentsPlaced(filters = {}, actor = {}) {
  const instituteId = await authorizeAnalyticsActor(actor, filters);
  const parsed = parseUniqueFilters(filters);

  // 1. Eligible students in scope (matching S9-01)
  const studentFilter = {
    institute_id: instituteId,
    academic_status: ACADEMIC_STATUS.ACTIVE,
    student_status: STATUS.ACTIVE,
  };
  if (parsed.academicYear) studentFilter.academic_year = String(parsed.academicYear).trim();
  if (parsed.batchVal) studentFilter.academic_batch = String(parsed.batchVal).trim();
  if (parsed.departmentId) studentFilter.branch_id = parsed.departmentId;
  if (parsed.courseId) studentFilter.degree_id = parsed.courseId;

  const eligibleStudents = isModelActive(tbl_student, "find")
    ? await resolveQuery(tbl_student.find(studentFilter))
    : [];
  const studentMap = new Map(eligibleStudents.map((s) => [String(s._id), s]));
  const eligibleStudentIds = new Set(studentMap.keys());

  // 2. Authoritative Placement Records matching S9-01 / S8-10 rules
  const placementFilter = {
    institute_id: instituteId,
    placement_status: PLACEMENT_RECORD_STATUS.CONFIRMED,
    verification_status: {
      $nin: [PLACEMENT_VERIFICATION_STATUS.REVOKED, PLACEMENT_VERIFICATION_STATUS.REJECTED],
    },
  };
  if (parsed.verificationFilter) {
    placementFilter.verification_status = parsed.verificationFilter;
  }
  if (parsed.companyId) placementFilter.company_id = parsed.companyId;
  if (parsed.driveId) placementFilter.placement_drive_id = parsed.driveId;
  if (parsed.jobId) placementFilter.job_id = parsed.jobId;
  if (parsed.placementType) placementFilter.placement_type = parsed.placementType;
  if (parsed.dreamType) placementFilter.dream_company_type = parsed.dreamType;
  if (parsed.startDate || parsed.endDate) {
    placementFilter.placement_date = {};
    if (parsed.startDate) placementFilter.placement_date.$gte = parsed.startDate;
    if (parsed.endDate) placementFilter.placement_date.$lte = parsed.endDate;
  }

  // Prefer DB-level distinct aggregation when connected or explicitly mocked
  const dbDistinctIds = new Set();
  if (eligibleStudentIds.size > 0 && isAggregateActive(tbl_placement_record)) {
    const aggRows = await tbl_placement_record.aggregate([
      { $match: placementFilter },
      { $group: { _id: "$student_id" } },
    ]);
    for (const r of aggRows) {
      const sid = String(r._id);
      if (eligibleStudentIds.has(sid)) dbDistinctIds.add(sid);
    }
  }

  // Fetch matching placement records for breakdowns & offline fallback
  const placements =
    eligibleStudentIds.size > 0 && isModelActive(tbl_placement_record, "find")
      ? await resolveQuery(tbl_placement_record.find(placementFilter))
      : [];

  const distinctStudentIds = new Set(dbDistinctIds);
  const validPlacements = [];

  for (const p of placements) {
    if (p.placement_status !== PLACEMENT_RECORD_STATUS.CONFIRMED) continue;
    const vStatus =
      p.verification_status ||
      (p.verified
        ? PLACEMENT_VERIFICATION_STATUS.VERIFIED
        : PLACEMENT_VERIFICATION_STATUS.PENDING);
    if (
      [
        PLACEMENT_VERIFICATION_STATUS.REVOKED,
        PLACEMENT_VERIFICATION_STATUS.REJECTED,
      ].includes(vStatus)
    ) {
      continue;
    }
    if (parsed.verificationFilter && vStatus !== parsed.verificationFilter) continue;

    const sid = String(p.student_id);
    if (!eligibleStudentIds.has(sid)) continue;

    distinctStudentIds.add(sid);
    validPlacements.push(p);
  }

  // Lookup names for breakdowns
  const branches = isModelActive(tbl_branch, "find")
    ? await resolveQuery(tbl_branch.find({}))
    : [];
  const branchNameMap = new Map(
    branches.map((b) => [String(b._id), b.branch_name || String(b._id)]),
  );

  const companies = isModelActive(tbl_company, "find")
    ? await resolveQuery(tbl_company.find({}))
    : [];
  const companyNameMap = new Map(
    companies.map((c) => [String(c._id), c.display_name || c.company_name || String(c._id)]),
  );

  // Build breakdowns using DISTINCT student_id sets
  const deptSets = new Map();
  const companySets = new Map();
  const typeSets = new Map();
  const yearSets = new Map();

  for (const p of validPlacements) {
    const sid = String(p.student_id);
    const stu = studentMap.get(sid);

    const deptId = stu?.branch_id ? String(stu.branch_id) : "UNASSIGNED";
    if (!deptSets.has(deptId)) {
      deptSets.set(deptId, {
        department_id: deptId,
        department_name:
          branchNameMap.get(deptId) ||
          p.department_snapshot ||
          (deptId === "UNASSIGNED" ? "Unassigned" : deptId),
        _set: new Set(),
      });
    }
    deptSets.get(deptId)._set.add(sid);

    const compId = String(p.company_id);
    if (!companySets.has(compId)) {
      companySets.set(compId, {
        company_id: compId,
        company_name:
          companyNameMap.get(compId) || p.company_name_snapshot || compId,
        _set: new Set(),
      });
    }
    companySets.get(compId)._set.add(sid);

    const pType = String(p.placement_type || PLACEMENT_TYPE.FULL_TIME).toUpperCase();
    if (!typeSets.has(pType)) {
      typeSets.set(pType, { placement_type: pType, _set: new Set() });
    }
    typeSets.get(pType)._set.add(sid);

    const acadYear = stu?.academic_year || "Unknown";
    if (!yearSets.has(acadYear)) {
      yearSets.set(acadYear, { academic_year: acadYear, _set: new Set() });
    }
    yearSets.get(acadYear)._set.add(sid);
  }

  // Supporting metrics (kept clearly separate from uniqueStudentsPlaced)
  const offers = isModelActive(tbl_offer, "find")
    ? await resolveQuery(tbl_offer.find({ institute_id: instituteId }))
    : [];
  const acceptedStudents = new Set(
    offers
      .filter(
        (o) =>
          o.status === OFFER_STATUS.ACCEPTED &&
          eligibleStudentIds.has(String(o.student_id)),
      )
      .map((o) => String(o.student_id)),
  );

  const joining = isModelActive(tbl_joining_status, "find")
    ? await resolveQuery(tbl_joining_status.find({ institute_id: instituteId }))
    : [];
  const joinedStudents = new Set(
    joining
      .filter(
        (j) =>
          j.status === JOINING_STATUS.JOINED &&
          eligibleStudentIds.has(String(j.student_id)),
      )
      .map((j) => String(j.student_id)),
  );

  const uniqueStudentsPlaced = distinctStudentIds.size;
  const eligibleCount = eligibleStudentIds.size;
  const placementPercentage =
    eligibleCount === 0 ? 0 : Number(((uniqueStudentsPlaced / eligibleCount) * 100).toFixed(2));

  return {
    uniqueStudentsPlaced,
    eligibleStudents: eligibleCount,
    placementPercentage,
    supportingMetrics: {
      totalPlacementRecords: validPlacements.length,
      totalOffers: offers.length,
      studentsWithAcceptedOffers: acceptedStudents.size,
      studentsJoined: joinedStudents.size,
      verifiedPlacements: validPlacements.filter(
        (p) =>
          (p.verification_status ||
            (p.verified
              ? PLACEMENT_VERIFICATION_STATUS.VERIFIED
              : PLACEMENT_VERIFICATION_STATUS.PENDING)) ===
          PLACEMENT_VERIFICATION_STATUS.VERIFIED,
      ).length,
      pendingVerificationPlacements: validPlacements.filter(
        (p) =>
          (p.verification_status ||
            (p.verified
              ? PLACEMENT_VERIFICATION_STATUS.VERIFIED
              : PLACEMENT_VERIFICATION_STATUS.PENDING)) ===
          PLACEMENT_VERIFICATION_STATUS.PENDING,
      ).length,
    },
    filters: {
      academicYear: parsed.academicYear,
      batch: parsed.batchVal,
      departmentId: parsed.departmentId ? String(parsed.departmentId) : null,
      companyId: parsed.companyId ? String(parsed.companyId) : null,
      placementType: parsed.placementType,
    },
    breakdown: {
      byDepartment: Array.from(deptSets.values())
        .map((d) => ({
          department_id: d.department_id,
          department_name: d.department_name,
          unique_students_placed: d._set.size,
        }))
        .sort((a, b) => b.unique_students_placed - a.unique_students_placed),
      byCompany: Array.from(companySets.values())
        .map((c) => ({
          company_id: c.company_id,
          company_name: c.company_name,
          unique_students_placed: c._set.size,
        }))
        .sort((a, b) => b.unique_students_placed - a.unique_students_placed),
      byPlacementType: Array.from(typeSets.values()).map((t) => ({
        placement_type: t.placement_type,
        unique_students_placed: t._set.size,
      })),
      byAcademicYear: Array.from(yearSets.values())
        .map((y) => ({
          academic_year: y.academic_year,
          unique_students_placed: y._set.size,
        }))
        .sort((a, b) => String(a.academic_year).localeCompare(String(b.academic_year))),
    },
  };
}

export async function exportUniqueStudentsPlacedCsv(filters = {}, actor = {}) {
  const data = await getUniqueStudentsPlaced(filters, actor);
  const lines = ["Dimension,Name,Unique Students Placed"];
  lines.push(`OVERALL,Unique Students Placed,${data.uniqueStudentsPlaced}`);
  for (const d of data.breakdown.byDepartment) {
    lines.push(`DEPARTMENT,${escapeCsvCell(d.department_name)},${d.unique_students_placed}`);
  }
  for (const c of data.breakdown.byCompany) {
    lines.push(`COMPANY,${escapeCsvCell(c.company_name)},${c.unique_students_placed}`);
  }
  for (const y of data.breakdown.byAcademicYear) {
    lines.push(`ACADEMIC_YEAR,${escapeCsvCell(y.academic_year)},${y.unique_students_placed}`);
  }
  return lines.join("\n");
}
