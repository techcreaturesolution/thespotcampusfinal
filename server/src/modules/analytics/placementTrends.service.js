import tbl_student from "../student/student.model.js";
import tbl_eligibility_result from "../eligibility/eligibilityResult.model.js";
import tbl_placement_record from "../offer/placementRecord.model.js";
import tbl_offer from "../offer/offer.model.js";
import tbl_joining_status from "../offer/joiningStatus.model.js";
import tbl_jobpost from "../job/job.model.js";
import PlacementDrive from "../placementDrive/placementDrive.model.js";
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

function safePct(num, den) {
  if (!den || den <= 0) return 0;
  return Number(((num / den) * 100).toFixed(2));
}

function computePackageStats(values = []) {
  const valid = values
    .map((v) => Number(v))
    .filter((v) => Number.isFinite(v) && v > 0)
    .sort((a, b) => a - b);
  if (valid.length === 0) {
    return { average: null, highest: null, lowest: null, median: null };
  }
  const sum = valid.reduce((acc, v) => acc + v, 0);
  const mid = Math.floor(valid.length / 2);
  const median =
    valid.length % 2 === 1
      ? valid[mid]
      : Math.round((valid[mid - 1] + valid[mid]) / 2);
  return {
    average: Math.round(sum / valid.length),
    highest: valid[valid.length - 1],
    lowest: valid[0],
    median,
  };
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

function isWithinRange(dateVal, startDate, endDate) {
  if (!startDate && !endDate) return true;
  if (!dateVal) return false;
  const ts = new Date(dateVal).getTime();
  if (Number.isNaN(ts)) return false;
  if (startDate && ts < startDate.getTime()) return false;
  if (endDate && ts > endDate.getTime()) return false;
  return true;
}

function parseTrendFilters(filters = {}) {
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
    fromAcademicYear:
      filters.fromAcademicYear || filters.from_academic_year || null,
    toAcademicYear:
      filters.toAcademicYear || filters.to_academic_year || null,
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

function createEmptyYearBucket(academicYear) {
  return {
    academicYear,
    eligibleSet: new Set(),
    placedSet: new Set(),
    offerStudentSet: new Set(),
    acceptedStudentSet: new Set(),
    joinedSet: new Set(),
    totalOffers: 0,
    acceptedOffers: 0,
    verifiedPlacements: 0,
    pendingVerificationPlacements: 0,
    revokedPlacements: 0,
    dreamPlacements: 0,
    superDreamPlacements: 0,
    packages: [],
  };
}

export async function getPlacementTrends(filters = {}, actor = {}) {
  const instituteId = await authorizeAnalyticsActor(actor, filters);
  const parsed = parseTrendFilters(filters);

  // 1. Batched student fetch (no N+1 per-year loops)
  const studentFilter = {
    institute_id: instituteId,
    academic_status: ACADEMIC_STATUS.ACTIVE,
    student_status: STATUS.ACTIVE,
  };
  if (parsed.batchVal) studentFilter.academic_batch = String(parsed.batchVal).trim();
  if (parsed.departmentId) studentFilter.branch_id = parsed.departmentId;
  if (parsed.courseId) studentFilter.degree_id = parsed.courseId;

  const activeStudents = isModelActive(tbl_student, "find")
    ? await resolveQuery(tbl_student.find(studentFilter))
    : [];
  const studentMap = new Map(activeStudents.map((s) => [String(s._id), s]));
  const activeStudentIdSet = new Set(studentMap.keys());

  // Determine target job IDs if filtered by company/drive/job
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

  // 2. Eligibility population per academic year
  const eligibilityFilter = { institute_id: instituteId };
  if (targetJobIds.length > 0) eligibilityFilter.opportunity_id = { $in: targetJobIds };
  const eligibilityResults = isModelActive(tbl_eligibility_result, "find")
    ? await resolveQuery(tbl_eligibility_result.find(eligibilityFilter))
    : [];

  const yearBuckets = new Map();
  function ensureYear(yearStr) {
    const yr = String(yearStr || "Unknown").trim() || "Unknown";
    if (parsed.fromAcademicYear && yr < String(parsed.fromAcademicYear).trim()) return null;
    if (parsed.toAcademicYear && yr > String(parsed.toAcademicYear).trim()) return null;
    if (!yearBuckets.has(yr)) {
      yearBuckets.set(yr, createEmptyYearBucket(yr));
    }
    return yearBuckets.get(yr);
  }

  if (eligibilityResults.length > 0) {
    for (const er of eligibilityResults) {
      const sid = String(er.student_id);
      if (!activeStudentIdSet.has(sid)) continue;
      if (!isEffectiveEligible(er)) continue;
      const stu = studentMap.get(sid);
      const bucket = ensureYear(stu?.academic_year || "Unknown");
      if (bucket) bucket.eligibleSet.add(sid);
    }
  } else {
    for (const stu of activeStudents) {
      const bucket = ensureYear(stu.academic_year || "Unknown");
      if (bucket) bucket.eligibleSet.add(String(stu._id));
    }
  }

  // 3. Authoritative Placement Records
  const placementFilter = { institute_id: instituteId };
  if (parsed.companyId) placementFilter.company_id = parsed.companyId;
  if (parsed.driveId) placementFilter.placement_drive_id = parsed.driveId;
  if (parsed.jobId) placementFilter.job_id = parsed.jobId;
  if (parsed.placementType) placementFilter.placement_type = parsed.placementType;
  if (parsed.dreamType) placementFilter.dream_company_type = parsed.dreamType;

  const placements = isModelActive(tbl_placement_record, "find")
    ? await resolveQuery(tbl_placement_record.find(placementFilter))
    : [];

  for (const p of placements) {
    const sid = String(p.student_id);
    if (!activeStudentIdSet.has(sid)) continue;
    if (!isWithinRange(p.placement_date || p.createdAt, parsed.startDate, parsed.endDate)) {
      continue;
    }
    const stu = studentMap.get(sid);
    const yr = p.academic_year || stu?.academic_year || "Unknown";
    const bucket = ensureYear(yr);
    if (!bucket) continue;

    const vStatus =
      p.verification_status ||
      (p.verified
        ? PLACEMENT_VERIFICATION_STATUS.VERIFIED
        : PLACEMENT_VERIFICATION_STATUS.PENDING);

    if (
      [PLACEMENT_RECORD_STATUS.CANCELLED, PLACEMENT_RECORD_STATUS.REVOKED].includes(
        p.placement_status,
      ) ||
      [PLACEMENT_VERIFICATION_STATUS.REVOKED, PLACEMENT_VERIFICATION_STATUS.REJECTED].includes(
        vStatus,
      )
    ) {
      bucket.revokedPlacements += 1;
      continue;
    }

    if (parsed.verificationFilter && vStatus !== parsed.verificationFilter) continue;

    if (p.placement_status === PLACEMENT_RECORD_STATUS.CONFIRMED) {
      bucket.placedSet.add(sid);
      if (vStatus === PLACEMENT_VERIFICATION_STATUS.VERIFIED) bucket.verifiedPlacements += 1;
      else if (vStatus === PLACEMENT_VERIFICATION_STATUS.PENDING) {
        bucket.pendingVerificationPlacements += 1;
      }

      const dType = p.dream_company_type || DREAM_COMPANY_CLASSIFICATION.NORMAL;
      if (dType === DREAM_COMPANY_CLASSIFICATION.DREAM_COMPANY) bucket.dreamPlacements += 1;
      if (dType === DREAM_COMPANY_CLASSIFICATION.SUPER_DREAM) bucket.superDreamPlacements += 1;

      const totalCtc = Number(p?.package_snapshot?.total_ctc || 0);
      if (totalCtc > 0) bucket.packages.push(totalCtc);
    }
  }

  // 4. Offers & Joining per year (kept separate from student counts)
  const offerFilter = { institute_id: instituteId };
  if (parsed.companyId) offerFilter.company_id = parsed.companyId;
  if (parsed.driveId) offerFilter.placement_drive_id = parsed.driveId;
  if (parsed.jobId) offerFilter.job_id = parsed.jobId;
  const offers = isModelActive(tbl_offer, "find")
    ? await resolveQuery(tbl_offer.find(offerFilter))
    : [];

  for (const o of offers) {
    const sid = String(o.student_id);
    if (!activeStudentIdSet.has(sid)) continue;
    const stu = studentMap.get(sid);
    const bucket = ensureYear(stu?.academic_year || "Unknown");
    if (!bucket) continue;

    bucket.totalOffers += 1;
    bucket.offerStudentSet.add(sid);
    if (o.status === OFFER_STATUS.ACCEPTED) {
      bucket.acceptedOffers += 1;
      bucket.acceptedStudentSet.add(sid);
    }
  }

  const joiningFilter = { institute_id: instituteId };
  if (parsed.companyId) joiningFilter.company_id = parsed.companyId;
  if (parsed.driveId) joiningFilter.placement_drive_id = parsed.driveId;
  if (parsed.jobId) joiningFilter.job_id = parsed.jobId;
  const joiningRecords = isModelActive(tbl_joining_status, "find")
    ? await resolveQuery(tbl_joining_status.find(joiningFilter))
    : [];

  for (const j of joiningRecords) {
    const sid = String(j.student_id);
    if (!activeStudentIdSet.has(sid)) continue;
    if (j.status !== JOINING_STATUS.JOINED) continue;
    const stu = studentMap.get(sid);
    const bucket = ensureYear(stu?.academic_year || "Unknown");
    if (bucket) bucket.joinedSet.add(sid);
  }

  // 5. Finalize sorted yearly array
  const years = Array.from(yearBuckets.values())
    .sort((a, b) => String(a.academicYear).localeCompare(String(b.academicYear)))
    .map((b) => {
      let eligibleAndPlaced = 0;
      for (const sid of b.eligibleSet) {
        if (b.placedSet.has(sid)) eligibleAndPlaced += 1;
      }
      const eligibleStudents = b.eligibleSet.size;
      const uniqueStudentsPlaced = b.placedSet.size;
      const eligibleButNotPlaced = Math.max(0, eligibleStudents - eligibleAndPlaced);
      const placementPercentage = safePct(eligibleAndPlaced, eligibleStudents);
      const pkg = computePackageStats(b.packages);

      return {
        academicYear: b.academicYear,
        eligibleStudents,
        uniqueStudentsPlaced,
        eligibleAndPlacedStudents: eligibleAndPlaced,
        eligibleButNotPlaced,
        placementPercentage,
        totalOffers: b.totalOffers,
        studentsWithOffers: b.offerStudentSet.size,
        acceptedOffers: b.acceptedOffers,
        studentsWithAcceptedOffers: b.acceptedStudentSet.size,
        joinedStudents: b.joinedSet.size,
        verifiedPlacements: b.verifiedPlacements,
        pendingVerificationPlacements: b.pendingVerificationPlacements,
        revokedPlacements: b.revokedPlacements,
        dreamPlacements: b.dreamPlacements,
        superDreamPlacements: b.superDreamPlacements,
        averagePackage: pkg.average,
        highestPackage: pkg.highest,
        lowestPackage: pkg.lowest,
        medianPackage: pkg.median,
      };
    });

  // 6. Overall summary from RAW aggregate counts (never average of yearly percentages)
  const totalEligible = years.reduce((s, y) => s + y.eligibleStudents, 0);
  const totalUniquePlaced = years.reduce((s, y) => s + y.uniqueStudentsPlaced, 0);
  const totalEligibleAndPlaced = years.reduce((s, y) => s + y.eligibleAndPlacedStudents, 0);
  const overallPlacementPercentage = safePct(totalEligibleAndPlaced, totalEligible);

  const currentYear = years.length >= 1 ? years[years.length - 1] : null;
  const previousYear = years.length >= 2 ? years[years.length - 2] : null;
  const yoyChangePercentagePoints =
    currentYear && previousYear
      ? Number((currentYear.placementPercentage - previousYear.placementPercentage).toFixed(2))
      : null;

  let trendDirection = "insufficient_data";
  if (yoyChangePercentagePoints !== null) {
    if (yoyChangePercentagePoints > 0) trendDirection = "increasing";
    else if (yoyChangePercentagePoints < 0) trendDirection = "decreasing";
    else trendDirection = "stable";
  }

  return {
    years,
    summary: {
      yearsCount: years.length,
      totalEligible,
      totalUniquePlaced,
      totalEligibleAndPlaced,
      overallPlacementPercentage,
      currentAcademicYear: currentYear?.academicYear || null,
      currentPlacementPercentage: currentYear?.placementPercentage ?? null,
      previousAcademicYear: previousYear?.academicYear || null,
      previousPlacementPercentage: previousYear?.placementPercentage ?? null,
      yoyChangePercentagePoints,
      trendDirection,
    },
  };
}

export async function exportPlacementTrendsCsv(filters = {}, actor = {}) {
  const report = await getPlacementTrends(filters, actor);
  const lines = [
    "Academic Year,Eligible Students,Unique Students Placed,Eligible & Placed,Eligible Not Placed,Placement %,Total Offers,Accepted Offers,Joined Students,Average Package,Highest Package",
  ];
  for (const y of report.years) {
    lines.push(
      [
        escapeCsvCell(y.academicYear),
        y.eligibleStudents,
        y.uniqueStudentsPlaced,
        y.eligibleAndPlacedStudents,
        y.eligibleButNotPlaced,
        `${y.placementPercentage.toFixed(2)}%`,
        y.totalOffers,
        y.acceptedOffers,
        y.joinedStudents,
        y.averagePackage ?? "N/A",
        y.highestPackage ?? "N/A",
      ].join(","),
    );
  }
  const s = report.summary;
  lines.push(
    [
      "OVERALL TOTAL",
      s.totalEligible,
      s.totalUniquePlaced,
      s.totalEligibleAndPlaced,
      Math.max(0, s.totalEligible - s.totalEligibleAndPlaced),
      `${s.overallPlacementPercentage.toFixed(2)}%`,
      "-",
      "-",
      "-",
      "-",
      "-",
    ].join(","),
  );
  return lines.join("\n");
}
