import tbl_student from "../student/student.model.js";
import tbl_branch from "../branch/branch.model.js";
import tbl_company from "../company/company.model.js";
import tbl_jobpost from "../job/job.model.js";
import PlacementDrive from "../placementDrive/placementDrive.model.js";
import tbl_eligibility_result from "../eligibility/eligibilityResult.model.js";
import tbl_placement_record from "../offer/placementRecord.model.js";
import { toObjectId } from "../exam/aptitude.service.js";
import {
  ACADEMIC_STATUS,
  DREAM_COMPANY_CLASSIFICATION,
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

function safePct(num, den) {
  if (!den || den <= 0) return 0;
  return Number(((num / den) * 100).toFixed(2));
}

function isEffectiveEligible(er) {
  if (!er) return false;
  if (er.effective_result && typeof er.effective_result.eligible === "boolean") {
    return er.effective_result.eligible;
  }
  if (er.override?.active && typeof er.override.eligible === "boolean") {
    return er.override.eligible;
  }
  return Boolean(er.eligible === true || er.status === "ELIGIBLE");
}

function parseFilters(filters = {}) {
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
    batchVal: filters.batch_id || filters.batch || filters.academic_batch || null,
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

function buildGroupBreakdown(eligibleSet, placedSet, getBucketInfo) {
  const map = new Map();
  function ensure(id, name) {
    if (!map.has(id)) {
      map.set(id, {
        id,
        name,
        eligibleSet: new Set(),
        placedSet: new Set(),
      });
    }
    return map.get(id);
  }
  for (const sid of eligibleSet) {
    const { id, name } = getBucketInfo(sid);
    ensure(id, name).eligibleSet.add(sid);
  }
  for (const sid of placedSet) {
    const { id, name } = getBucketInfo(sid);
    ensure(id, name).placedSet.add(sid);
  }
  return Array.from(map.values()).map((b) => {
    let both = 0;
    for (const sid of b.eligibleSet) {
      if (b.placedSet.has(sid)) both += 1;
    }
    const eligible = b.eligibleSet.size;
    const placed = b.placedSet.size;
    return {
      id: b.id,
      name: b.name,
      eligible_students: eligible,
      placed_students: placed,
      eligible_and_placed: both,
      eligible_but_not_placed: Math.max(0, eligible - both),
      placed_outside_eligible: Math.max(0, placed - both),
      placement_percentage: safePct(both, eligible),
    };
  });
}

export async function getEligibleVsPlacedReport(filters = {}, actor = {}) {
  const instituteId = await authorizeAnalyticsActor(actor, filters);
  const parsed = parseFilters(filters);

  // 1. Institutional Active Students matching academic filters (S9-01 / S9-02 / S9-05 consistent)
  const studentFilter = {
    institute_id: instituteId,
    academic_status: ACADEMIC_STATUS.ACTIVE,
    student_status: STATUS.ACTIVE,
  };
  if (parsed.academicYear) studentFilter.academic_year = String(parsed.academicYear).trim();
  if (parsed.batchVal) studentFilter.academic_batch = String(parsed.batchVal).trim();
  if (parsed.departmentId) studentFilter.branch_id = parsed.departmentId;
  if (parsed.courseId) studentFilter.degree_id = parsed.courseId;

  const activeStudents = isModelActive(tbl_student, "find")
    ? await resolveQuery(tbl_student.find(studentFilter))
    : [];
  const studentMap = new Map(activeStudents.map((s) => [String(s._id), s]));
  const activeStudentIdSet = new Set(studentMap.keys());

  // 2. Authoritative Eligible Population
  // If drive/job/company or explicit EligibilityResult records exist for the opportunity scope,
  // use EligibilityResult (+ drive registrations) intersected with active student scope;
  // otherwise use institutional active student population (matching S9-01).
  const eligibleStudentIds = new Set();

  let targetJobIds = [];
  if (parsed.jobId) targetJobIds = [parsed.jobId];
  else if (parsed.driveId && isModelActive(PlacementDrive, "find")) {
    const drives = await resolveQuery(
      PlacementDrive.find({ _id: parsed.driveId, institute_id: instituteId }),
    );
    for (const d of drives) {
      if (d.job_id) targetJobIds.push(d.job_id);
      if (Array.isArray(d.job_ids)) targetJobIds.push(...d.job_ids);
    }
  } else if (parsed.companyId && isModelActive(tbl_jobpost, "find")) {
    const jobs = await resolveQuery(tbl_jobpost.find({ job_company_id: parsed.companyId }));
    targetJobIds = jobs.map((j) => j._id);
  }

  const eligibilityFilter = { institute_id: instituteId };
  if (targetJobIds.length > 0) {
    eligibilityFilter.opportunity_id = { $in: targetJobIds };
  }

  const eligibilityResults = isModelActive(tbl_eligibility_result, "find")
    ? await resolveQuery(tbl_eligibility_result.find(eligibilityFilter))
    : [];

  if (eligibilityResults.length > 0) {
    for (const er of eligibilityResults) {
      const sid = String(er.student_id);
      if (!activeStudentIdSet.has(sid)) continue;
      if (isEffectiveEligible(er)) {
        eligibleStudentIds.add(sid);
      }
    }
  } else if (parsed.driveId && isModelActive(PlacementDrive, "find")) {
    const drives = await resolveQuery(
      PlacementDrive.find({ _id: parsed.driveId, institute_id: instituteId }),
    );
    for (const d of drives) {
      if (Array.isArray(d.registrations) && d.registrations.length > 0) {
        for (const r of d.registrations) {
          const sid = String(r.student_id);
          if (activeStudentIdSet.has(sid)) eligibleStudentIds.add(sid);
        }
      }
    }
    if (eligibleStudentIds.size === 0) {
      for (const sid of activeStudentIdSet) eligibleStudentIds.add(sid);
    }
  } else {
    for (const sid of activeStudentIdSet) eligibleStudentIds.add(sid);
  }

  // 3. Authoritative Placed Population (S9-05 / S9-01 consistent)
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

  const placements = isModelActive(tbl_placement_record, "find")
    ? await resolveQuery(tbl_placement_record.find(placementFilter))
    : [];

  const placedStudentIds = new Set();
  const placedCompanyMap = new Map();
  const placedDriveMap = new Map();
  const placedTypeMap = new Map();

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
    // Respect academic filters when activeStudentIdSet is filtered
    if (
      (parsed.academicYear || parsed.batchVal || parsed.departmentId || parsed.courseId) &&
      !activeStudentIdSet.has(sid)
    ) {
      continue;
    }

    placedStudentIds.add(sid);
    if (p.company_id) {
      const cid = String(p.company_id);
      if (!placedCompanyMap.has(cid)) placedCompanyMap.set(cid, new Set());
      placedCompanyMap.get(cid).add(sid);
    }
    if (p.placement_drive_id) {
      const did = String(p.placement_drive_id);
      if (!placedDriveMap.has(did)) placedDriveMap.set(did, new Set());
      placedDriveMap.get(did).add(sid);
    }
    const pType = String(p.placement_type || PLACEMENT_TYPE.FULL_TIME).toUpperCase();
    if (!placedTypeMap.has(pType)) placedTypeMap.set(pType, new Set());
    placedTypeMap.get(pType).add(sid);
  }

  // 4. Intersection: Eligible ∩ Placed
  const eligibleAndPlacedIds = new Set();
  const eligibleButNotPlacedIds = new Set();
  const placedOutsideEligibleIds = new Set();

  for (const sid of eligibleStudentIds) {
    if (placedStudentIds.has(sid)) eligibleAndPlacedIds.add(sid);
    else eligibleButNotPlacedIds.add(sid);
  }
  for (const sid of placedStudentIds) {
    if (!eligibleStudentIds.has(sid)) placedOutsideEligibleIds.add(sid);
  }

  const eligibleCount = eligibleStudentIds.size;
  const uniquePlacedCount = placedStudentIds.size;
  const eligibleAndPlacedCount = eligibleAndPlacedIds.size;
  const eligibleNotPlacedCount = eligibleButNotPlacedIds.size;
  const placedOutsideCount = placedOutsideEligibleIds.size;
  const placementPercentage = safePct(eligibleAndPlacedCount, eligibleCount);

  // Lookup names
  const branches = isModelActive(tbl_branch, "find")
    ? await resolveQuery(tbl_branch.find({}))
    : [];
  const branchMap = new Map(branches.map((b) => [String(b._id), b.branch_name || String(b._id)]));

  const companies = isModelActive(tbl_company, "find")
    ? await resolveQuery(tbl_company.find({}))
    : [];
  const companyMap = new Map(
    companies.map((c) => [String(c._id), c.display_name || c.company_name || String(c._id)]),
  );

  const drives = isModelActive(PlacementDrive, "find")
    ? await resolveQuery(PlacementDrive.find({ institute_id: instituteId }))
    : [];
  const driveMap = new Map(drives.map((d) => [String(d._id), d.name || String(d._id)]));

  const departmentWise = buildGroupBreakdown(
    eligibleStudentIds,
    placedStudentIds,
    (sid) => {
      const stu = studentMap.get(sid);
      const bid = stu?.branch_id ? String(stu.branch_id) : "UNASSIGNED";
      return {
        id: bid,
        name: branchMap.get(bid) || (bid === "UNASSIGNED" ? "Unassigned" : bid),
      };
    },
  ).sort((a, b) => b.eligible_students - a.eligible_students);

  const batchWise = buildGroupBreakdown(
    eligibleStudentIds,
    placedStudentIds,
    (sid) => {
      const stu = studentMap.get(sid);
      const batch = stu?.academic_batch ? String(stu.academic_batch) : "Unknown";
      return { id: batch, name: batch };
    },
  );

  const historicalTrend = buildGroupBreakdown(
    eligibleStudentIds,
    placedStudentIds,
    (sid) => {
      const stu = studentMap.get(sid);
      const yr = stu?.academic_year ? String(stu.academic_year) : "Unknown";
      return { id: yr, name: yr };
    },
  ).sort((a, b) => String(a.name).localeCompare(String(b.name)));

  const companyWise = Array.from(placedCompanyMap.entries()).map(([cid, sids]) => ({
    company_id: cid,
    company_name: companyMap.get(cid) || cid,
    placed_students: sids.size,
  }));

  const driveWise = Array.from(placedDriveMap.entries()).map(([did, sids]) => ({
    placement_drive_id: did,
    drive_name: driveMap.get(did) || did,
    placed_students: sids.size,
  }));

  const placementTypeWise = Array.from(placedTypeMap.entries()).map(([ptype, sids]) => ({
    placement_type: ptype,
    placed_students: sids.size,
  }));

  return {
    summary: {
      eligibleStudents: eligibleCount,
      uniqueStudentsPlaced: uniquePlacedCount,
      eligibleAndPlacedStudents: eligibleAndPlacedCount,
      eligibleButNotPlaced: eligibleNotPlacedCount,
      placedOutsideEligiblePopulation: placedOutsideCount,
      placementPercentage,
    },
    departmentWise,
    batchWise,
    historicalTrend,
    companyWise,
    driveWise,
    placementTypeWise,
    _sets: {
      eligibleStudentIds,
      placedStudentIds,
      eligibleAndPlacedIds,
      eligibleButNotPlacedIds,
      placedOutsideEligibleIds,
    },
  };
}

export async function getEligibleVsPlacedDrilldown(filters = {}, actor = {}) {
  const report = await getEligibleVsPlacedReport(filters, actor);
  return {
    summary: report.summary,
    eligible_and_placed_student_ids: Array.from(report._sets.eligibleAndPlacedIds).slice(0, 200),
    eligible_not_placed_student_ids: Array.from(report._sets.eligibleButNotPlacedIds).slice(0, 200),
    placed_outside_eligible_student_ids: Array.from(
      report._sets.placedOutsideEligibleIds,
    ).slice(0, 200),
  };
}

export async function exportEligibleVsPlacedCsv(filters = {}, actor = {}) {
  const report = await getEligibleVsPlacedReport(filters, actor);
  const s = report.summary;
  const lines = [
    "Dimension,Name,Eligible Students,Unique Placed,Eligible & Placed,Eligible Not Placed,Placed Outside Eligible,Placement Percentage",
  ];
  lines.push(
    [
      "OVERALL",
      "Institution Scope",
      s.eligibleStudents,
      s.uniqueStudentsPlaced,
      s.eligibleAndPlacedStudents,
      s.eligibleButNotPlaced,
      s.placedOutsideEligiblePopulation,
      `${s.placementPercentage.toFixed(2)}%`,
    ].join(","),
  );
  for (const d of report.departmentWise) {
    lines.push(
      [
        "DEPARTMENT",
        escapeCsvCell(d.name),
        d.eligible_students,
        d.placed_students,
        d.eligible_and_placed,
        d.eligible_but_not_placed,
        d.placed_outside_eligible,
        `${d.placement_percentage.toFixed(2)}%`,
      ].join(","),
    );
  }
  for (const y of report.historicalTrend) {
    lines.push(
      [
        "ACADEMIC_YEAR",
        escapeCsvCell(y.name),
        y.eligible_students,
        y.placed_students,
        y.eligible_and_placed,
        y.eligible_but_not_placed,
        y.placed_outside_eligible,
        `${y.placement_percentage.toFixed(2)}%`,
      ].join(","),
    );
  }
  return lines.join("\n");
}
