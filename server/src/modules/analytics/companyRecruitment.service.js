import tbl_company from "../company/company.model.js";
import tbl_jobpost from "../job/job.model.js";
import PlacementDrive from "../placementDrive/placementDrive.model.js";
import tbl_application from "../application/application.model.js";
import tbl_candidate_round from "../interview/round.model.js";
import tbl_candidate_advancement from "../interview/candidateAdvancement.model.js";
import tbl_round_history_event from "../interview/roundHistoryEvent.model.js";
import tbl_offer from "../offer/offer.model.js";
import tbl_joining_status from "../offer/joiningStatus.model.js";
import tbl_placement_record from "../offer/placementRecord.model.js";
import tbl_student from "../student/student.model.js";
import tbl_branch from "../branch/branch.model.js";
import { toObjectId } from "../exam/aptitude.service.js";
import {
  ACADEMIC_STATUS,
  DREAM_COMPANY_CLASSIFICATION,
  JOINING_STATUS,
  OFFER_STATUS,
  PLACEMENT_DRIVE_TYPES,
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

function safePct(numerator, denominator) {
  if (!denominator || denominator <= 0) return 0;
  return Number(((numerator / denominator) * 100).toFixed(2));
}

function createEmptyCompanyBucket(companyId, companyMeta = {}) {
  return {
    company_id: String(companyId),
    company_name: companyMeta.company_name || String(companyId),
    company_type: companyMeta.company_type || "",
    company_status: companyMeta.company_status || "",
    dream_classification:
      companyMeta.dream_classification || DREAM_COMPANY_CLASSIFICATION.NORMAL,
    applications: 0,
    offers: 0,
    accepted_offers: 0,
    declined_offers: 0,
    pending_offers: 0,
    dream_offers: 0,
    dream_acceptances: 0,
    super_dream_offers: 0,
    super_dream_acceptances: 0,
    verified_placements: 0,
    confirmed_placements: 0,
    pending_verification: 0,
    revoked_placements: 0,
    dream_placements: 0,
    super_dream_placements: 0,
    _applicantSet: new Set(),
    _eligibleSet: new Set(),
    _participatedSet: new Set(),
    _selectedSet: new Set(),
    _offerStudentSet: new Set(),
    _acceptedStudentSet: new Set(),
    _joinedSet: new Set(),
    _notJoinedSet: new Set(),
    _expectedJoiningSet: new Set(),
    _deferredJoiningSet: new Set(),
    _joiningPendingSet: new Set(),
    _placedSet: new Set(),
    _jobIds: new Set(),
    _driveIds: new Set(),
    _packages: [],
    _fixedPackages: [],
    _variablePackages: [],
  };
}

function validateAndParseFilters(filters = {}) {
  const startDate = parseOptionalDate(filters.start_date, "start_date");
  const endDate = parseOptionalDate(filters.end_date, "end_date");
  if (startDate && endDate && endDate.getTime() < startDate.getTime()) {
    throw httpError(400, "end_date cannot precede start_date");
  }

  let placementType = null;
  if (filters.placement_type) {
    const rawType = String(filters.placement_type).trim().toUpperCase();
    const validTypes = [
      ...Object.values(PLACEMENT_TYPE),
      ...Object.values(PLACEMENT_DRIVE_TYPES),
    ];
    if (!validTypes.includes(rawType)) {
      throw httpError(400, `Invalid placement_type: ${filters.placement_type}`);
    }
    placementType = rawType;
  }

  return {
    academicYear: filters.academic_year ? String(filters.academic_year).trim() : null,
    batchVal:
      filters.batch_id || filters.batch || filters.academic_batch
        ? String(filters.batch_id || filters.batch || filters.academic_batch).trim()
        : null,
    companyId: filters.company_id ? toObjectId(filters.company_id, "company_id") : null,
    departmentId:
      filters.department_id || filters.branch_id
        ? toObjectId(filters.department_id || filters.branch_id, "department_id")
        : null,
    courseId:
      filters.course_id || filters.degree_id || filters.program_id
        ? toObjectId(
            filters.course_id || filters.degree_id || filters.program_id,
            "course_id",
          )
        : null,
    driveId: filters.placement_drive_id
      ? toObjectId(filters.placement_drive_id, "placement_drive_id")
      : null,
    jobId: filters.job_id ? toObjectId(filters.job_id, "job_id") : null,
    placementType,
    startDate,
    endDate,
    sortBy: filters.sort_by ? String(filters.sort_by).trim() : "placed_students",
  };
}

function isWithinDateRange(dateVal, startDate, endDate) {
  if (!startDate && !endDate) return true;
  if (!dateVal) return false;
  const ts = new Date(dateVal).getTime();
  if (Number.isNaN(ts)) return false;
  if (startDate && ts < startDate.getTime()) return false;
  if (endDate && ts > endDate.getTime()) return false;
  return true;
}

function finalizeBucketMetrics(b) {
  const applicants = b._applicantSet.size;
  const eligible_students = b._eligibleSet.size;
  const participated_students = b._participatedSet.size;
  const selected_students = b._selectedSet.size;
  const students_with_offers = b._offerStudentSet.size;
  const accepted_students = b._acceptedStudentSet.size;
  const joined_students = b._joinedSet.size;
  const placed_students = b._placedSet.size;

  const pkgCount = b._packages.length;
  const average_package =
    pkgCount > 0 ? Math.round(b._packages.reduce((s, v) => s + v, 0) / pkgCount) : null;
  const highest_package = pkgCount > 0 ? Math.max(...b._packages) : null;
  const lowest_package = pkgCount > 0 ? Math.min(...b._packages) : null;
  const average_fixed_ctc =
    b._fixedPackages.length > 0
      ? Math.round(
          b._fixedPackages.reduce((s, v) => s + v, 0) / b._fixedPackages.length,
        )
      : null;
  const average_variable_ctc =
    b._variablePackages.length > 0
      ? Math.round(
          b._variablePackages.reduce((s, v) => s + v, 0) / b._variablePackages.length,
        )
      : null;

  return {
    company_id: b.company_id,
    company_name: b.company_name,
    company_type: b.company_type,
    company_status: b.company_status,
    dream_classification: b.dream_classification,
    jobs_count: b._jobIds.size,
    drives_count: b._driveIds.size,
    applications: b.applications,
    applicants,
    eligible_students,
    participated_students,
    selected_students,
    offers: b.offers,
    students_with_offers,
    accepted_offers: b.accepted_offers,
    accepted_students,
    declined_offers: b.declined_offers,
    pending_offers: b.pending_offers,
    expected_joining: b._expectedJoiningSet.size,
    joined_students,
    not_joined_students: b._notJoinedSet.size,
    deferred_joining: b._deferredJoiningSet.size,
    joining_pending: b._joiningPendingSet.size,
    placed_students,
    verified_placements: b.verified_placements,
    confirmed_placements: b.confirmed_placements,
    pending_verification: b.pending_verification,
    revoked_placements: b.revoked_placements,
    dream_offers: b.dream_offers,
    dream_acceptances: b.dream_acceptances,
    dream_placements: b.dream_placements,
    super_dream_offers: b.super_dream_offers,
    super_dream_acceptances: b.super_dream_acceptances,
    super_dream_placements: b.super_dream_placements,
    average_package,
    highest_package,
    lowest_package,
    average_fixed_ctc,
    average_variable_ctc,
    application_to_selection_percentage: safePct(selected_students, applicants),
    eligibility_to_selection_percentage: safePct(selected_students, eligible_students),
    selection_to_offer_percentage: safePct(students_with_offers, selected_students),
    offer_to_acceptance_percentage: safePct(accepted_students, students_with_offers),
    acceptance_to_joining_percentage: safePct(joined_students, accepted_students),
    joining_to_placement_percentage: safePct(placed_students, joined_students),
    application_to_placement_percentage: safePct(placed_students, applicants),
    placement_percentage: safePct(placed_students, eligible_students),
  };
}

function sortCompanies(companies, sortBy) {
  companies.sort((a, b) => {
    switch (sortBy) {
      case "applicants":
        return b.applicants - a.applicants;
      case "eligible_students":
        return b.eligible_students - a.eligible_students;
      case "selected_students":
        return b.selected_students - a.selected_students;
      case "offers":
        return b.offers - a.offers;
      case "accepted_students":
        return b.accepted_students - a.accepted_students;
      case "joined_students":
        return b.joined_students - a.joined_students;
      case "application_to_placement_percentage":
      case "placement_conversion":
        return b.application_to_placement_percentage - a.application_to_placement_percentage;
      case "average_package":
        return (b.average_package || 0) - (a.average_package || 0);
      case "company_name":
        return String(a.company_name).localeCompare(String(b.company_name));
      case "placed_students":
      default:
        return b.placed_students - a.placed_students || b.selected_students - a.selected_students;
    }
  });
}

async function collectCompanyRecruitmentContext(instituteId, parsed) {
  // 1. Students in scope (filters: academic_year, batch, department, course)
  const studentFilter = { institute_id: instituteId };
  if (parsed.academicYear) studentFilter.academic_year = parsed.academicYear;
  if (parsed.batchVal) studentFilter.academic_batch = parsed.batchVal;
  if (parsed.departmentId) studentFilter.branch_id = parsed.departmentId;
  if (parsed.courseId) studentFilter.degree_id = parsed.courseId;

  const hasStudentDimensionFilter = Boolean(
    parsed.academicYear || parsed.batchVal || parsed.departmentId || parsed.courseId,
  );

  const students = isModelActive(tbl_student, "find")
    ? await resolveQuery(tbl_student.find(studentFilter))
    : [];
  const studentMap = new Map();
  for (const s of students) {
    studentMap.set(String(s._id), s);
  }

  function isStudentInScope(sid) {
    if (!hasStudentDimensionFilter && studentMap.size === 0) return true;
    return studentMap.has(String(sid));
  }

  function isStudentEligibleRecord(sid, appEligibilityStatus = "ELIGIBLE") {
    const stu = studentMap.get(String(sid));
    if (stu) {
      const activeStu =
        stu.academic_status === ACADEMIC_STATUS.ACTIVE && stu.student_status === STATUS.ACTIVE;
      if (!activeStu) return false;
    }
    return ["ELIGIBLE", "OVERRIDDEN"].includes(String(appEligibilityStatus || "ELIGIBLE"));
  }

  // 2. Company Master metadata
  const companyFilter = parsed.companyId ? { _id: parsed.companyId } : {};
  const companyDocs = isModelActive(tbl_company, "find")
    ? await resolveQuery(tbl_company.find(companyFilter))
    : [];
  const companyMetaMap = new Map();
  for (const c of companyDocs) {
    companyMetaMap.set(String(c._id), {
      company_name: c.display_name || c.company_name || String(c._id),
      company_type: c.company_type || "",
      company_status: c.company_master_status || c.company_status || "",
      dream_classification:
        c.dream_company_classification || DREAM_COMPANY_CLASSIFICATION.NORMAL,
    });
  }

  // 3. Jobs & Drives linking -> company_id
  const jobFilter = {};
  if (parsed.companyId) jobFilter.job_company_id = parsed.companyId;
  if (parsed.jobId) jobFilter._id = parsed.jobId;
  const jobs = isModelActive(tbl_jobpost, "find")
    ? await resolveQuery(tbl_jobpost.find(jobFilter))
    : [];
  const jobCompanyMap = new Map();
  const jobMap = new Map();
  for (const j of jobs) {
    jobMap.set(String(j._id), j);
    if (j.job_company_id) {
      jobCompanyMap.set(String(j._id), String(j.job_company_id));
    }
  }

  const driveFilter = { institute_id: instituteId, is_deleted: { $ne: true } };
  if (parsed.companyId) driveFilter.company_id = parsed.companyId;
  if (parsed.driveId) driveFilter._id = parsed.driveId;
  if (
    parsed.placementType &&
    Object.values(PLACEMENT_DRIVE_TYPES).includes(parsed.placementType)
  ) {
    driveFilter.drive_type = parsed.placementType;
  }
  const drives = isModelActive(PlacementDrive, "find")
    ? await resolveQuery(PlacementDrive.find(driveFilter))
    : [];
  const driveCompanyMap = new Map();
  const driveMap = new Map();
  for (const d of drives) {
    if (!isWithinDateRange(d.start_date || d.createdAt, parsed.startDate, parsed.endDate)) {
      if (d.start_date && (parsed.startDate || parsed.endDate)) continue;
    }
    driveMap.set(String(d._id), d);
    if (d.company_id) {
      driveCompanyMap.set(String(d._id), String(d.company_id));
      if (d.job_id && !jobCompanyMap.has(String(d.job_id))) {
        jobCompanyMap.set(String(d.job_id), String(d.company_id));
      }
      if (Array.isArray(d.job_ids)) {
        for (const jid of d.job_ids) {
          if (!jobCompanyMap.has(String(jid))) {
            jobCompanyMap.set(String(jid), String(d.company_id));
          }
        }
      }
    }
  }

  const buckets = new Map();
  const overallSets = {
    applicants: new Set(),
    eligible_students: new Set(),
    participated_students: new Set(),
    selected_students: new Set(),
    students_with_offers: new Set(),
    accepted_students: new Set(),
    joined_students: new Set(),
    placed_students: new Set(),
  };
  const overallPackages = [];
  const overallFixedPackages = [];
  const overallVariablePackages = [];

  function ensureBucket(companyId, fallbackName = "") {
    if (!companyId) return null;
    const cid = String(companyId);
    if (parsed.companyId && cid !== String(parsed.companyId)) return null;
    if (!buckets.has(cid)) {
      const meta = companyMetaMap.get(cid) || {
        company_name: fallbackName || cid,
      };
      if (fallbackName && meta.company_name === cid) {
        meta.company_name = fallbackName;
      }
      buckets.set(cid, createEmptyCompanyBucket(cid, meta));
    }
    return buckets.get(cid);
  }

  // Seed explicitly filtered company or institute drives so empty companies still show 0 metrics
  for (const d of driveMap.values()) {
    const b = ensureBucket(d.company_id);
    if (b) b._driveIds.add(String(d._id));
  }

  // 4. Applications
  const appFilter = { institute_id: instituteId };
  if (parsed.jobId) appFilter.job_id = parsed.jobId;
  if (parsed.driveId) appFilter.placement_drive_id = parsed.driveId;
  const applications = isModelActive(tbl_application, "find")
    ? await resolveQuery(tbl_application.find(appFilter))
    : [];

  for (const app of applications) {
    const sid = String(app.student_id);
    if (!isStudentInScope(sid)) continue;
    if (parsed.driveId && String(app.placement_drive_id || "") !== String(parsed.driveId)) {
      continue;
    }
    if (parsed.jobId && String(app.job_id || "") !== String(parsed.jobId)) {
      continue;
    }
    if (!isWithinDateRange(app.createdAt, parsed.startDate, parsed.endDate)) {
      continue;
    }
    const cid =
      (app.company_id && String(app.company_id)) ||
      (app.placement_drive_id && driveCompanyMap.get(String(app.placement_drive_id))) ||
      (app.job_id && jobCompanyMap.get(String(app.job_id))) ||
      null;
    const bucket = ensureBucket(cid);
    if (!bucket) continue;

    if (app.job_id) bucket._jobIds.add(String(app.job_id));
    if (app.placement_drive_id) bucket._driveIds.add(String(app.placement_drive_id));

    bucket.applications += 1;
    bucket._applicantSet.add(sid);
    overallSets.applicants.add(sid);

    if (isStudentEligibleRecord(sid, app.eligibility_status)) {
      bucket._eligibleSet.add(sid);
      overallSets.eligible_students.add(sid);
    }

    const isSelected =
      app.final_result === "selected" || app.canonical_status === "SELECTED";
    if (isSelected && app.canonical_status !== "WITHDRAWN") {
      bucket._selectedSet.add(sid);
      overallSets.selected_students.add(sid);
    }
  }

  // 5. Participation & Selection from Drive registrations + Rounds + Advancements
  const PARTICIPATED_ATTENDANCE = new Set(["PRESENT", "PARTICIPATED", "LATE"]);
  const PARTICIPATED_STATUS = new Set([
    "PARTICIPATED",
    "JOINED",
    "COMPLETED",
    "SHORTLISTED",
    "SELECTED",
  ]);
  for (const d of driveMap.values()) {
    const bucket = ensureBucket(d.company_id);
    if (!bucket) continue;
    if (Array.isArray(d.registrations)) {
      for (const reg of d.registrations) {
        const sid = String(reg.student_id);
        if (!isStudentInScope(sid)) continue;
        if (parsed.jobId) {
          const appliedJobs = Array.isArray(reg.applied_job_ids)
            ? reg.applied_job_ids.map(String)
            : [];
          if (
            String(d.job_id || "") !== String(parsed.jobId) &&
            !appliedJobs.includes(String(parsed.jobId))
          ) {
            continue;
          }
        }
        if (
          PARTICIPATED_ATTENDANCE.has(reg.attendance_status) ||
          PARTICIPATED_STATUS.has(reg.status) ||
          (Array.isArray(reg.stage_history) && reg.stage_history.length > 0)
        ) {
          bucket._participatedSet.add(sid);
          overallSets.participated_students.add(sid);
        }
        if (reg.outcome === "SELECTED" || reg.status === "SELECTED") {
          bucket._selectedSet.add(sid);
          overallSets.selected_students.add(sid);
        }
      }
    }
  }

  const candidateRoundFilter = parsed.jobId ? { job_id: parsed.jobId } : {};
  const candidateRounds = isModelActive(tbl_candidate_round, "find")
    ? await resolveQuery(tbl_candidate_round.find(candidateRoundFilter))
    : [];
  for (const cr of candidateRounds) {
    const sid = String(cr.student_id);
    if (!isStudentInScope(sid)) continue;
    const cid = cr.job_id ? jobCompanyMap.get(String(cr.job_id)) : null;
    const bucket = ensureBucket(cid);
    if (!bucket) continue;
    bucket._participatedSet.add(sid);
    overallSets.participated_students.add(sid);
  }

  const advFilter = { institute_id: instituteId, is_terminal_selection: true };
  if (parsed.driveId) advFilter.placement_drive_id = parsed.driveId;
  if (parsed.jobId) advFilter.job_id = parsed.jobId;
  const advancements = isModelActive(tbl_candidate_advancement, "find")
    ? await resolveQuery(tbl_candidate_advancement.find(advFilter))
    : [];
  for (const adv of advancements) {
    const sid = String(adv.student_id);
    if (!isStudentInScope(sid)) continue;
    const cid =
      (adv.placement_drive_id && driveCompanyMap.get(String(adv.placement_drive_id))) ||
      (adv.job_id && jobCompanyMap.get(String(adv.job_id))) ||
      null;
    const bucket = ensureBucket(cid);
    if (!bucket) continue;
    bucket._selectedSet.add(sid);
    overallSets.selected_students.add(sid);
  }

  // 6. Offers (S8-01..S8-05)
  const offerFilter = { institute_id: instituteId };
  if (parsed.companyId) offerFilter.company_id = parsed.companyId;
  if (parsed.driveId) offerFilter.placement_drive_id = parsed.driveId;
  if (parsed.jobId) offerFilter.job_id = parsed.jobId;
  const offers = isModelActive(tbl_offer, "find")
    ? await resolveQuery(tbl_offer.find(offerFilter))
    : [];

  for (const o of offers) {
    const sid = String(o.student_id);
    if (!isStudentInScope(sid)) continue;
    if (!isWithinDateRange(o.issued_at || o.createdAt, parsed.startDate, parsed.endDate)) {
      continue;
    }
    const bucket = ensureBucket(o.company_id);
    if (!bucket) continue;

    if (o.job_id) bucket._jobIds.add(String(o.job_id));
    if (o.placement_drive_id) bucket._driveIds.add(String(o.placement_drive_id));

    bucket.offers += 1;
    bucket._offerStudentSet.add(sid);
    overallSets.students_with_offers.add(sid);

    const dreamType = o.dream_company_type || DREAM_COMPANY_CLASSIFICATION.NORMAL;
    if (dreamType === DREAM_COMPANY_CLASSIFICATION.DREAM_COMPANY) bucket.dream_offers += 1;
    if (dreamType === DREAM_COMPANY_CLASSIFICATION.SUPER_DREAM) bucket.super_dream_offers += 1;

    if (o.status === OFFER_STATUS.ACCEPTED) {
      bucket.accepted_offers += 1;
      bucket._acceptedStudentSet.add(sid);
      overallSets.accepted_students.add(sid);
      if (dreamType === DREAM_COMPANY_CLASSIFICATION.DREAM_COMPANY) bucket.dream_acceptances += 1;
      if (dreamType === DREAM_COMPANY_CLASSIFICATION.SUPER_DREAM) {
        bucket.super_dream_acceptances += 1;
      }
    } else if (o.status === OFFER_STATUS.DECLINED) {
      bucket.declined_offers += 1;
    } else if (o.status === OFFER_STATUS.SENT) {
      bucket.pending_offers += 1;
    }
  }

  // 7. Joining Status (S8-06)
  const joiningFilter = { institute_id: instituteId };
  if (parsed.companyId) joiningFilter.company_id = parsed.companyId;
  if (parsed.driveId) joiningFilter.placement_drive_id = parsed.driveId;
  if (parsed.jobId) joiningFilter.job_id = parsed.jobId;
  const joiningRecords = isModelActive(tbl_joining_status, "find")
    ? await resolveQuery(tbl_joining_status.find(joiningFilter))
    : [];

  for (const j of joiningRecords) {
    const sid = String(j.student_id);
    if (!isStudentInScope(sid)) continue;
    const bucket = ensureBucket(j.company_id);
    if (!bucket) continue;

    if (j.status === JOINING_STATUS.JOINED) {
      bucket._joinedSet.add(sid);
      overallSets.joined_students.add(sid);
    } else if (j.status === JOINING_STATUS.NOT_JOINED) {
      bucket._notJoinedSet.add(sid);
    } else if (j.status === JOINING_STATUS.EXPECTED) {
      bucket._expectedJoiningSet.add(sid);
      bucket._joiningPendingSet.add(sid);
    } else if (j.status === JOINING_STATUS.DEFERRED) {
      bucket._deferredJoiningSet.add(sid);
      bucket._joiningPendingSet.add(sid);
    } else if (j.status === JOINING_STATUS.NOT_STARTED) {
      bucket._joiningPendingSet.add(sid);
    }
  }

  // 8. Authoritative Placement Records (S8-09, S8-10, S9-01/S9-02 consistent)
  const placementFilter = { institute_id: instituteId };
  if (parsed.companyId) placementFilter.company_id = parsed.companyId;
  if (parsed.driveId) placementFilter.placement_drive_id = parsed.driveId;
  if (parsed.jobId) placementFilter.job_id = parsed.jobId;
  if (
    parsed.placementType &&
    Object.values(PLACEMENT_TYPE).includes(parsed.placementType)
  ) {
    placementFilter.placement_type = parsed.placementType;
  }
  const placements = isModelActive(tbl_placement_record, "find")
    ? await resolveQuery(tbl_placement_record.find(placementFilter))
    : [];

  for (const p of placements) {
    const sid = String(p.student_id);
    if (!isStudentInScope(sid)) continue;
    if (!isWithinDateRange(p.placement_date || p.createdAt, parsed.startDate, parsed.endDate)) {
      continue;
    }
    const bucket = ensureBucket(p.company_id, p.company_name_snapshot);
    if (!bucket) continue;

    if (p.job_id) bucket._jobIds.add(String(p.job_id));
    if (p.placement_drive_id) bucket._driveIds.add(String(p.placement_drive_id));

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
      bucket.revoked_placements += 1;
      continue;
    }

    if (vStatus === PLACEMENT_VERIFICATION_STATUS.VERIFIED) bucket.verified_placements += 1;
    else if (vStatus === PLACEMENT_VERIFICATION_STATUS.PENDING) bucket.pending_verification += 1;

    if (p.placement_status === PLACEMENT_RECORD_STATUS.CONFIRMED) {
      bucket.confirmed_placements += 1;
      bucket._placedSet.add(sid);
      overallSets.placed_students.add(sid);

      const dType = p.dream_company_type || DREAM_COMPANY_CLASSIFICATION.NORMAL;
      if (dType === DREAM_COMPANY_CLASSIFICATION.DREAM_COMPANY) bucket.dream_placements += 1;
      if (dType === DREAM_COMPANY_CLASSIFICATION.SUPER_DREAM) bucket.super_dream_placements += 1;

      const totalCtc = Number(p?.package_snapshot?.total_ctc || 0);
      if (totalCtc > 0) {
        bucket._packages.push(totalCtc);
        overallPackages.push(totalCtc);
      }
      const fixedCtc = Number(p?.package_snapshot?.fixed_ctc || 0);
      if (fixedCtc > 0) {
        bucket._fixedPackages.push(fixedCtc);
        overallFixedPackages.push(fixedCtc);
      }
      const varCtc = Number(p?.package_snapshot?.variable_ctc || 0);
      if (varCtc > 0) {
        bucket._variablePackages.push(varCtc);
        overallVariablePackages.push(varCtc);
      }
    }
  }

  return {
    parsed,
    buckets,
    overallSets,
    overallPackages,
    overallFixedPackages,
    overallVariablePackages,
    studentMap,
    jobMap,
    driveMap,
    applications,
    offers,
    joiningRecords,
    placements,
    candidateRounds,
    companyMetaMap,
  };
}

