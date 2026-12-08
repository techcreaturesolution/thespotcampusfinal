import mongoose from "mongoose";
import tbl_academic_semester_record, {
  ACADEMIC_RESULT_STATUSES,
  CONVERSION_FORMULAS,
  GRADING_SCALE_TYPES,
  tbl_academic_grading_rule,
} from "./academicPerformance.model.js";
import tbl_student from "../student/student.model.js";
import tbl_academic_history from "../academicProfile/academicHistory.model.js";
import tbl_audit_log from "../audit/auditLog.model.js";
import { toObjectId } from "../exam/aptitude.service.js";

const ADMIN_COORDINATOR_ROLES = new Set(["Admin", "College"]);
const VIEWER_ROLES = new Set(["Admin", "TPO", "College", "Faculty"]);

export const DEFAULT_ACADEMIC_SUBCOMPONENT_WEIGHTS = Object.freeze({
  ACAD_CGPA: 40,
  ACAD_SEMESTER: 20,
  ACAD_SUBJECT: 15,
  ACAD_BACKLOG: 15,
  ACAD_CONSISTENCY: 10,
});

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

function resolveInstituteId(actor = {}, payload = {}) {
  if (!actor || !actor.role) throw httpError(401, "Authentication required");
  const inst = payload.institute_id || payload.instituteId || actor.instituteId || actor.collegeId || null;
  if (actor.role !== "Admin" && actor.role !== "Student" && !inst) {
    throw httpError(403, "Institute scope is not configured");
  }
  if (
    actor.role !== "Admin" &&
    actor.instituteId &&
    payload.institute_id &&
    String(payload.institute_id) !== String(actor.instituteId)
  ) {
    throw httpError(403, "Cross-institute academic readiness access denied");
  }
  return inst ? toObjectId(inst, "institute_id") : null;
}

async function writeAuditSafe({ actor, action, targetId, details = {} }) {
  if (!isModelActive(tbl_audit_log, "create")) return;
  try {
    await tbl_audit_log.create({
      actor_id: actor?.userId || null,
      actor_role: actor?.role || "SYSTEM",
      action,
      entity_type: "ACADEMIC_PERFORMANCE",
      entity_id: targetId ? String(targetId) : null,
      details,
    });
  } catch {
    // Non-blocking
  }
}

// ==================== GRADING SCALE & NORMALIZATION ====================

export async function getActiveAcademicGradingRule(instituteId = null) {
  if (isModelActive(tbl_academic_grading_rule, "findOne")) {
    const instRule = instituteId
      ? await resolveQuery(tbl_academic_grading_rule.findOne({ institute_id: instituteId }))
      : null;
    if (instRule) return instRule;

    const globalRule = await resolveQuery(tbl_academic_grading_rule.findOne({ institute_id: null }));
    if (globalRule) return globalRule;
  }

  return {
    institute_id: instituteId || null,
    scale_type: "CGPA_10",
    max_scale: 10,
    conversion_formula: "LINEAR",
    multiplier: 10,
    offset: 0,
    backlog_penalty_per_active: 15,
    cleared_backlog_penalty: 3,
    min_semesters_for_consistency: 2,
    config_version: 1,
  };
}

