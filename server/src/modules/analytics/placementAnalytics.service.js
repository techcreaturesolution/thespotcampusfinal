import mongoose from "mongoose";
import tbl_student from "../student/student.model.js";
import tbl_branch from "../branch/branch.model.js";
import tbl_offer from "../offer/offer.model.js";
import tbl_joining_status from "../offer/joiningStatus.model.js";
import tbl_placement_record from "../offer/placementRecord.model.js";
import tbl_tpo from "../tpo/tpo.model.js";
import { resolveCanonicalTpoInstituteId } from "../../utils/instituteScope.js";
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

export function httpError(statusCode, message, code = null) {
  const err = new Error(message);
  err.statusCode = statusCode;
  if (code) err.code = code;
  return err;
}

export async function resolveQuery(queryResult) {
  if (!queryResult) return [];
  if (typeof queryResult.lean === "function") {
    return await queryResult.lean();
  }
  return await queryResult;
}

export async function authorizeAnalyticsActor(actor = {}, query = {}) {
  if (!actor || !actor.userId) {
    throw httpError(401, "Authentication required");
  }
  if (!["Admin", "TPO", "College"].includes(actor.role)) {
    throw httpError(403, "Unauthorized role for institutional placement analytics");
  }

  if (actor.role === "Admin") {
    const adminInst = query.institute_id || query.instituteId || actor.instituteId || null;
    if (!adminInst) {
      throw httpError(400, "institute_id is required for Admin analytics");
    }
    return toObjectId(adminInst, "institute_id");
  }

  if (actor.role === "TPO") {
    const tpo = await tbl_tpo.findById(actor.userId);
    const tpoInst = tpo ? resolveCanonicalTpoInstituteId(tpo) : actor.instituteId || null;
    if (!tpoInst) {
      throw httpError(403, "TPO institute scope is not configured");
    }
    const requestedInst = query.institute_id || query.instituteId;
    if (requestedInst && String(requestedInst) !== String(tpoInst)) {
      throw httpError(403, "Cross-institute placement analytics access denied");
    }
    return toObjectId(tpoInst, "institute_id");
  }

  // College role
  const collegeInst = actor.instituteId || actor.collegeId || actor.college_id || actor.userId;
  if (!collegeInst) {
    throw httpError(403, "College institute scope is not configured");
  }
  const requestedInst = query.institute_id || query.instituteId;
  if (requestedInst && String(requestedInst) !== String(collegeInst)) {
    throw httpError(403, "Cross-institute placement analytics access denied");
  }
  return toObjectId(collegeInst, "institute_id");
}

export function parseOptionalDate(raw, fieldName) {
  if (raw === undefined || raw === null || raw === "") return null;
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) {
    throw httpError(400, `Invalid date format for ${fieldName}`);
  }
  return d;
}

function buildEligibleStudentFilter(instituteId, filters = {}) {
  const filter = {
    institute_id: instituteId,
    academic_status: ACADEMIC_STATUS.ACTIVE,
    student_status: STATUS.ACTIVE,
  };

  if (filters.academic_year) {
    filter.academic_year = String(filters.academic_year).trim();
  }
  const batchVal = filters.batch_id || filters.batch || filters.academic_batch;
  if (batchVal) {
    filter.academic_batch = String(batchVal).trim();
  }
  const deptId = filters.department_id || filters.branch_id;
  if (deptId) {
    filter.branch_id = toObjectId(deptId, "department_id");
  }
  const courseId = filters.course_id || filters.degree_id || filters.program_id;
  if (courseId) {
    filter.degree_id = toObjectId(courseId, "course_id");
  }

  return filter;
}