export async function getCompanyWiseRecruitmentReport(filters = {}, actor = {}) {
  const instituteId = await authorizeAnalyticsActor(actor, filters);
  const parsed = validateAndParseFilters(filters);
  const ctx = await collectCompanyRecruitmentContext(instituteId, parsed);

  const companies = Array.from(ctx.buckets.values()).map(finalizeBucketMetrics);
  sortCompanies(companies, parsed.sortBy);

  const totalOffers = companies.reduce((s, c) => s + c.offers, 0);
  const totalApplications = companies.reduce((s, c) => s + c.applications, 0);
  const totalAcceptedOffers = companies.reduce((s, c) => s + c.accepted_offers, 0);
  const totalDeclinedOffers = companies.reduce((s, c) => s + c.declined_offers, 0);
  const totalPendingOffers = companies.reduce((s, c) => s + c.pending_offers, 0);

  const applicants = ctx.overallSets.applicants.size;
  const eligible_students = ctx.overallSets.eligible_students.size;
  const participated_students = ctx.overallSets.participated_students.size;
  const selected_students = ctx.overallSets.selected_students.size;
  const students_with_offers = ctx.overallSets.students_with_offers.size;
  const accepted_students = ctx.overallSets.accepted_students.size;
  const joined_students = ctx.overallSets.joined_students.size;
  const placed_students = ctx.overallSets.placed_students.size;

  const summary = {
    companies: companies.length,
    applications: totalApplications,
    applicants,
    eligible_students,
    participated_students,
    selected_students,
    offers: totalOffers,
    students_with_offers,
    accepted_offers: totalAcceptedOffers,
    accepted_students,
    declined_offers: totalDeclinedOffers,
    pending_offers: totalPendingOffers,
    joined_students,
    placed_students,
    average_package:
      ctx.overallPackages.length > 0
        ? Math.round(
            ctx.overallPackages.reduce((s, v) => s + v, 0) / ctx.overallPackages.length,
          )
        : null,
    highest_package:
      ctx.overallPackages.length > 0 ? Math.max(...ctx.overallPackages) : null,
    lowest_package:
      ctx.overallPackages.length > 0 ? Math.min(...ctx.overallPackages) : null,
    application_to_selection_percentage: safePct(selected_students, applicants),
    eligibility_to_selection_percentage: safePct(selected_students, eligible_students),
    selection_to_offer_percentage: safePct(students_with_offers, selected_students),
    offer_to_acceptance_percentage: safePct(accepted_students, students_with_offers),
    acceptance_to_joining_percentage: safePct(joined_students, accepted_students),
    joining_to_placement_percentage: safePct(placed_students, joined_students),
    application_to_placement_percentage: safePct(placed_students, applicants),
  };

  return {
    reporting_period: {
      academic_year: parsed.academicYear,
      batch: parsed.batchVal,
      start_date: filters.start_date || null,
      end_date: filters.end_date || null,
    },
    summary,
    companies,
  };
}