export async function upsertAcademicGradingRule(payload = {}, actor = {}) {
  if (!ADMIN_COORDINATOR_ROLES.has(actor?.role)) {
    throw httpError(403, "Only Administrator or Academic & Training Coordinator can configure academic grading rules");
  }
  const instituteId = resolveInstituteId(actor, payload);

  if (payload.scale_type && !GRADING_SCALE_TYPES.includes(payload.scale_type)) {
    throw httpError(400, `Invalid scale_type: ${payload.scale_type}`);
  }
  if (payload.conversion_formula && !CONVERSION_FORMULAS.includes(payload.conversion_formula)) {
    throw httpError(400, `Invalid conversion_formula: ${payload.conversion_formula}`);
  }
  const maxScale = Number(payload.max_scale ?? (payload.scale_type === "GPA_4" ? 4 : payload.scale_type === "PERCENTAGE" ? 100 : 10));
  if (!Number.isFinite(maxScale) || maxScale <= 0 || maxScale > 100) {
    throw httpError(400, "max_scale must be between 1 and 100");
  }
  const multiplier = Number(payload.multiplier ?? (100 / maxScale));
  if (!Number.isFinite(multiplier) || multiplier <= 0) {
    throw httpError(400, "multiplier must be positive");
  }

  const existing = isModelActive(tbl_academic_grading_rule, "findOne")
    ? await resolveQuery(tbl_academic_grading_rule.findOne({ institute_id: instituteId }))
    : null;
  const nextVersion = Number(existing?.config_version || 0) + 1;

  const update = {
    institute_id: instituteId,
    scale_type: payload.scale_type || existing?.scale_type || "CGPA_10",
    max_scale: maxScale,
    conversion_formula: payload.conversion_formula || existing?.conversion_formula || "LINEAR",
    multiplier,
    offset: Number(payload.offset ?? existing?.offset ?? 0),
    backlog_penalty_per_active: Number(payload.backlog_penalty_per_active ?? existing?.backlog_penalty_per_active ?? 15),
    cleared_backlog_penalty: Number(payload.cleared_backlog_penalty ?? existing?.cleared_backlog_penalty ?? 3),
    min_semesters_for_consistency: Math.max(1, Number(payload.min_semesters_for_consistency ?? existing?.min_semesters_for_consistency ?? 2)),
    config_version: nextVersion,
    updated_by: actor.userId ? toObjectId(actor.userId, "userId") : null,
  };

  const saved = isModelActive(tbl_academic_grading_rule, "findOneAndUpdate")
    ? await tbl_academic_grading_rule.findOneAndUpdate(
        { institute_id: instituteId },
        update,
        { upsert: true, new: true },
      )
    : update;

  await writeAuditSafe({
    actor,
    action: "ACADEMIC_GRADING_RULE_UPDATED",
    targetId: saved?._id || instituteId,
    details: { scale_type: update.scale_type, max_scale: maxScale, config_version: nextVersion },
  });

  return saved;
}

export function normalizeAcademicScore(rawValue, rule = {}) {
  if (rawValue === null || rawValue === undefined || rawValue === "") return null;
  const val = Number(rawValue);
  const maxScale = Number(rule.max_scale || 10);
  if (!Number.isFinite(val) || val < 0 || val > maxScale) {
    return null;
  }

  const formula = rule.conversion_formula || "LINEAR";
  let normalized;
  if (formula === "DIRECT_PERCENTAGE" || rule.scale_type === "PERCENTAGE") {
    normalized = maxScale === 100 ? val : (val / maxScale) * 100;
  } else if (formula === "MULTIPLIER_MINUS_OFFSET") {
    normalized = val * Number(rule.multiplier || 10) - Number(rule.offset || 0);
  } else {
    normalized = (val / maxScale) * 100;
  }
  return Number(Math.min(100, Math.max(0, normalized)).toFixed(2));
}

// ==================== SUBCOMPONENT CALCULATIONS ====================

export function calculateCgpaPerformance(student = null, rule = {}) {
  if (!student) {
    return { score: null, raw_cgpa: null, percentage: null, missing_data: true, scale_type: rule.scale_type || "CGPA_10" };
  }
  if (student.cgpa !== undefined && student.cgpa !== null && Number(student.cgpa) >= 0) {
    const norm = normalizeAcademicScore(student.cgpa, rule);
    if (norm !== null) {
      return {
        score: norm,
        raw_cgpa: Number(student.cgpa),
        max_scale: Number(rule.max_scale || 10),
        scale_type: rule.scale_type || "CGPA_10",
        percentage: norm,
        missing_data: false,
      };
    }
  }
  if (student.percentage !== undefined && student.percentage !== null && Number(student.percentage) >= 0 && Number(student.percentage) <= 100) {
    const pct = Number(Number(student.percentage).toFixed(2));
    return {
      score: pct,
      raw_cgpa: null,
      max_scale: 100,
      scale_type: "PERCENTAGE",
      percentage: pct,
      missing_data: false,
    };
  }
  return { score: null, raw_cgpa: null, percentage: null, missing_data: true, scale_type: rule.scale_type || "CGPA_10" };
}

