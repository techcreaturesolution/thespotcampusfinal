import mongoose from "mongoose";
import tbl_student_readiness_score, {
  READINESS_CATEGORY_KEYS,
  tbl_student_readiness_history,
} from "./readiness.model.js";
import tbl_student from "../student/student.model.js";
import tbl_branch from "../branch/branch.model.js";
import tbl_degree from "../degree/degree.model.js";
import tbl_skill_gap_snapshot from "./skillGap.model.js";
import { getActiveReadinessConfig, getStudentReadinessProfile } from "./readiness.service.js";
import { getInstituteSkillGapAnalytics, getStudentSkillGapProfile, listTargetProfiles } from "./skillGap.service.js";
import { getCoordinatorRecommendationAnalytics, listStudentRecommendations } from "./recommendation.service.js";
import { getInstituteHistoricalAnalytics, getScoreTimeline } from "./scoreHistory.service.js";
import { toObjectId } from "../exam/aptitude.service.js";

const VIEWER_ROLES = new Set(["Admin", "TPO", "College", "Faculty"]);

function httpError(statusCode, message, code = null) {
  const err = new Error(message);
  err.statusCode = statusCode;
  if (code) err.code = code;
  return err;
}

function isModelActive(model, method = "find") {
  if (!model || typeof model[method] !== "function") return false;
  if (model[method].name !== method) return true;
  return mongoose.connection.readyState === 1;
}

async function resolveQuery(q) {
  if (!q) return q;
  if (typeof q.lean === "function") return await q.lean();
  return await q;
}

function resolveInstituteId(actor = {}, query = {}) {
  if (!actor || !actor.role) throw httpError(401, "Authentication required");
  if (!VIEWER_ROLES.has(actor.role)) {
    throw httpError(403, "Unauthorized TPO readiness analytics access");
  }
  const trustedInst = actor.instituteId || actor.collegeId || null;
  if (actor.role !== "Admin" && !trustedInst) {
    throw httpError(403, "Institute scope is not configured");
  }
  if (
    actor.role !== "Admin" &&
    trustedInst &&
    query.institute_id &&
    String(query.institute_id) !== String(trustedInst)
  ) {
    throw httpError(403, "Cross-institute readiness analytics access denied");
  }
  const inst = actor.role === "Admin" ? (query.institute_id || query.instituteId || trustedInst) : trustedInst;
  return inst ? toObjectId(inst, "institute_id") : null;
}

function csvSafeCell(val) {
  const str = String(val ?? "");
  const safe = /^[=+\-@]/.test(str) ? `'${str}` : str;
  return `"${safe.replace(/"/g, '""')}"`;
}

