import tbl_offer from "../offer/offer.model.js";
import tbl_placement_record from "../offer/placementRecord.model.js";
import tbl_student from "../student/student.model.js";
import tbl_branch from "../branch/branch.model.js";
import tbl_company from "../company/company.model.js";
import PlacementDrive from "../placementDrive/placementDrive.model.js";
import { toObjectId } from "../exam/aptitude.service.js";
import {
  ACADEMIC_STATUS,
  DREAM_COMPANY_CLASSIFICATION,
  OFFER_STATUS,
  PACKAGE_DISTRIBUTION_BANDS,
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

function computeStats(values = []) {
  const valid = values
    .map((v) => Number(v))
    .filter((v) => Number.isFinite(v) && v > 0)
    .sort((a, b) => a - b);

  if (valid.length === 0) {
    return {
      count: 0,
      average: null,
      highest: null,
      lowest: null,
      median: null,
      total: 0,
    };
  }

  const sum = valid.reduce((acc, v) => acc + v, 0);
  const mid = Math.floor(valid.length / 2);
  const median =
    valid.length % 2 === 1
      ? valid[mid]
      : Math.round((valid[mid - 1] + valid[mid]) / 2);

  return {
    count: valid.length,
    average: Math.round(sum / valid.length),
    highest: valid[valid.length - 1],
    lowest: valid[0],
    median,
    total: sum,
  };
}

function extractOfferCtc(offer) {
  const pb = offer?.package_breakdown;
  if (pb && Number.isFinite(Number(pb.total_ctc)) && Number(pb.total_ctc) > 0) {
    return {
      total_ctc: Number(pb.total_ctc),
      fixed_ctc: Number(pb.fixed_ctc || 0) || null,
      variable_ctc: Number(pb.variable_ctc || 0) || null,
      joining_bonus: Number(pb.joining_bonus || 0) || null,
      retention_bonus: Number(pb.retention_bonus || 0) || null,
      other_components: Number(pb.other_components || 0) || null,
      currency: pb.currency || offer.currency || "INR",
    };
  }
  const fallbackTotal = Number(offer?.ctc || 0);
  if (Number.isFinite(fallbackTotal) && fallbackTotal > 0) {
    return {
      total_ctc: fallbackTotal,
      fixed_ctc: Number(offer?.fixed_compensation || 0) || null,
      variable_ctc: Number(offer?.variable_compensation || 0) || null,
      joining_bonus: Number(offer?.bonus || 0) || null,
      retention_bonus: null,
      other_components: null,
      currency: offer?.currency || "INR",
    };
  }
  return null;
}

function extractPlacementCtc(placement) {
  const ps = placement?.package_snapshot;
  if (!ps) return null;
  const total = Number(ps.total_ctc || 0);
  if (!Number.isFinite(total) || total <= 0) return null;
  return {
    total_ctc: total,
    fixed_ctc: Number(ps.fixed_ctc || 0) || null,
    variable_ctc: Number(ps.variable_ctc || 0) || null,
    joining_bonus: Number(ps.joining_bonus || 0) || null,
    retention_bonus: Number(ps.retention_bonus || 0) || null,
    other_components: Number(ps.other_components || 0) || null,
    currency: ps.currency || "INR",
  };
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

function parseFilters(filters = {}) {
  const startDate = parseOptionalDate(filters.start_date || filters.fromDate, "start_date");
  const endDate = parseOptionalDate(filters.end_date || filters.toDate, "end_date");
  if (startDate && endDate && endDate.getTime() < startDate.getTime()) {
    throw httpError(400, "end_date cannot precede start_date");
  }

  let placementType = null;
  const rawPType = filters.placement_type || filters.placementType;
  if (rawPType) {
    const upper = String(rawPType).trim().toUpperCase();
    if (!Object.values(PLACEMENT_TYPE).includes(upper)) {
      throw httpError(400, `Invalid placement_type: ${rawPType}`);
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

  const rawPopulation = String(filters.population_mode || "FINAL_PLACEMENT")
    .trim()
    .toUpperCase();
  const populationMode = rawPopulation === "OFFER" ? "OFFER" : "FINAL_PLACEMENT";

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
    startDate,
    endDate,
    populationMode,
  };
}

function buildDistribution(entries, bands = PACKAGE_DISTRIBUTION_BANDS) {
  const total = entries.length;
  let cumulative = 0;
  return bands.map((band) => {
    const matched = entries.filter(
      (e) => e.total_ctc >= band.min && e.total_ctc < band.max,
    );
    const count = matched.length;
    const studentCount = new Set(matched.map((m) => m.student_id)).size;
    const pct = total === 0 ? 0 : Number(((count / total) * 100).toFixed(2));
    cumulative = Number((cumulative + pct).toFixed(2));
    return {
      key: band.key,
      range: band.label,
      count,
      student_count: studentCount,
      percentage: pct,
      cumulative_percentage: Math.min(100, cumulative),
    };
  });
}

function aggregateByGroup(entries, getKey, getLabel) {
  const map = new Map();
  for (const e of entries) {
    const key = getKey(e);
    if (!map.has(key)) {
      map.set(key, {
        key,
        label: getLabel(e),
        entries: [],
        students: new Set(),
      });
    }
    const g = map.get(key);
    g.entries.push(e);
    g.students.add(e.student_id);
  }
  return Array.from(map.values())
    .map((g) => {
      const stats = computeStats(g.entries.map((x) => x.total_ctc));
      return {
        id: g.key,
        name: g.label,
        records_count: g.entries.length,
        students_count: g.students.size,
        average_package: stats.average,
        highest_package: stats.highest,
        lowest_package: stats.lowest,
        median_package: stats.median,
      };
    })
    .sort((a, b) => (b.average_package || 0) - (a.average_package || 0));
}

export async function getPackageAnalytics(filters = {}, actor = {}) {
  const instituteId = await authorizeAnalyticsActor(actor, filters);
  const parsed = parseFilters(filters);

  // 1. Students in scope (reusing S9-01/S9-02/S9-03 rules)
  const studentFilter = { institute_id: instituteId };
  if (parsed.academicYear) studentFilter.academic_year = String(parsed.academicYear).trim();
  if (parsed.batchVal) studentFilter.academic_batch = String(parsed.batchVal).trim();
  if (parsed.departmentId) studentFilter.branch_id = parsed.departmentId;
  if (parsed.courseId) studentFilter.degree_id = parsed.courseId;

  const hasStudentFilter = Boolean(
    parsed.academicYear || parsed.batchVal || parsed.departmentId || parsed.courseId,
  );
  const students = isModelActive(tbl_student, "find")
    ? await resolveQuery(tbl_student.find(studentFilter))
    : [];
  const studentMap = new Map(students.map((s) => [String(s._id), s]));

  function inStudentScope(sid) {
    if (!hasStudentFilter && studentMap.size === 0) return true;
    const s = studentMap.get(String(sid));
    if (!s) return false;
    return s.academic_status === ACADEMIC_STATUS.ACTIVE && s.student_status === STATUS.ACTIVE;
  }

  // Lookup names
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

  const drives = isModelActive(PlacementDrive, "find")
    ? await resolveQuery(PlacementDrive.find({ institute_id: instituteId }))
    : [];
  const driveNameMap = new Map(drives.map((d) => [String(d._id), d.name || String(d._id)]));

  // 2. Authoritative Offer Packages (S8-02)
  const offerQuery = { institute_id: instituteId };
  if (parsed.companyId) offerQuery.company_id = parsed.companyId;
  if (parsed.driveId) offerQuery.placement_drive_id = parsed.driveId;
  if (parsed.jobId) offerQuery.job_id = parsed.jobId;
  const offers = isModelActive(tbl_offer, "find")
    ? await resolveQuery(tbl_offer.find(offerQuery))
    : [];

  const validOfferEntries = [];
  for (const o of offers) {
    const sid = String(o.student_id);
    if (!inStudentScope(sid)) continue;
    if (
      [
        OFFER_STATUS.DECLINED,
        OFFER_STATUS.EXPIRED,
        OFFER_STATUS.WITHDRAWN,
        OFFER_STATUS.REVOKED,
        OFFER_STATUS.CANCELLED,
      ].includes(o.status)
    ) {
      continue;
    }
    if (!isWithinRange(o.issued_at || o.createdAt, parsed.startDate, parsed.endDate)) {
      continue;
    }
    const dreamCls = o.dream_company_type || DREAM_COMPANY_CLASSIFICATION.NORMAL;
    if (parsed.dreamType && dreamCls !== parsed.dreamType) continue;
    if (
      parsed.placementType &&
      String(o.employment_type || "").toUpperCase() !== parsed.placementType
    ) {
      continue;
    }

    const pkg = extractOfferCtc(o);
    if (!pkg) continue;

    const stu = studentMap.get(sid);
    validOfferEntries.push({
      record_id: String(o._id),
      student_id: sid,
      department_id: stu?.branch_id ? String(stu.branch_id) : "UNASSIGNED",
      department_name: stu?.branch_id
        ? branchNameMap.get(String(stu.branch_id)) || String(stu.branch_id)
        : "Unassigned",
      company_id: String(o.company_id),
      company_name: companyNameMap.get(String(o.company_id)) || String(o.company_id),
      drive_id: o.placement_drive_id ? String(o.placement_drive_id) : "UNASSIGNED",
      drive_name: o.placement_drive_id
        ? driveNameMap.get(String(o.placement_drive_id)) || String(o.placement_drive_id)
        : "Direct / Off-Drive",
      placement_type: String(o.employment_type || PLACEMENT_TYPE.FULL_TIME).toUpperCase(),
      dream_classification: dreamCls,
      academic_year: stu?.academic_year || "Unknown",
      ...pkg,
    });
  }

  // 3. Authoritative Final Placement Packages (S8-09 / S8-10 / S9-01 consistent)
  const placementQuery = { institute_id: instituteId };
  if (parsed.companyId) placementQuery.company_id = parsed.companyId;
  if (parsed.driveId) placementQuery.placement_drive_id = parsed.driveId;
  if (parsed.jobId) placementQuery.job_id = parsed.jobId;
  if (parsed.placementType) placementQuery.placement_type = parsed.placementType;
  const placements = isModelActive(tbl_placement_record, "find")
    ? await resolveQuery(tbl_placement_record.find(placementQuery))
    : [];

  const validPlacementEntries = [];
  for (const p of placements) {
    const sid = String(p.student_id);
    if (!inStudentScope(sid)) continue;
    const vStatus =
      p.verification_status ||
      (p.verified
        ? PLACEMENT_VERIFICATION_STATUS.VERIFIED
        : PLACEMENT_VERIFICATION_STATUS.PENDING);
    if (
      p.placement_status !== PLACEMENT_RECORD_STATUS.CONFIRMED ||
      [
        PLACEMENT_VERIFICATION_STATUS.REVOKED,
        PLACEMENT_VERIFICATION_STATUS.REJECTED,
      ].includes(vStatus)
    ) {
      continue;
    }
    if (!isWithinRange(p.placement_date || p.createdAt, parsed.startDate, parsed.endDate)) {
      continue;
    }
    const dreamCls = p.dream_company_type || DREAM_COMPANY_CLASSIFICATION.NORMAL;
    if (parsed.dreamType && dreamCls !== parsed.dreamType) continue;

    const pkg = extractPlacementCtc(p);
    if (!pkg) continue;

    const stu = studentMap.get(sid);
    validPlacementEntries.push({
      record_id: String(p._id),
      student_id: sid,
      department_id: stu?.branch_id ? String(stu.branch_id) : "UNASSIGNED",
      department_name: stu?.branch_id
        ? branchNameMap.get(String(stu.branch_id)) || p.department_snapshot || String(stu.branch_id)
        : p.department_snapshot || "Unassigned",
      company_id: String(p.company_id),
      company_name:
        companyNameMap.get(String(p.company_id)) ||
        p.company_name_snapshot ||
        String(p.company_id),
      drive_id: p.placement_drive_id ? String(p.placement_drive_id) : "UNASSIGNED",
      drive_name: p.placement_drive_id
        ? driveNameMap.get(String(p.placement_drive_id)) || String(p.placement_drive_id)
        : "Direct / Off-Drive",
      placement_type: String(p.placement_type || PLACEMENT_TYPE.FULL_TIME).toUpperCase(),
      dream_classification: dreamCls,
      academic_year: stu?.academic_year || "Unknown",
      ...pkg,
    });
  }

  // Choose active population for breakdowns while exposing BOTH counts in summary
  const activeEntries =
    parsed.populationMode === "OFFER" ? validOfferEntries : validPlacementEntries;

  // Currency check: primary currency vs multi-currency map
  const currencies = Array.from(new Set(activeEntries.map((e) => e.currency)));
  const primaryCurrency = currencies[0] || "INR";
  const singleCurrencyEntries = activeEntries.filter((e) => e.currency === primaryCurrency);

  const activeStats = computeStats(singleCurrencyEntries.map((e) => e.total_ctc));
  const offerStats = computeStats(validOfferEntries.map((e) => e.total_ctc));
  const placementStats = computeStats(validPlacementEntries.map((e) => e.total_ctc));

  const studentsWithOfferPkg = new Set(validOfferEntries.map((e) => e.student_id)).size;
  const placedStudentsWithPkg = new Set(validPlacementEntries.map((e) => e.student_id)).size;
  const activeDistinctStudents = new Set(singleCurrencyEntries.map((e) => e.student_id)).size;

  const components = {
    fixed_ctc: computeStats(singleCurrencyEntries.map((e) => e.fixed_ctc)),
    variable_ctc: computeStats(singleCurrencyEntries.map((e) => e.variable_ctc)),
    joining_bonus: computeStats(singleCurrencyEntries.map((e) => e.joining_bonus)),
    retention_bonus: computeStats(singleCurrencyEntries.map((e) => e.retention_bonus)),
    other_components: computeStats(singleCurrencyEntries.map((e) => e.other_components)),
  };

  return {
    population_mode: parsed.populationMode,
    currency: primaryCurrency,
    currencies_detected: currencies,
    summary: {
      averagePackage: activeStats.average,
      highestPackage: activeStats.highest,
      lowestPackage: activeStats.lowest,
      medianPackage: activeStats.median,
      totalPackageValue: activeStats.total,
      studentsWithPackage: activeDistinctStudents,
      offersWithPackage: validOfferEntries.length,
      studentsWithOfferPackage: studentsWithOfferPkg,
      placedStudentsWithPackage: placedStudentsWithPkg,
      offerPackageSummary: offerStats,
      placementPackageSummary: placementStats,
    },
    distribution: buildDistribution(singleCurrencyEntries),
    components,
    departmentWise: aggregateByGroup(
      singleCurrencyEntries,
      (e) => e.department_id,
      (e) => e.department_name,
    ),
    companyWise: aggregateByGroup(
      singleCurrencyEntries,
      (e) => e.company_id,
      (e) => e.company_name,
    ),
    driveWise: aggregateByGroup(
      singleCurrencyEntries,
      (e) => e.drive_id,
      (e) => e.drive_name,
    ),
    placementTypeWise: aggregateByGroup(
      singleCurrencyEntries,
      (e) => e.placement_type,
      (e) => e.placement_type,
    ),
    dreamClassificationWise: aggregateByGroup(
      singleCurrencyEntries,
      (e) => e.dream_classification,
      (e) => e.dream_classification,
    ),
    historicalTrend: aggregateByGroup(
      singleCurrencyEntries,
      (e) => e.academic_year,
      (e) => e.academic_year,
    ).sort((a, b) => String(a.name).localeCompare(String(b.name))),
    _entries: singleCurrencyEntries,
  };
}

export async function getPackageAnalyticsDrilldown(filters = {}, actor = {}) {
  const report = await getPackageAnalytics(filters, actor);
  const { _entries, ...publicReport } = report;
  const sanitizedRecords = _entries.slice(0, 200).map((e) => ({
    record_id: e.record_id,
    student_id: e.student_id,
    department_name: e.department_name,
    company_name: e.company_name,
    placement_type: e.placement_type,
    dream_classification: e.dream_classification,
    total_ctc: e.total_ctc,
    fixed_ctc: e.fixed_ctc,
    variable_ctc: e.variable_ctc,
    currency: e.currency,
  }));
  return {
    summary: publicReport.summary,
    population_mode: publicReport.population_mode,
    records: sanitizedRecords,
  };
}

export async function exportPackageAnalyticsCsv(filters = {}, actor = {}) {
  const report = await getPackageAnalytics(filters, actor);
  const headers = [
    "Dimension",
    "Name",
    "Records",
    "Students",
    "Average Package",
    "Highest Package",
    "Lowest Package",
    "Median Package",
  ];
  const lines = [headers.join(",")];
  lines.push(
    [
      "SUMMARY",
      escapeCsvCell(report.population_mode),
      report.population_mode === "OFFER"
        ? report.summary.offersWithPackage
        : report.summary.placedStudentsWithPackage,
      report.summary.studentsWithPackage,
      report.summary.averagePackage ?? "N/A",
      report.summary.highestPackage ?? "N/A",
      report.summary.lowestPackage ?? "N/A",
      report.summary.medianPackage ?? "N/A",
    ].join(","),
  );
  for (const d of report.departmentWise) {
    lines.push(
      [
        "DEPARTMENT",
        escapeCsvCell(d.name),
        d.records_count,
        d.students_count,
        d.average_package ?? "N/A",
        d.highest_package ?? "N/A",
        d.lowest_package ?? "N/A",
        d.median_package ?? "N/A",
      ].join(","),
    );
  }
  for (const c of report.companyWise) {
    lines.push(
      [
        "COMPANY",
        escapeCsvCell(c.name),
        c.records_count,
        c.students_count,
        c.average_package ?? "N/A",
        c.highest_package ?? "N/A",
        c.lowest_package ?? "N/A",
        c.median_package ?? "N/A",
      ].join(","),
    );
  }
  return lines.join("\n");
}