export function calculateSemesterPerformance(semesterRecords = [], academicHistory = [], rule = {}, method = "AVERAGE") {
  const deduped = new Map();

  for (const rec of semesterRecords || []) {
    if (rec.is_deleted) continue;
    if (rec.result_status && !["PUBLISHED", "FINALIZED"].includes(rec.result_status)) continue;
    const semKey = Number(rec.semester_number);
    if (!Number.isFinite(semKey) || semKey <= 0 || deduped.has(semKey)) continue;

    let norm = null;
    if (rec.percentage !== undefined && rec.percentage !== null && Number(rec.percentage) >= 0 && Number(rec.percentage) <= 100) {
      norm = Number(Number(rec.percentage).toFixed(2));
    } else if (rec.sgpa !== undefined && rec.sgpa !== null) {
      const semRule = rec.cgpa_scale ? { ...rule, max_scale: rec.cgpa_scale } : rule;
      norm = normalizeAcademicScore(rec.sgpa, semRule);
    }
    if (norm === null) continue;

    deduped.set(semKey, {
      semester_number: semKey,
      semester_label: rec.semester_label || `Sem ${semKey}`,
      sgpa: rec.sgpa ?? null,
      percentage: norm,
      credits: Number(rec.earned_credits || rec.total_credits || 1),
      source_id: String(rec._id || `sem_${semKey}`),
    });
  }

  // Fallback to tbl_academic_history SGPA/PERCENTAGE rows if not already covered
  for (const h of academicHistory || []) {
    if (h.is_deleted || h.status !== "COMPLETED") continue;
    if (!["SGPA", "PERCENTAGE", "CGPA"].includes(h.score_type)) continue;
    const semMatch = String(h.semester_or_year || "").match(/\d+/);
    const semKey = semMatch ? Number(semMatch[0]) : deduped.size + 100;
    if (deduped.has(semKey)) continue;

    const val = Number(h.score_value);
    if (!Number.isFinite(val)) continue;
    const norm = h.score_type === "PERCENTAGE"
      ? (val >= 0 && val <= 100 ? Number(val.toFixed(2)) : null)
      : normalizeAcademicScore(val, rule);
    if (norm === null) continue;

    deduped.set(semKey, {
      semester_number: semKey,
      semester_label: h.semester_or_year || `Stage ${semKey}`,
      sgpa: h.score_type === "SGPA" ? val : null,
      percentage: norm,
      credits: 1,
      source_id: String(h._id || `hist_${semKey}`),
    });
  }

  const semesters = [...deduped.values()].sort((a, b) => a.semester_number - b.semester_number);
  if (semesters.length === 0) {
    return { score: null, semesters: [], completed_count: 0, missing_data: true };
  }

  let score;
  if (method === "LATEST") {
    score = semesters[semesters.length - 1].percentage;
  } else if (method === "WEIGHTED_AVERAGE") {
    const totalW = semesters.reduce((s, x) => s + Number(x.credits || 1), 0);
    const sum = semesters.reduce((s, x) => s + x.percentage * Number(x.credits || 1), 0);
    score = totalW > 0 ? Number((sum / totalW).toFixed(2)) : null;
  } else {
    score = Number((semesters.reduce((s, x) => s + x.percentage, 0) / semesters.length).toFixed(2));
  }

  return { score, semesters, completed_count: semesters.length, missing_data: score === null };
}

export function calculateSubjectPerformance(semesterRecords = []) {
  const subjects = [];
  let passedCount = 0;
  let failedCount = 0;
  let pendingCount = 0;

  for (const rec of semesterRecords || []) {
    if (rec.is_deleted) continue;
    if (rec.result_status && !["PUBLISHED", "FINALIZED"].includes(rec.result_status)) continue;
    for (const sub of rec.subjects || []) {
      if (sub.result_status === "PENDING") {
        pendingCount += 1;
        continue;
      }
      if (sub.result_status === "FAIL") failedCount += 1;
      else passedCount += 1;

      if (sub.marks_obtained !== null && sub.marks_obtained !== undefined && Number(sub.max_marks) > 0) {
        const pct = Number(Math.min(100, Math.max(0, (Number(sub.marks_obtained) / Number(sub.max_marks)) * 100)).toFixed(2));
        subjects.push({
          subject_code: sub.subject_code,
          subject_name: sub.subject_name,
          percentage: pct,
          credits: Number(sub.credits ?? 1),
          result_status: sub.result_status,
        });
      }
    }
  }

  if (subjects.length === 0) {
    return {
      score: null,
      subject_count: 0,
      passed_subjects: passedCount,
      failed_subjects: failedCount,
      pending_subjects: pendingCount,
      credit_weighted: false,
      missing_data: true,
    };
  }

  const totalCredits = subjects.reduce((s, x) => s + Number(x.credits || 0), 0);
  const creditWeighted = totalCredits > 0;
  const score = creditWeighted
    ? Number((subjects.reduce((s, x) => s + x.percentage * Number(x.credits || 0), 0) / totalCredits).toFixed(2))
    : Number((subjects.reduce((s, x) => s + x.percentage, 0) / subjects.length).toFixed(2));

  return {
    score,
    subject_count: subjects.length,
    passed_subjects: passedCount,
    failed_subjects: failedCount,
    pending_subjects: pendingCount,
    credit_weighted: creditWeighted,
    missing_data: false,
  };
}