export async function getTpoReadinessAnalytics(query = {}, actor = {}, { exportAll = false } = {}) {
  const instituteId = resolveInstituteId(actor, query);
  const stuFilter = instituteId ? { $or: [{ institute_id: instituteId }, { college_id: instituteId }] } : {};
  if (query.branch_id) stuFilter.branch_id = query.branch_id;
  if (query.degree_id) stuFilter.degree_id = query.degree_id;
  if (query.academic_batch) stuFilter.academic_batch = query.academic_batch;
  if (query.academic_year) stuFilter.academic_year = query.academic_year;

  const histFilter = {
    snapshot_status: { $ne: "FAILED" },
    ...(instituteId ? { institute_id: instituteId } : {}),
  };
  if (query.from_date || query.to_date) {
    histFilter.calculated_at = {};
    if (query.from_date) histFilter.calculated_at.$gte = new Date(query.from_date);
    if (query.to_date) histFilter.calculated_at.$lte = new Date(query.to_date);
  }

  const [config, students, scoreDocs, historyDocs, branches, degrees, targetProfiles, targetGapSnaps, skillGapAn, recAn, histAn] =
    await Promise.all([
      getActiveReadinessConfig(instituteId),
      isModelActive(tbl_student, "find")
        ? resolveQuery(
            tbl_student
              .find(stuFilter)
              .select("student_name student_email branch_id degree_id academic_batch academic_year institute_id college_id"),
          )
        : [],
      isModelActive(tbl_student_readiness_score, "find")
        ? resolveQuery(
            tbl_student_readiness_score
              .find(instituteId ? { institute_id: instituteId } : {})
              .sort({ last_calculated_at: -1, updatedAt: -1 }),
          )
        : [],
      isModelActive(tbl_student_readiness_history, "find")
        ? resolveQuery(tbl_student_readiness_history.find(histFilter).sort({ calculated_at: -1 }))
        : [],
      isModelActive(tbl_branch, "find")
        ? resolveQuery(tbl_branch.find(instituteId ? { college_id: instituteId } : {}).select("branch_name branch_code"))
        : [],
      isModelActive(tbl_degree, "find")
        ? resolveQuery(tbl_degree.find(instituteId ? { college_id: instituteId } : {}).select("degree_name degree_code"))
        : [],
      listTargetProfiles({ institute_id: instituteId }, actor).catch(() => []),
      query.target_profile_code && isModelActive(tbl_skill_gap_snapshot, "find")
        ? resolveQuery(
            tbl_skill_gap_snapshot
              .find({
                target_profile_code: String(query.target_profile_code).toUpperCase(),
                ...(instituteId ? { institute_id: instituteId } : {}),
              })
              .sort({ calculated_at: -1 }),
          )
        : [],
      getInstituteSkillGapAnalytics(query, actor).catch(() => null),
      getCoordinatorRecommendationAnalytics(query, actor).catch(() => null),
      getInstituteHistoricalAnalytics(query, actor).catch(() => null),
    ]);

  const branchNameMap = new Map((branches || []).map((b) => [String(b._id), b.branch_name || b.branch_code || String(b._id)]));
  const degreeNameMap = new Map((degrees || []).map((d) => [String(d._id), d.degree_name || d.degree_code || String(d._id)]));

  // Select latest valid published snapshot per student (sort by last_calculated_at desc)
  const sortedScores = [...(scoreDocs || [])].sort(
    (a, b) => new Date(b.last_calculated_at || b.updatedAt || 0) - new Date(a.last_calculated_at || a.updatedAt || 0),
  );
  const scoreByStudent = new Map();
  for (const sc of sortedScores) {
    if (sc.calculation_status === "FAILED") continue;
    const sid = String(sc.student_id?._id || sc.student_id);
    if (!scoreByStudent.has(sid)) scoreByStudent.set(sid, sc);
  }

  const latestHistByStu = new Map();
  for (const h of historyDocs || []) {
    if (h.snapshot_status === "FAILED" || h.calculation_status === "FAILED") continue;
    const sid = String(h.student_id);
    if (!latestHistByStu.has(sid)) latestHistByStu.set(sid, h);
  }

  const studentMap = new Map((students || []).map((s) => [String(s._id), s]));
  const mergedRows = [];
  for (const stu of students || []) {
    const sid = String(stu._id);
    const sc = scoreByStudent.get(sid) || null;
    const h = latestHistByStu.get(sid) || null;
    const bId = stu.branch_id ? String(stu.branch_id) : "";
    const dId = stu.degree_id ? String(stu.degree_id) : "";

    mergedRows.push({
      student_id: stu._id,
      student_name: stu.student_name || "Student",
      student_email: stu.student_email || "",
      branch_id: bId,
      branch_name: bId ? branchNameMap.get(bId) || bId : "Unspecified",
      degree_id: dId,
      department_name: dId ? degreeNameMap.get(dId) || dId : "Unspecified",
      academic_batch: stu.academic_batch || "Unspecified",
      academic_year: stu.academic_year || "Unspecified",
      overall_score: sc?.overall_score ?? null,
      readiness_level: sc?.readiness_level || "Not Calculated",
      calculation_status: sc?.calculation_status || "NOT_CALCULATED",
      evidence_coverage_percentage: sc?.evidence_coverage_percentage ?? 0,
      category_breakdown: sc?.category_breakdown || [],
      config_version: sc?.config_version || config.config_version || 1,
      change_status: h?.change_status || "INITIAL",
      last_calculated_at: sc?.last_calculated_at || null,
    });
  }

  if ((students || []).length === 0 && scoreByStudent.size > 0) {
    for (const [sid, sc] of scoreByStudent.entries()) {
      if (studentMap.has(sid)) continue;
      const bId = sc.student_id?.branch_id ? String(sc.student_id.branch_id) : "";
      const dId = sc.student_id?.degree_id ? String(sc.student_id.degree_id) : "";
      mergedRows.push({
        student_id: sc.student_id?._id || sc.student_id,
        student_name: sc.student_id?.student_name || sid,
        student_email: sc.student_id?.student_email || "",
        branch_id: bId,
        branch_name: bId ? branchNameMap.get(bId) || bId : "Unspecified",
        degree_id: dId,
        department_name: dId ? degreeNameMap.get(dId) || dId : "Unspecified",
        academic_batch: sc.student_id?.academic_batch || "Unspecified",
        academic_year: sc.student_id?.academic_year || "Unspecified",
        overall_score: sc.overall_score ?? null,
        readiness_level: sc.readiness_level || "Insufficient Data",
        calculation_status: sc.calculation_status || "INSUFFICIENT_DATA",
        evidence_coverage_percentage: sc.evidence_coverage_percentage ?? 0,
        category_breakdown: sc.category_breakdown || [],
        config_version: sc.config_version || 1,
        change_status: latestHistByStu.get(sid)?.change_status || "INITIAL",
        last_calculated_at: sc.last_calculated_at || null,
      });
    }
  }

  const filtered = mergedRows.filter((row) => {
    if (query.readiness_level && row.readiness_level !== query.readiness_level) return false;
    if (query.min_score !== undefined && query.min_score !== "" && (row.overall_score === null || row.overall_score < Number(query.min_score))) {
      return false;
    }
    if (query.max_score !== undefined && query.max_score !== "" && (row.overall_score === null || row.overall_score > Number(query.max_score))) {
      return false;
    }
    if (query.from_date && (!row.last_calculated_at || new Date(row.last_calculated_at) < new Date(query.from_date))) {
      return false;
    }
    if (query.to_date && (!row.last_calculated_at || new Date(row.last_calculated_at) > new Date(query.to_date))) {
      return false;
    }
    return true;
  });

  const validScored = filtered.filter((r) => r.calculation_status === "CALCULATED" && r.overall_score !== null);
  const insufficientCount = filtered.filter((r) => r.calculation_status === "INSUFFICIENT_DATA").length;
  const notCalculatedCount = filtered.filter((r) => r.calculation_status === "NOT_CALCULATED").length;
  const avgScore =
    validScored.length > 0
      ? Number((validScored.reduce((s, r) => s + Number(r.overall_score), 0) / validScored.length).toFixed(2))
      : 0;

  const levelLabels = [...(config.levels || []).map((l) => l.label), "Insufficient Data"];
  const classificationDistribution = levelLabels.map((label) => {
    const count = filtered.filter((r) => r.readiness_level === label).length;
    const pct = filtered.length > 0 ? Number(((count / filtered.length) * 100).toFixed(2)) : 0;
    return { label, count, percentage: pct };
  });

  const aggregateBy = (fieldFn) => {
    const groups = new Map();
    for (const r of filtered) {
      const k = fieldFn(r) || "Unspecified";
      if (!groups.has(k)) groups.set(k, { group: k, total: 0, valid: 0, sum: 0, covSum: 0 });
      const g = groups.get(k);
      g.total += 1;
      g.covSum += Number(r.evidence_coverage_percentage || 0);
      if (r.calculation_status === "CALCULATED" && r.overall_score !== null) {
        g.valid += 1;
        g.sum += Number(r.overall_score);
      }
    }
    return [...groups.values()].map((g) => ({
      group: g.group,
      student_count: g.total,
      valid_count: g.valid,
      average_score: g.valid > 0 ? Number((g.sum / g.valid).toFixed(2)) : null,
      average_coverage: g.total > 0 ? Number((g.covSum / g.total).toFixed(2)) : 0,
    }));
  };

  const componentAnalytics = READINESS_CATEGORY_KEYS.map((key) => {
    const scores = [];
    let insufficient = 0;
    for (const r of filtered) {
      const cat = (r.category_breakdown || []).find((c) => c.key === key);
      if (!cat) continue;
      if (cat.score !== null && cat.score !== undefined && !cat.missing_data) {
        scores.push(Number(cat.score));
      } else {
        insufficient += 1;
      }
    }
    return {
      key,
      valid_count: scores.length,
      insufficient_count: insufficient,
      average_score: scores.length > 0 ? Number((scores.reduce((a, b) => a + b, 0) / scores.length).toFixed(2)) : null,
      highest_score: scores.length > 0 ? Math.max(...scores) : null,
      lowest_score: scores.length > 0 ? Math.min(...scores) : null,
    };
  });

  // Historical trends grouped by day across all matching snapshots (no 300-record cap)
  const trendBuckets = new Map();
  for (const h of historyDocs || []) {
    if (h.snapshot_status === "FAILED" || h.calculation_status !== "CALCULATED" || h.overall_score === null) continue;
    const day = h.calculated_at ? new Date(h.calculated_at).toISOString().slice(0, 10) : "Unknown";
    if (!trendBuckets.has(day)) {
      trendBuckets.set(day, { date: day, count: 0, sum: 0, improved: 0, declined: 0, config_changed: 0, config_versions: new Set() });
    }
    const b = trendBuckets.get(day);
    b.count += 1;
    b.sum += Number(h.overall_score);
    if (h.change_status === "IMPROVED") b.improved += 1;
    if (h.change_status === "DECLINED") b.declined += 1;
    if (h.config_changed) b.config_changed += 1;
    b.config_versions.add(h.config_version || 1);
  }
  const historicalTrends = [...trendBuckets.values()]
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((b) => ({
      date: b.date,
      snapshots: b.count,
      average_score: b.count > 0 ? Number((b.sum / b.count).toFixed(2)) : null,
      improved_count: b.improved,
      declined_count: b.declined,
      config_changed_count: b.config_changed,
      config_versions: [...b.config_versions],
    }));

  // Placement target analytics (separate from placement eligibility)
  const latestTargetByStu = new Map();
  for (const tg of targetGapSnaps || []) {
    const sid = String(tg.student_id);
    if (!latestTargetByStu.has(sid)) latestTargetByStu.set(sid, tg);
  }
  const targetList = [...latestTargetByStu.values()];
  const placementTargetAnalytics = query.target_profile_code
    ? {
        target_profile_code: String(query.target_profile_code).toUpperCase(),
        placement_eligibility_authoritative: false,
        students_evaluated: targetList.length,
        students_meeting_target: targetList.filter((t) => Number(t.readiness_match_percentage || 0) >= 70).length,
        students_needing_preparation: targetList.filter((t) => Number(t.readiness_match_percentage || 0) < 70).length,
        students_with_critical_gaps: targetList.filter((t) => Number(t.critical_gaps_count || 0) > 0).length,
      }
    : null;

  const page = Math.max(1, Number(query.page || 1));
  const limit = exportAll ? Math.max(1, filtered.length) : Math.min(100, Math.max(1, Number(query.limit || 20)));
  const pagedStudents = exportAll ? filtered : filtered.slice((page - 1) * limit, page * limit);

  return {
    config_version: config.config_version || 1,
    overview: {
      total_registered_students: filtered.length,
      students_with_valid_score: validScored.length,
      students_insufficient_evidence: insufficientCount,
      students_without_readiness: notCalculatedCount,
      average_institutional_score: avgScore,
      students_improving: filtered.filter((r) => r.change_status === "IMPROVED").length,
      students_declining: filtered.filter((r) => r.change_status === "DECLINED").length,
      students_needing_intervention: validScored.filter((r) => r.overall_score < 50 || r.readiness_level === "Needs Improvement").length,
    },
    classification_distribution: classificationDistribution,
    by_batch: aggregateBy((r) => r.academic_batch),
    by_academic_year: aggregateBy((r) => r.academic_year),
    by_branch: aggregateBy((r) => r.branch_name),
    by_department: aggregateBy((r) => r.department_name),
    component_analytics: componentAnalytics,
    historical_trends: historicalTrends,
    target_profiles: (targetProfiles || []).map((p) => ({ code: p.code, name: p.name })),
    placement_target_analytics: placementTargetAnalytics,
    skill_gap_analytics: skillGapAn,
    recommendation_analytics: recAn,
    historical_analytics: histAn,
    students: pagedStudents,
    pagination: { page, limit, total: filtered.length, pages: Math.max(1, Math.ceil(filtered.length / limit)) },
  };
}