function buildPlacementFilter(instituteId, filters = {}) {
  const filter = {
    institute_id: instituteId,
    placement_status: PLACEMENT_RECORD_STATUS.CONFIRMED,
    verification_status: {
      $nin: [PLACEMENT_VERIFICATION_STATUS.REVOKED, PLACEMENT_VERIFICATION_STATUS.REJECTED],
    },
  };

  if (filters.placement_drive_id) {
    filter.placement_drive_id = toObjectId(filters.placement_drive_id, "placement_drive_id");
  }
  if (filters.company_id) {
    filter.company_id = toObjectId(filters.company_id, "company_id");
  }
  if (filters.placement_type) {
    const pType = String(filters.placement_type).trim().toUpperCase();
    if (!Object.values(PLACEMENT_TYPE).includes(pType)) {
      throw httpError(400, `Invalid placement_type: ${filters.placement_type}`);
    }
    filter.placement_type = pType;
  }

  const startDate = parseOptionalDate(filters.start_date, "start_date");
  const endDate = parseOptionalDate(filters.end_date, "end_date");
  if (startDate && endDate && endDate.getTime() < startDate.getTime()) {
    throw httpError(400, "end_date cannot precede start_date");
  }
  if (startDate || endDate) {
    filter.placement_date = {};
    if (startDate) filter.placement_date.$gte = startDate;
    if (endDate) filter.placement_date.$lte = endDate;
  }

  return filter;
}

function isAggregateActive(model) {
  return (
    mongoose.connection.readyState === 1 ||
    model.aggregate !== mongoose.Model.aggregate
  );
}

/**
 * Authoritative S9-01 Placement Percentage calculation.
 * Source of truth:
 * - Denominator: distinct placement-eligible active students in tbl_student for the institute.
 * - Numerator: distinct student_ids with CONFIRMED (non-revoked/non-cancelled) tbl_placement_record
 *   intersected with the eligible student population.
 */
export async function getPlacementPercentage(filters = {}, actor = {}) {
  const instituteId = await authorizeAnalyticsActor(actor, filters);
  const studentFilter = buildEligibleStudentFilter(instituteId, filters);
  const placementFilter = buildPlacementFilter(instituteId, filters);

  let eligibleStudentIds;
  if (isAggregateActive(tbl_student)) {
    const rows = await tbl_student.aggregate([
      { $match: studentFilter },
      { $group: { _id: "$_id" } },
    ]);
    eligibleStudentIds = new Set(rows.map((r) => String(r._id)));
  } else {
    const students = await resolveQuery(tbl_student.find(studentFilter));
    eligibleStudentIds = new Set(students.map((s) => String(s._id)));
  }

  const eligibleCount = eligibleStudentIds.size;

  let placedStudentIds = new Set();
  if (eligibleCount > 0) {
    if (isAggregateActive(tbl_placement_record)) {
      const rows = await tbl_placement_record.aggregate([
        { $match: placementFilter },
        { $group: { _id: "$student_id" } },
      ]);
      for (const r of rows) {
        const sid = String(r._id);
        if (eligibleStudentIds.has(sid)) placedStudentIds.add(sid);
      }
    } else {
      const placements = await resolveQuery(tbl_placement_record.find(placementFilter));
      for (const p of placements) {
        if (p.placement_status !== PLACEMENT_RECORD_STATUS.CONFIRMED) continue;
        if (
          [
            PLACEMENT_VERIFICATION_STATUS.REVOKED,
            PLACEMENT_VERIFICATION_STATUS.REJECTED,
          ].includes(p.verification_status)
        ) {
          continue;
        }
        const sid = String(p.student_id);
        if (eligibleStudentIds.has(sid)) placedStudentIds.add(sid);
      }
    }
  }

  const placedCount = placedStudentIds.size;
  const notPlacedCount = Math.max(0, eligibleCount - placedCount);
  const rawPct = eligibleCount === 0 ? 0 : (placedCount / eligibleCount) * 100;
  const placementPercentage = Number(rawPct.toFixed(2));

  return {
    placement_percentage: placementPercentage,
    formatted_percentage: `${placementPercentage.toFixed(2)}%`,
    placed_students: placedCount,
    eligible_students: eligibleCount,
    not_placed_students: notPlacedCount,
    has_data: eligibleCount > 0,
    reporting_period: {
      academic_year: filters.academic_year || null,
      batch: filters.batch_id || filters.batch || filters.academic_batch || null,
      start_date: filters.start_date || null,
      end_date: filters.end_date || null,
    },
    filters: {
      institute_id: String(instituteId),
      department_id: filters.department_id || filters.branch_id || null,
      course_id: filters.course_id || filters.degree_id || filters.program_id || null,
      placement_drive_id: filters.placement_drive_id || null,
      company_id: filters.company_id || null,
      placement_type: filters.placement_type || null,
    },
    source_of_truth: {
      numerator: "tbl_placement_record (distinct student_id, placement_status=CONFIRMED)",
      denominator: "tbl_student (distinct _id, academic_status=ACTIVE, student_status=ACTIVE)",
    },
    _sets: {
      eligibleStudentIds,
      placedStudentIds,
    },
  };
}