export function calculateBacklogPerformance(student = null, semesterRecords = [], rule = {}) {
  const activeSet = new Set();
  const clearedSet = new Set();
  let semActiveSum = 0;
  let semClearedSum = 0;
  let hasBacklogEvidence = false;

  for (const rec of semesterRecords || []) {
    if (rec.is_deleted) continue;
    if (rec.result_status && !["PUBLISHED", "FINALIZED"].includes(rec.result_status)) continue;
    hasBacklogEvidence = true;
    semActiveSum += Number(rec.active_backlogs || 0);
    semClearedSum += Number(rec.cleared_backlogs || 0);

    for (const sub of rec.subjects || []) {
      if (sub.result_status === "PENDING") continue;
      if (sub.is_backlog || sub.result_status === "FAIL") {
        const key = String(sub.subject_code || sub.subject_name).toUpperCase();
        if (sub.backlog_cleared) {
          clearedSet.add(key);
          activeSet.delete(key);
        } else {
          activeSet.add(key);
        }
      }
    }
  }

  const studentActive =
    student && student.student_total_backlog !== undefined && student.student_total_backlog !== null && student.student_total_backlog !== ""
      ? Number(student.student_total_backlog)
      : null;
  if (studentActive !== null && Number.isFinite(studentActive)) {
    hasBacklogEvidence = true;
  }

  if (!hasBacklogEvidence) {
    return {
      score: null,
      active_backlogs: 0,
      cleared_backlogs: 0,
      historical_backlogs: 0,
      missing_data: true,
    };
  }

  const activeCount = Math.max(activeSet.size, semActiveSum, Number.isFinite(studentActive) ? studentActive : 0);
  const clearedCount = Math.max(clearedSet.size, semClearedSum);
  const activePenalty = Number(rule.backlog_penalty_per_active ?? 15);
  const clearedPenalty = Number(rule.cleared_backlog_penalty ?? 3);

  const rawScore = 100 - activeCount * activePenalty - clearedCount * clearedPenalty;
  const score = Number(Math.min(100, Math.max(0, rawScore)).toFixed(2));

  return {
    score,
    active_backlogs: activeCount,
    cleared_backlogs: clearedCount,
    historical_backlogs: activeCount + clearedCount,
    missing_data: false,
  };
}

export function calculateAcademicConsistency(semesterPerf = {}, rule = {}) {
  const sems = semesterPerf.semesters || [];
  const minSems = Number(rule.min_semesters_for_consistency ?? 2);
  if (sems.length < minSems) {
    return {
      score: null,
      trend: "INSUFFICIENT_HISTORY",
      delta: 0,
      variation: 0,
      missing_data: true,
    };
  }

  const vals = sems.map((s) => s.percentage);
  const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
  const variance = vals.reduce((a, b) => a + (b - mean) ** 2, 0) / vals.length;
  const stdDev = Number(Math.sqrt(variance).toFixed(2));
  const delta = Number((vals[vals.length - 1] - vals[0]).toFixed(2));

  let trend = "STABLE";
  if (delta >= 3) trend = "IMPROVING";
  else if (delta <= -3) trend = "DECLINING";

  // Low variation + non-declining trend = high consistency score (0..100)
  const penalty = stdDev * 1.5 + (trend === "DECLINING" ? Math.min(20, Math.abs(delta)) : 0);
  const bonus = trend === "IMPROVING" ? Math.min(10, delta * 0.5) : 0;
  const score = Number(Math.min(100, Math.max(0, 100 - penalty + bonus)).toFixed(2));

  return {
    score,
    trend,
    delta,
    variation: stdDev,
    missing_data: false,
  };
}