export async function getTpoStudentReadinessDrilldown(studentId, actor = {}) {
  const instituteId = resolveInstituteId(actor, {});
  const sId = toObjectId(studentId, "student_id");

  if (isModelActive(tbl_student, "findById")) {
    const stu = await resolveQuery(tbl_student.findById(sId).select("institute_id college_id student_name student_email"));
    if (!stu) throw httpError(404, "Student not found");
    const stuInst = stu.institute_id || stu.college_id || null;
    if (actor.role !== "Admin" && (!stuInst || !instituteId || String(stuInst) !== String(instituteId))) {
      throw httpError(403, "Cross-institute student readiness drill-down denied");
    }
  }

  const [readinessProfile, timeline, skillGap, recommendations] = await Promise.all([
    getStudentReadinessProfile(sId, actor),
    getScoreTimeline(sId, { limit: 10 }, actor).catch(() => ({ timeline: [] })),
    getStudentSkillGapProfile(sId, {}, actor).catch(() => null),
    listStudentRecommendations(sId, {}, actor).catch(() => []),
  ]);

  return {
    student_id: sId,
    readiness: readinessProfile.readiness,
    timeline: timeline.timeline || [],
    skill_gap: skillGap?.snapshot || null,
    recommendations: recommendations || [],
  };
}

export async function exportTpoReadinessReportCsv(query = {}, actor = {}) {
  const data = await getTpoReadinessAnalytics(query, actor, { exportAll: true });
  const header = [
    "Student Name",
    "Email",
    "Department",
    "Branch",
    "Batch",
    "Academic Year",
    "Overall Score",
    "Readiness Level",
    "Status",
    "Evidence Coverage %",
    "Config Version",
  ];
  const lines = [
    `# Generated At: ${new Date().toISOString()} | Config Version: ${data.config_version} | Total Records: ${data.students.length}`,
    header.map(csvSafeCell).join(","),
    ...(data.students || []).map((r) =>
      [
        r.student_name,
        r.student_email,
        r.department_name,
        r.branch_name,
        r.academic_batch,
        r.academic_year,
        r.overall_score ?? "Insufficient Data",
        r.readiness_level,
        r.calculation_status,
        r.evidence_coverage_percentage,
        r.config_version,
      ]
        .map(csvSafeCell)
        .join(","),
    ),
  ];
  return lines.join("\n");
}