export async function getPlacementPercentageDrilldown(filters = {}, actor = {}) {
  const analytics = await getPlacementPercentage(filters, actor);
  const { eligibleStudentIds, placedStudentIds } = analytics._sets;
  const placedIds = Array.from(placedStudentIds);
  const notPlacedIds = Array.from(eligibleStudentIds).filter((id) => !placedStudentIds.has(id));

  return {
    summary: {
      placement_percentage: analytics.placement_percentage,
      placed_students: analytics.placed_students,
      eligible_students: analytics.eligible_students,
      not_placed_students: analytics.not_placed_students,
    },
    placed_student_ids: placedIds,
    not_placed_student_ids: notPlacedIds,
  };
}

export function isModelActive(model, method = "find") {
  return mongoose.connection.readyState === 1 || model[method] !== mongoose.Model[method];
}

function createEmptyDeptBucket(deptId, deptName = "Unassigned") {
  return {
    department_id: deptId,
    department_name: deptName,
    total_students: 0,
    eligible_students: 0,
    not_eligible_students: 0,
    placed_students: 0,
    not_placed_students: 0,
    placement_percentage: 0,
    students_with_offers: 0,
    total_offers: 0,
    accepted_offers: 0,
    declined_offers: 0,
    pending_offers: 0,
    joined_students: 0,
    not_joined_students: 0,
    joining_pending: 0,
    verified_placements: 0,
    pending_verification: 0,
    requires_correction: 0,
    dream_placements: 0,
    super_dream_placements: 0,
    normal_placements: 0,
    average_package: null,
    highest_package: null,
    lowest_package: null,
    _eligibleSet: new Set(),
    _placedSet: new Set(),
    _offerStudentSet: new Set(),
    _joinedSet: new Set(),
    _notJoinedSet: new Set(),
    _joiningPendingSet: new Set(),
    _packages: [],
  };
}