export function calculateAcademicCompletion(student = null, semesterRecords = []) {
  const completedSemesters = (semesterRecords || []).filter(
    (r) => !r.is_deleted && ["PUBLISHED", "FINALIZED"].includes(r.result_status),
  ).length;
  const currentSem = student?.student_current_sem ? Number(String(student.student_current_sem).match(/\d+/)?.[0] || 0) : 0;
  return {
    completed_semesters: completedSemesters,
    current_semester: currentSem || null,
    academic_status: student?.academic_status || "ACTIVE",
    graduation_year: student?.expected_graduation_year || null,
  };
}

// ==================== ORCHESTRATOR & READINESS INTEGRATION ====================

export async function evaluateAcademicPerformance(studentId, options = {}) {
  const sId = toObjectId(studentId, "student_id");
  const student = options.student
    ? options.student
    : isModelActive(tbl_student, "findById")
      ? await resolveQuery(tbl_student.findById(sId))
      : null;

  const resolvedInst = options.instituteId || student?.institute_id || student?.college_id || null;

  const [rule, semesterRecords, academicHistory] = await Promise.all([
    options.gradingRule ? options.gradingRule : getActiveAcademicGradingRule(resolvedInst),
    options.semesterRecords
      ? options.semesterRecords
      : isModelActive(tbl_academic_semester_record, "find")
        ? await resolveQuery(tbl_academic_semester_record.find({ student_id: sId, is_deleted: false }).sort({ semester_number: 1 }))
        : [],
    options.academicHistory
      ? options.academicHistory
      : isModelActive(tbl_academic_history, "find")
        ? await resolveQuery(tbl_academic_history.find({ student_id: sId, is_deleted: false }).sort({ start_year: 1 }))
        : [],
  ]);

  const cgpaSummary = calculateCgpaPerformance(student, rule);
  const semesterPerf = calculateSemesterPerformance(semesterRecords, academicHistory, rule, options.semesterMethod || "AVERAGE");
  const subjectPerf = calculateSubjectPerformance(semesterRecords);
  const backlogSummary = calculateBacklogPerformance(student, semesterRecords, rule);
  const consistency = calculateAcademicConsistency(semesterPerf, rule);
  const completion = calculateAcademicCompletion(student, semesterRecords);

  const weights = options.weights || DEFAULT_ACADEMIC_SUBCOMPONENT_WEIGHTS;
  const subcomponents = [
    { key: "ACAD_CGPA", name: "CGPA Performance", weight: Number(weights.ACAD_CGPA ?? 40), score: cgpaSummary.score, missing_data: cgpaSummary.missing_data },
    { key: "ACAD_SEMESTER", name: "Semester Performance", weight: Number(weights.ACAD_SEMESTER ?? 20), score: semesterPerf.score, missing_data: semesterPerf.missing_data },
    { key: "ACAD_SUBJECT", name: "Subject Performance", weight: Number(weights.ACAD_SUBJECT ?? 15), score: subjectPerf.score, missing_data: subjectPerf.missing_data },
    { key: "ACAD_BACKLOG", name: "Backlog Performance", weight: Number(weights.ACAD_BACKLOG ?? 15), score: backlogSummary.score, missing_data: backlogSummary.missing_data },
    { key: "ACAD_CONSISTENCY", name: "Academic Consistency", weight: Number(weights.ACAD_CONSISTENCY ?? 10), score: consistency.score, missing_data: consistency.missing_data },
  ];

  const available = subcomponents.filter((s) => s.score !== null && !s.missing_data && s.weight > 0);
  const totalAvailWeight = available.reduce((sum, s) => sum + s.weight, 0);
  const overallAcademicScore =
    totalAvailWeight > 0
      ? Number((available.reduce((sum, s) => sum + s.score * s.weight, 0) / totalAvailWeight).toFixed(2))
      : null;

  const evidenceCoveragePct = Number(((available.length / subcomponents.length) * 100).toFixed(2));

  return {
    student_id: sId,
    overall_academic_score: overallAcademicScore,
    evidence_coverage_percentage: evidenceCoveragePct,
    subcomponent_breakdown: subcomponents,
    cgpa_summary: cgpaSummary,
    semester_performance: semesterPerf,
    subject_performance: subjectPerf,
    backlog_summary: backlogSummary,
    consistency,
    completion,
    grading_rule: rule,
    source_record_ids: [
      ...(student?._id ? [`student:${student._id}`] : []),
      ...(semesterRecords || []).map((r) => `semester:${r._id || r.semester_number}`),
    ],
  };
}