export async function getCompanyWiseRecruitmentDetail(companyIdParam, filters = {}, actor = {}) {
  const companyId = toObjectId(companyIdParam, "company_id");
  const instituteId = await authorizeAnalyticsActor(actor, filters);
  const parsed = validateAndParseFilters({ ...filters, company_id: String(companyId) });
  const ctx = await collectCompanyRecruitmentContext(instituteId, parsed);

  const bucket = ctx.buckets.get(String(companyId));
  const companySummary = bucket
    ? finalizeBucketMetrics(bucket)
    : finalizeBucketMetrics(
        createEmptyCompanyBucket(
          String(companyId),
          ctx.companyMetaMap.get(String(companyId)) || {},
        ),
      );

  // 1. Dynamic Recruitment Stages Breakdown from configured drive stages + rounds + roundHistory
  const stageMap = new Map();
  for (const d of ctx.driveMap.values()) {
    if (String(d.company_id) !== String(companyId)) continue;
    if (Array.isArray(d.recruitment_stages)) {
      const sorted = [...d.recruitment_stages]
        .filter((st) => !st.is_archived)
        .sort((a, b) => (a.order || 0) - (b.order || 0));
      for (const st of sorted) {
        const key = String(st.type || st.key || st.name || "CUSTOM").toUpperCase();
        if (!stageMap.has(key)) {
          stageMap.set(key, {
            stage_key: key,
            stage_name: st.name || key,
            stage_type: st.type || "CUSTOM",
            order: st.order || stageMap.size + 1,
            _studentSet: new Set(),
          });
        }
      }
    }
    if (Array.isArray(d.registrations)) {
      for (const reg of d.registrations) {
        const sid = String(reg.student_id);
        if (!ctx.studentMap.has(sid) && ctx.studentMap.size > 0) continue;
        if (Array.isArray(reg.stage_history)) {
          for (const sh of reg.stage_history) {
            const key = String(sh.stage_key || sh.stage_name || "").toUpperCase();
            if (!key) continue;
            if (!stageMap.has(key)) {
              stageMap.set(key, {
                stage_key: key,
                stage_name: sh.stage_name || key,
                stage_type: key,
                order: stageMap.size + 1,
                _studentSet: new Set(),
              });
            }
            stageMap.get(key)._studentSet.add(sid);
          }
        }
      }
    }
  }

  for (const cr of ctx.candidateRounds) {
    const job = cr.job_id ? ctx.jobMap.get(String(cr.job_id)) : null;
    if (!job || String(job.job_company_id) !== String(companyId)) continue;
    const key = String(cr.round_type || "CUSTOM").toUpperCase();
    if (!stageMap.has(key)) {
      stageMap.set(key, {
        stage_key: key,
        stage_name: cr.round_type || key,
        stage_type: key,
        order: cr.round_number || stageMap.size + 1,
        _studentSet: new Set(),
      });
    }
    stageMap.get(key)._studentSet.add(String(cr.student_id));
  }

  const companyDriveIds = Array.from(ctx.driveMap.values())
    .filter((d) => String(d.company_id) === String(companyId))
    .map((d) => d._id);
  const roundEvents =
    companyDriveIds.length > 0 && isModelActive(tbl_round_history_event, "find")
      ? await resolveQuery(
          tbl_round_history_event.find({
            institute_id: instituteId,
            placement_drive_id: { $in: companyDriveIds },
          }),
        )
      : [];
  for (const ev of roundEvents) {
    const key = String(ev.round_type || "CUSTOM").toUpperCase();
    if (!stageMap.has(key)) {
      stageMap.set(key, {
        stage_key: key,
        stage_name: ev.round_type || key,
        stage_type: key,
        order: ev.round_number || stageMap.size + 1,
        _studentSet: new Set(),
      });
    }
    stageMap.get(key)._studentSet.add(String(ev.student_id));
  }

  const orderedStages = Array.from(stageMap.values()).sort((a, b) => a.order - b.order);
  const stage_breakdown = orderedStages.map((st, idx) => {
    const candidates = st._studentSet.size;
    const prevCount = idx > 0 ? orderedStages[idx - 1]._studentSet.size : companySummary.applicants;
    return {
      stage_key: st.stage_key,
      stage_name: st.stage_name,
      stage_type: st.stage_type,
      order: st.order,
      candidates,
      conversion_from_previous_percentage: safePct(candidates, prevCount),
    };
  });

  // 2. Company -> Department comparison
  const branches = isModelActive(tbl_branch, "find")
    ? await resolveQuery(tbl_branch.find({}))
    : [];
  const branchNameMap = new Map(branches.map((b) => [String(b._id), b.branch_name || String(b._id)]));
  const deptMap = new Map();
  function ensureDept(branchId) {
    const key = branchId ? String(branchId) : "UNASSIGNED";
    if (!deptMap.has(key)) {
      deptMap.set(key, {
        department_id: key,
        department_name: branchNameMap.get(key) || (key === "UNASSIGNED" ? "Unassigned" : key),
        _applicants: new Set(),
        _selected: new Set(),
        _placed: new Set(),
      });
    }
    return deptMap.get(key);
  }
  if (bucket) {
    for (const sid of bucket._applicantSet) {
      const stu = ctx.studentMap.get(sid);
      ensureDept(stu?.branch_id)._applicants.add(sid);
    }
    for (const sid of bucket._selectedSet) {
      const stu = ctx.studentMap.get(sid);
      ensureDept(stu?.branch_id)._selected.add(sid);
    }
    for (const sid of bucket._placedSet) {
      const stu = ctx.studentMap.get(sid);
      ensureDept(stu?.branch_id)._placed.add(sid);
    }
  }
  const department_breakdown = Array.from(deptMap.values()).map((d) => {
    const applicants = d._applicants.size;
    const selected = d._selected.size;
    const placed = d._placed.size;
    return {
      department_id: d.department_id,
      department_name: d.department_name,
      applicants,
      selected_students: selected,
      placed_students: placed,
      placement_percentage: safePct(placed, applicants),
    };
  });

  // 3. Company -> Drive comparison
  const drive_breakdown = Array.from(ctx.driveMap.values())
    .filter((d) => String(d.company_id) === String(companyId))
    .map((d) => {
      const did = String(d._id);
      const job = d.job_id ? ctx.jobMap.get(String(d.job_id)) : null;
      const appSet = new Set();
      const selSet = new Set();
      for (const app of ctx.applications) {
        if (String(app.placement_drive_id || "") !== did) continue;
        appSet.add(String(app.student_id));
        if (app.final_result === "selected" || app.canonical_status === "SELECTED") {
          selSet.add(String(app.student_id));
        }
      }
      const offerCount = ctx.offers.filter(
        (o) => String(o.placement_drive_id || "") === did,
      ).length;
      const accCount = new Set(
        ctx.offers
          .filter(
            (o) =>
              String(o.placement_drive_id || "") === did &&
              o.status === OFFER_STATUS.ACCEPTED,
          )
          .map((o) => String(o.student_id)),
      ).size;
      const joinCount = new Set(
        ctx.joiningRecords
          .filter(
            (j) =>
              String(j.placement_drive_id || "") === did &&
              j.status === JOINING_STATUS.JOINED,
          )
          .map((j) => String(j.student_id)),
      ).size;
      const placedCount = new Set(
        ctx.placements
          .filter(
            (p) =>
              String(p.placement_drive_id || "") === did &&
              p.placement_status === PLACEMENT_RECORD_STATUS.CONFIRMED &&
              ![
                PLACEMENT_VERIFICATION_STATUS.REVOKED,
                PLACEMENT_VERIFICATION_STATUS.REJECTED,
              ].includes(p.verification_status),
          )
          .map((p) => String(p.student_id)),
      ).size;
      return {
        placement_drive_id: did,
        drive_name: d.name,
        drive_date: d.start_date || null,
        drive_type: d.drive_type,
        job_title: job?.job_title || "",
        applicants: appSet.size,
        selected_students: selSet.size,
        offers: offerCount,
        accepted_students: accCount,
        joined_students: joinCount,
        placed_students: placedCount,
      };
    });

  return {
    company: companySummary,
    stage_breakdown,
    department_breakdown,
    drive_breakdown,
  };
}