export async function getDepartmentWiseReport(filters = {}, actor = {}) {
  const instituteId = await authorizeAnalyticsActor(actor, filters);

  const studentBaseFilter = { institute_id: instituteId };
  if (filters.academic_year) studentBaseFilter.academic_year = String(filters.academic_year).trim();
  const batchVal = filters.batch_id || filters.batch || filters.academic_batch;
  if (batchVal) studentBaseFilter.academic_batch = String(batchVal).trim();
  const deptFilterId = filters.department_id || filters.branch_id;
  if (deptFilterId) studentBaseFilter.branch_id = toObjectId(deptFilterId, "department_id");
  const courseFilterId = filters.course_id || filters.degree_id || filters.program_id;
  if (courseFilterId) studentBaseFilter.degree_id = toObjectId(courseFilterId, "course_id");

  const students = await resolveQuery(tbl_student.find(studentBaseFilter));
  const branchMap = new Map();
  if (isModelActive(tbl_branch, "find")) {
    const branches = await resolveQuery(tbl_branch.find({}));
    for (const b of branches) {
      branchMap.set(String(b._id), b.branch_name || b.name || String(b._id));
    }
  }

  const buckets = new Map();
  const studentDeptMap = new Map();

  function getOrCreateBucket(deptId, fallbackName) {
    const key = deptId ? String(deptId) : "UNASSIGNED";
    if (!buckets.has(key)) {
      const resolvedName =
        branchMap.get(key) || fallbackName || (key === "UNASSIGNED" ? "Unassigned" : key);
      buckets.set(key, createEmptyDeptBucket(key, resolvedName));
    }
    return buckets.get(key);
  }

  for (const s of students) {
    const deptKey = s.branch_id ? String(s.branch_id) : "UNASSIGNED";
    const bucket = getOrCreateBucket(deptKey, s.department_name || s.department || "");
    bucket.total_students += 1;
    const isEligible =
      s.academic_status === ACADEMIC_STATUS.ACTIVE && s.student_status === STATUS.ACTIVE;
    if (isEligible) {
      bucket._eligibleSet.add(String(s._id));
      studentDeptMap.set(String(s._id), deptKey);
    } else {
      bucket.not_eligible_students += 1;
    }
  }

  // Authoritative Placements matching S9-01 rules
  const placementBaseFilter = { institute_id: instituteId };
  if (filters.placement_drive_id) {
    placementBaseFilter.placement_drive_id = toObjectId(
      filters.placement_drive_id,
      "placement_drive_id",
    );
  }
  if (filters.company_id) {
    placementBaseFilter.company_id = toObjectId(filters.company_id, "company_id");
  }
  if (filters.placement_type) {
    const pType = String(filters.placement_type).trim().toUpperCase();
    if (!Object.values(PLACEMENT_TYPE).includes(pType)) {
      throw httpError(400, `Invalid placement_type: ${filters.placement_type}`);
    }
    placementBaseFilter.placement_type = pType;
  }
  const startDate = parseOptionalDate(filters.start_date, "start_date");
  const endDate = parseOptionalDate(filters.end_date, "end_date");
  if (startDate && endDate && endDate.getTime() < startDate.getTime()) {
    throw httpError(400, "end_date cannot precede start_date");
  }
  if (startDate || endDate) {
    placementBaseFilter.placement_date = {};
    if (startDate) placementBaseFilter.placement_date.$gte = startDate;
    if (endDate) placementBaseFilter.placement_date.$lte = endDate;
  }

  const placements = isModelActive(tbl_placement_record, "find")
    ? await resolveQuery(tbl_placement_record.find(placementBaseFilter))
    : [];

  for (const p of placements) {
    const sid = String(p.student_id);
    const deptKey = studentDeptMap.get(sid);
    if (!deptKey) continue; // Not in eligible student filter scope
    const bucket = buckets.get(deptKey);
    if (!bucket) continue;

    if (
      [PLACEMENT_RECORD_STATUS.CANCELLED, PLACEMENT_RECORD_STATUS.REVOKED].includes(
        p.placement_status,
      )
    ) {
      continue;
    }

    const vStatus =
      p.verification_status || (p.verified ? PLACEMENT_VERIFICATION_STATUS.VERIFIED : PLACEMENT_VERIFICATION_STATUS.PENDING);
    if (vStatus === PLACEMENT_VERIFICATION_STATUS.VERIFIED) bucket.verified_placements += 1;
    else if (vStatus === PLACEMENT_VERIFICATION_STATUS.REQUIRES_CORRECTION) {
      bucket.requires_correction += 1;
    } else if (vStatus === PLACEMENT_VERIFICATION_STATUS.PENDING) {
      bucket.pending_verification += 1;
    }

    const isConfirmed =
      p.placement_status === PLACEMENT_RECORD_STATUS.CONFIRMED &&
      ![PLACEMENT_VERIFICATION_STATUS.REVOKED, PLACEMENT_VERIFICATION_STATUS.REJECTED].includes(
        vStatus,
      );

    if (isConfirmed) {
      bucket._placedSet.add(sid);
      const cls = p.dream_company_type || DREAM_COMPANY_CLASSIFICATION.NORMAL;
      if (cls === DREAM_COMPANY_CLASSIFICATION.SUPER_DREAM) bucket.super_dream_placements += 1;
      else if (cls === DREAM_COMPANY_CLASSIFICATION.DREAM_COMPANY) bucket.dream_placements += 1;
      else bucket.normal_placements += 1;

      const ctc = Number(p?.package_snapshot?.total_ctc || 0);
      if (ctc > 0) bucket._packages.push(ctc);
    }
  }

  // Offers & Joining metrics (kept strictly separate from student placement count)
  const offerFilter = { institute_id: instituteId };
  if (filters.placement_drive_id) {
    offerFilter.placement_drive_id = toObjectId(filters.placement_drive_id, "placement_drive_id");
  }
  if (filters.company_id) {
    offerFilter.company_id = toObjectId(filters.company_id, "company_id");
  }
  const offers = isModelActive(tbl_offer, "find")
    ? await resolveQuery(tbl_offer.find(offerFilter))
    : [];

  for (const o of offers) {
    const sid = String(o.student_id);
    const deptKey = studentDeptMap.get(sid);
    if (!deptKey) continue;
    const bucket = buckets.get(deptKey);
    if (!bucket) continue;

    bucket.total_offers += 1;
    bucket._offerStudentSet.add(sid);
    if (o.status === OFFER_STATUS.ACCEPTED) bucket.accepted_offers += 1;
    else if (o.status === OFFER_STATUS.DECLINED) bucket.declined_offers += 1;
    else if (o.status === OFFER_STATUS.SENT) bucket.pending_offers += 1;
  }

  const joiningRecords = isModelActive(tbl_joining_status, "find")
    ? await resolveQuery(tbl_joining_status.find({ institute_id: instituteId }))
    : [];
  for (const j of joiningRecords) {
    const sid = String(j.student_id);
    const deptKey = studentDeptMap.get(sid);
    if (!deptKey) continue;
    const bucket = buckets.get(deptKey);
    if (!bucket) continue;

    if (j.status === JOINING_STATUS.JOINED) bucket._joinedSet.add(sid);
    else if (j.status === JOINING_STATUS.NOT_JOINED) bucket._notJoinedSet.add(sid);
    else if (
      [JOINING_STATUS.NOT_STARTED, JOINING_STATUS.EXPECTED, JOINING_STATUS.DEFERRED].includes(
        j.status,
      )
    ) {
      bucket._joiningPendingSet.add(sid);
    }
  }

  const allPackages = [];
  const departments = Array.from(buckets.values()).map((b) => {
    const eligibleCount = b._eligibleSet.size;
    const placedCount = b._placedSet.size;
    const pct = eligibleCount === 0 ? 0 : Number(((placedCount / eligibleCount) * 100).toFixed(2));
    const pkgCount = b._packages.length;
    if (pkgCount > 0) allPackages.push(...b._packages);

    const avgPkg =
      pkgCount > 0 ? Math.round(b._packages.reduce((acc, v) => acc + v, 0) / pkgCount) : null;
    const highPkg = pkgCount > 0 ? Math.max(...b._packages) : null;
    const lowPkg = pkgCount > 0 ? Math.min(...b._packages) : null;

    return {
      department_id: b.department_id,
      department_name: b.department_name,
      total_students: b.total_students,
      eligible_students: eligibleCount,
      not_eligible_students: b.not_eligible_students,
      placed_students: placedCount,
      not_placed_students: Math.max(0, eligibleCount - placedCount),
      placement_percentage: pct,
      formatted_percentage: `${pct.toFixed(2)}%`,
      students_with_offers: b._offerStudentSet.size,
      total_offers: b.total_offers,
      accepted_offers: b.accepted_offers,
      declined_offers: b.declined_offers,
      pending_offers: b.pending_offers,
      joined_students: b._joinedSet.size,
      not_joined_students: b._notJoinedSet.size,
      joining_pending: b._joiningPendingSet.size,
      verified_placements: b.verified_placements,
      pending_verification: b.pending_verification,
      requires_correction: b.requires_correction,
      dream_placements: b.dream_placements,
      super_dream_placements: b.super_dream_placements,
      normal_placements: b.normal_placements,
      average_package: avgPkg,
      highest_package: highPkg,
      lowest_package: lowPkg,
    };
  });

  const sortBy = String(filters.sort_by || "placement_percentage").toLowerCase();
  departments.sort((a, b) => {
    if (sortBy === "department_name") {
      return a.department_name.localeCompare(b.department_name);
    }
    const aVal = Number(a[sortBy] ?? 0);
    const bVal = Number(b[sortBy] ?? 0);
    if (bVal !== aVal) return bVal - aVal;
    return a.department_name.localeCompare(b.department_name);
  });

  // Overall totals computed strictly from raw counts (NEVER averaged department percentages)
  const totals = departments.reduce(
    (acc, d) => {
      acc.total_students += d.total_students;
      acc.eligible_students += d.eligible_students;
      acc.placed_students += d.placed_students;
      acc.not_placed_students += d.not_placed_students;
      acc.students_with_offers += d.students_with_offers;
      acc.total_offers += d.total_offers;
      acc.accepted_offers += d.accepted_offers;
      acc.declined_offers += d.declined_offers;
      acc.pending_offers += d.pending_offers;
      acc.joined_students += d.joined_students;
      acc.verified_placements += d.verified_placements;
      acc.dream_placements += d.dream_placements;
      acc.super_dream_placements += d.super_dream_placements;
      return acc;
    },
    {
      total_students: 0,
      eligible_students: 0,
      placed_students: 0,
      not_placed_students: 0,
      placement_percentage: 0,
      formatted_percentage: "0.00%",
      students_with_offers: 0,
      total_offers: 0,
      accepted_offers: 0,
      declined_offers: 0,
      pending_offers: 0,
      joined_students: 0,
      verified_placements: 0,
      dream_placements: 0,
      super_dream_placements: 0,
      average_package: null,
      highest_package: null,
      lowest_package: null,
    },
  );

  const overallPct =
    totals.eligible_students === 0
      ? 0
      : Number(((totals.placed_students / totals.eligible_students) * 100).toFixed(2));
  totals.placement_percentage = overallPct;
  totals.formatted_percentage = `${overallPct.toFixed(2)}%`;

  if (allPackages.length > 0) {
    totals.average_package = Math.round(
      allPackages.reduce((s, v) => s + v, 0) / allPackages.length,
    );
    totals.highest_package = Math.max(...allPackages);
    totals.lowest_package = Math.min(...allPackages);
  }

  return {
    reporting_period: {
      academic_year: filters.academic_year || null,
      batch: batchVal || null,
      start_date: filters.start_date || null,
      end_date: filters.end_date || null,
    },
    departments,
    totals,
  };
}