export async function getAcademicReadinessProfile(studentId, actor = {}) {
  if (!actor || !actor.role) throw httpError(401, "Authentication required");
  const targetId = actor.role === "Student" ? actor.userId : studentId;
  if (actor.role === "Student" && studentId && String(studentId) !== String(actor.userId)) {
    throw httpError(403, "Students can only view their own academic readiness score");
  }
  if (actor.role !== "Student" && !VIEWER_ROLES.has(actor.role)) {
    throw httpError(403, "Unauthorized academic readiness access");
  }
  return evaluateAcademicPerformance(targetId, { instituteId: actor.instituteId || actor.collegeId || null });
}

export async function upsertAcademicSemesterRecord(studentId, payload = {}, actor = {}) {
  if (!ADMIN_COORDINATOR_ROLES.has(actor?.role)) {
    throw httpError(403, "Only Administrator or Academic & Training Coordinator can record semester results");
  }
  const instituteId = resolveInstituteId(actor, payload);
  const sId = toObjectId(studentId, "student_id");
  const semNum = Number(payload.semester_number);
  if (!Number.isInteger(semNum) || semNum < 1 || semNum > 16) {
    throw httpError(400, "Valid semester_number (1-16) is required");
  }
  if (payload.result_status && !ACADEMIC_RESULT_STATUSES.includes(payload.result_status)) {
    throw httpError(400, `Invalid result_status: ${payload.result_status}`);
  }
  const scale = Number(payload.cgpa_scale ?? 10);
  if (payload.sgpa !== undefined && payload.sgpa !== null && (Number(payload.sgpa) < 0 || Number(payload.sgpa) > scale)) {
    throw httpError(400, `SGPA must be between 0 and ${scale}`);
  }
  if (payload.percentage !== undefined && payload.percentage !== null && (Number(payload.percentage) < 0 || Number(payload.percentage) > 100)) {
    throw httpError(400, "Percentage must be between 0 and 100");
  }

  const update = {
    student_id: sId,
    institute_id: instituteId,
    academic_year: String(payload.academic_year || "").trim(),
    semester_number: semNum,
    semester_label: String(payload.semester_label || `Semester ${semNum}`).trim(),
    sgpa: payload.sgpa ?? null,
    cgpa_scale: scale,
    percentage: payload.percentage ?? null,
    total_credits: Number(payload.total_credits ?? 0),
    earned_credits: Number(payload.earned_credits ?? 0),
    result_status: payload.result_status || "PUBLISHED",
    subjects: Array.isArray(payload.subjects) ? payload.subjects : [],
    active_backlogs: Number(payload.active_backlogs ?? 0),
    cleared_backlogs: Number(payload.cleared_backlogs ?? 0),
    updated_by: actor.userId ? toObjectId(actor.userId, "userId") : null,
    is_deleted: false,
  };

  const saved = isModelActive(tbl_academic_semester_record, "findOneAndUpdate")
    ? await tbl_academic_semester_record.findOneAndUpdate(
        { student_id: sId, semester_number: semNum, is_deleted: false },
        update,
        { upsert: true, new: true },
      )
    : update;

  await writeAuditSafe({
    actor,
    action: "ACADEMIC_SEMESTER_RECORD_UPDATED",
    targetId: saved?._id || sId,
    details: { student_id: String(sId), semester_number: semNum, result_status: update.result_status },
  });

  import("./readiness.service.js")
    .then(({ enqueueReadinessRecalculation }) =>
      enqueueReadinessRecalculation({
        studentId: sId,
        instituteId,
        triggerSource: "ACADEMIC_RECORD_UPDATED",
        idempotencyKey: `academic_sem:${String(sId)}:${semNum}:${Math.floor(Date.now() / 60000)}`,
      }),
    )
    .catch(() => {});

  return saved;
}