export async function exportCompanyWiseRecruitmentCsv(filters = {}, actor = {}) {
  const report = await getCompanyWiseRecruitmentReport(filters, actor);
  const headers = [
    "Company",
    "Classification",
    "Applications",
    "Applicants",
    "Eligible Students",
    "Participated",
    "Selected Students",
    "Offers",
    "Students With Offers",
    "Accepted Offers",
    "Accepted Students",
    "Joined Students",
    "Placed Students",
    "Placement Conversion %",
    "Average Package",
    "Highest Package",
  ];
  const lines = [headers.join(",")];
  for (const c of report.companies) {
    lines.push(
      [
        escapeCsvCell(c.company_name),
        escapeCsvCell(c.dream_classification),
        c.applications,
        c.applicants,
        c.eligible_students,
        c.participated_students,
        c.selected_students,
        c.offers,
        c.students_with_offers,
        c.accepted_offers,
        c.accepted_students,
        c.joined_students,
        c.placed_students,
        `${c.application_to_placement_percentage.toFixed(2)}%`,
        c.average_package ?? "N/A",
        c.highest_package ?? "N/A",
      ].join(","),
    );
  }
  const s = report.summary;
  lines.push(
    [
      "OVERALL TOTAL",
      "-",
      s.applications,
      s.applicants,
      s.eligible_students,
      s.participated_students,
      s.selected_students,
      s.offers,
      s.students_with_offers,
      s.accepted_offers,
      s.accepted_students,
      s.joined_students,
      s.placed_students,
      `${s.application_to_placement_percentage.toFixed(2)}%`,
      s.average_package ?? "N/A",
      s.highest_package ?? "N/A",
    ].join(","),
  );
  return lines.join("\n");
}