export function escapeCsvCell(value) {
  const str = String(value ?? "");
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export async function exportDepartmentWiseReportCsv(filters = {}, actor = {}) {
  const report = await getDepartmentWiseReport(filters, actor);
  const headers = [
    "Department",
    "Total Students",
    "Eligible Students",
    "Placed Students",
    "Not Placed Students",
    "Placement Percentage",
    "Students With Offers",
    "Total Offers",
    "Accepted Offers",
    "Joined Students",
    "Verified Placements",
    "Average Package",
    "Highest Package",
  ];
  const lines = [headers.join(",")];
  for (const d of report.departments) {
    lines.push(
      [
        escapeCsvCell(d.department_name),
        d.total_students,
        d.eligible_students,
        d.placed_students,
        d.not_placed_students,
        d.formatted_percentage,
        d.students_with_offers,
        d.total_offers,
        d.accepted_offers,
        d.joined_students,
        d.verified_placements,
        d.average_package ?? "N/A",
        d.highest_package ?? "N/A",
      ].join(","),
    );
  }
  const t = report.totals;
  lines.push(
    [
      "OVERALL TOTAL",
      t.total_students,
      t.eligible_students,
      t.placed_students,
      t.not_placed_students,
      t.formatted_percentage,
      t.students_with_offers,
      t.total_offers,
      t.accepted_offers,
      t.joined_students,
      t.verified_placements,
      t.average_package ?? "N/A",
      t.highest_package ?? "N/A",
    ].join(","),
  );
  return lines.join("\n");
}
