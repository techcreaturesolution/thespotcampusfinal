import mongoose from "mongoose";
import tbl_student_readiness_score, {
  DEFAULT_READINESS_CATEGORIES,
  DEFAULT_READINESS_LEVELS,
  READINESS_CATEGORY_KEYS,
  tbl_readiness_config,
  tbl_readiness_recalc_job,
  tbl_student_readiness_history,
} from "./readiness.model.js";
import tbl_student from "../student/student.model.js";
import tbl_paper from "../exam/paper.model.js";
import tbl_prep_testattempt from "../preparation/mocktest/testattempt.model.js";
import { tbl_coding_practice_submission } from "../codingProblem/codingProblem.model.js";
import tbl_interview_feedback from "../interview/interviewFeedback.model.js";
import {
  tbl_training_attendance,
  tbl_training_progress,
} from "../training/training.model.js";
import { computeAttendanceMetrics } from "../training/training.service.js";
import { tbl_assignment_submission } from "../assignment/assignment.model.js";
import tbl_audit_log from "../audit/auditLog.model.js";
import { toObjectId } from "../exam/aptitude.service.js";
import {
  aggregateCategoryScoresFromComponents,
  getActiveScoreComponents,
} from "./scoreComponent.service.js";
import { evaluateAcademicPerformance } from "./academicPerformance.service.js";
import { evaluateTechnicalSkills } from "./technicalSkill.service.js";
import { evaluateAptitudePerformance } from "./aptitudePerformance.service.js";
import { evaluateCodingPerformance } from "./codingPerformance.service.js";
import { evaluateInterviewReadiness } from "./interviewReadiness.service.js";

const COORDINATOR_ROLES = new Set(["Admin", "TPO", "College"]);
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

function resolveInstituteId(actor = {}, payload = {}) {
  if (!actor || !actor.role) throw httpError(401, "Authentication required");
  const inst = payload.institute_id || payload.instituteId || actor.instituteId || actor.collegeId || null;
  if (actor.role !== "Admin" && actor.role !== "Student" && !inst) {
    throw httpError(403, "Institute scope is not configured");
  }
  if (actor.role !== "Admin" && actor.instituteId && payload.institute_id && String(payload.institute_id) !== String(actor.instituteId)) {
    throw httpError(403, "Cross-institute readiness access denied");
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
      entity_type: "READINESS_SCORE",
      entity_id: targetId ? String(targetId) : null,
      details,
    });
  } catch {
    // Non-blocking
  }
}

// ==================== CONFIGURATION SERVICE ====================

export async function getActiveReadinessConfig(instituteId = null) {
  if (isModelActive(tbl_readiness_config, "findOne")) {
    const instCfg = instituteId
      ? await resolveQuery(
          tbl_readiness_config.findOne({ institute_id: instituteId, is_active: true }).sort({ config_version: -1 }),
        )
      : null;
    if (instCfg) return instCfg;

    const globalCfg = await resolveQuery(
      tbl_readiness_config.findOne({ institute_id: null, is_active: true }).sort({ config_version: -1 }),
    );
    if (globalCfg) return globalCfg;
  }

  return {
    institute_id: instituteId || null,
    config_version: 1,
    is_active: true,
    effective_date: new Date(),
    min_overall_evidence_categories: 2,
    categories: DEFAULT_READINESS_CATEGORIES.map((c) => ({ ...c })),
    levels: DEFAULT_READINESS_LEVELS.map((l) => ({ ...l })),
  };
}

export async function upsertReadinessConfig(payload = {}, actor = {}) {
  if (!COORDINATOR_ROLES.has(actor?.role)) {
    throw httpError(403, "Only Admin, TPO, or Academic & Training Coordinator can update readiness configuration");
  }
  const instituteId = resolveInstituteId(actor, payload);

  const categories = Array.isArray(payload.categories) ? payload.categories : [];
  if (categories.length === 0) {
    throw httpError(400, "categories array is required");
  }

  const seenKeys = new Set();
  let activeWeightSum = 0;
  for (const c of categories) {
    if (!READINESS_CATEGORY_KEYS.includes(c.key)) {
      throw httpError(400, `Unsupported readiness category key: ${c.key}`);
    }
    if (seenKeys.has(c.key)) {
      throw httpError(400, `Duplicate readiness category key: ${c.key}`);
    }
    seenKeys.add(c.key);
    const w = Number(c.weight ?? 0);
    if (!Number.isFinite(w) || w < 0 || w > 100) {
      throw httpError(400, `Invalid weight for ${c.key}`);
    }
    if (c.enabled !== false) activeWeightSum += w;
  }

  if (Number(activeWeightSum.toFixed(2)) !== 100) {
    throw httpError(400, `Active category weights must sum to 100% (got ${activeWeightSum}%)`, "INVALID_WEIGHT_SUM");
  }

  const levels = Array.isArray(payload.levels) && payload.levels.length > 0
    ? payload.levels
    : DEFAULT_READINESS_LEVELS.map((l) => ({ ...l }));

  for (const lvl of levels) {
    if (!lvl.label || Number(lvl.min_score) > Number(lvl.max_score)) {
      throw httpError(400, "Invalid readiness level threshold range");
    }
  }

  const latest = isModelActive(tbl_readiness_config, "findOne")
    ? await resolveQuery(tbl_readiness_config.findOne({ institute_id: instituteId }).sort({ config_version: -1 }))
    : null;
  const nextVersion = (latest?.config_version || 0) + 1;

  if (isModelActive(tbl_readiness_config, "updateMany")) {
    await tbl_readiness_config.updateMany(
      { institute_id: instituteId, is_active: true },
      { $set: { is_active: false } },
    );
  }

  const created = await tbl_readiness_config.create({
    institute_id: instituteId,
    config_version: nextVersion,
    is_active: true,
    effective_date: payload.effective_date ? new Date(payload.effective_date) : new Date(),
    min_overall_evidence_categories: Math.max(1, Number(payload.min_overall_evidence_categories || 2)),
    categories,
    levels,
    updated_by: actor.userId ? toObjectId(actor.userId, "userId") : null,
  });

  await writeAuditSafe({
    actor,
    action: "READINESS_CONFIG_UPDATED",
    targetId: created._id,
    details: { config_version: nextVersion, activeWeightSum },
  });

  return created;
}

// ==================== EVIDENCE & PURE CALCULATION ENGINE ====================

function applyAttemptPolicy(scores = [], policy = "AVERAGE") {
  const valid = scores.filter((s) => Number.isFinite(s)).map((s) => Math.min(100, Math.max(0, s)));
  if (valid.length === 0) return null;
  if (policy === "BEST") return Number(Math.max(...valid).toFixed(2));
  if (policy === "LATEST") return Number(valid[valid.length - 1].toFixed(2));
  return Number((valid.reduce((acc, v) => acc + v, 0) / valid.length).toFixed(2));
}

function dedupeByEntity(records = [], keyFn, scoreFn, policy = "BEST") {
  const grouped = new Map();
  for (const r of records) {
    const score = scoreFn(r);
    if (score === null || !Number.isFinite(score)) continue;
    const k = keyFn(r);
    if (!grouped.has(k)) grouped.set(k, []);
    grouped.get(k).push(score);
  }
  const out = [];
  for (const vals of grouped.values()) {
    const aggregated = applyAttemptPolicy(vals, policy);
    if (aggregated !== null) out.push(aggregated);
  }
  return out;
}

export async function collectStudentReadinessEvidence(studentId) {
  const sId = toObjectId(studentId, "student_id");

  const [student, papers, prepAttempts, codingSubs, interviewFeedbacks, trainingProgress, trainingAtt, assignSubs] =
    await Promise.all([
      isModelActive(tbl_student, "findById") ? resolveQuery(tbl_student.findById(sId)) : null,
      isModelActive(tbl_paper, "find")
        ? resolveQuery(tbl_paper.find({ student_id: sId, evaluation_status: "evaluated" }).sort({ createdAt: 1 }))
        : [],
      isModelActive(tbl_prep_testattempt, "find")
        ? resolveQuery(tbl_prep_testattempt.find({ student_id: sId }).sort({ createdAt: 1 }))
        : [],
      isModelActive(tbl_coding_practice_submission, "find")
        ? resolveQuery(tbl_coding_practice_submission.find({ student_id: sId }).sort({ createdAt: 1 }))
        : [],
      isModelActive(tbl_interview_feedback, "find")
        ? resolveQuery(tbl_interview_feedback.find({ student_id: sId }).sort({ createdAt: 1 }))
        : [],
      isModelActive(tbl_training_progress, "find")
        ? resolveQuery(tbl_training_progress.find({ student_id: sId }).sort({ updatedAt: 1 }))
        : [],
      isModelActive(tbl_training_attendance, "find")
        ? resolveQuery(tbl_training_attendance.find({ student_id: sId }))
        : [],
      isModelActive(tbl_assignment_submission, "find")
        ? resolveQuery(tbl_assignment_submission.find({ student_id: sId, marks_obtained: { $ne: null } }))
        : [],
    ]);

  // Normalize each source into 0-100 score arrays
  const aptitudeScores = [
    ...dedupeByEntity(
      papers || [],
      (p) => String(p.exam_id),
      (p) => (p.percentage !== undefined && p.percentage !== null ? Number(p.percentage) : null),
      "BEST",
    ),
    ...dedupeByEntity(
      prepAttempts || [],
      (a) => String(a.test_id || a._id),
      (a) => (a.percentage !== undefined ? Number(a.percentage) : a.total_marks ? (Number(a.score || 0) / Number(a.total_marks)) * 100 : null),
      "BEST",
    ),
  ];

  const codingScores = dedupeByEntity(
    codingSubs || [],
    (s) => String(s.problem_id || s._id),
    (s) => (s.score !== undefined && s.score !== null ? Number(s.score) : s.passed_test_cases && s.total_test_cases ? (s.passed_test_cases / s.total_test_cases) * 100 : null),
    "BEST",
  );

  const interviewScores = (interviewFeedbacks || [])
    .map((f) => {
      if (f.overall_score !== undefined && f.overall_score !== null) return Number(f.overall_score);
      if (f.overall_rating !== undefined && f.overall_rating !== null) return Number(f.overall_rating) * 20;
      return null;
    })
    .filter((v) => v !== null && Number.isFinite(v));

  const communicationScores = (interviewFeedbacks || [])
    .map((f) => {
      if (f.communication_score !== undefined && f.communication_score !== null) return Number(f.communication_score);
      if (f.communication_rating !== undefined && f.communication_rating !== null) return Number(f.communication_rating) * 20;
      return null;
    })
    .filter((v) => v !== null && Number.isFinite(v));

  const technicalScores = (interviewFeedbacks || [])
    .map((f) => {
      if (f.technical_score !== undefined && f.technical_score !== null) return Number(f.technical_score);
      if (f.technical_rating !== undefined && f.technical_rating !== null) return Number(f.technical_rating) * 20;
      return null;
    })
    .filter((v) => v !== null && Number.isFinite(v));

  const trainingScores = [];
  for (const tp of trainingProgress || []) {
    if (tp.overall_progress !== undefined && tp.overall_progress !== null) {
      trainingScores.push(Number(tp.overall_progress));
    }
  }
  if ((trainingAtt || []).length > 0) {
    trainingScores.push(computeAttendanceMetrics(trainingAtt).attendance_percentage);
  }

  const academicScores = [];
  if (student) {
    if (student.cgpa !== undefined && student.cgpa !== null && Number(student.cgpa) > 0) {
      academicScores.push(Math.min(100, Number(student.cgpa) * 10));
    } else if (student.percentage !== undefined && student.percentage !== null && Number(student.percentage) > 0) {
      academicScores.push(Math.min(100, Number(student.percentage)));
    }
  }

  const placementPrepScores = (assignSubs || [])
    .map((s) => (s.marks_obtained !== null && s.marks_obtained !== undefined ? Math.min(100, Number(s.marks_obtained)) : null))
    .filter((v) => v !== null && Number.isFinite(v));

  return {
    student,
    rawSources: {
      student,
      papers,
      prepAttempts,
      codingSubs,
      interviewFeedbacks,
      trainingProgress,
      trainingAtt,
      assignSubs,
    },
    evidenceByCategory: {
      APTITUDE: aptitudeScores,
      TECHNICAL: technicalScores.length > 0 ? technicalScores : aptitudeScores.slice(0, 0),
      CODING: codingScores,
      COMMUNICATION: communicationScores,
      TRAINING: trainingScores,
      INTERVIEW: interviewScores,
      ACADEMIC: academicScores,
      PLACEMENT_PREPARATION: placementPrepScores,
    },
  };
}

export function classifyReadinessLevel(score, levels = DEFAULT_READINESS_LEVELS) {
  if (score === null || score === undefined || !Number.isFinite(score)) {
    return "Insufficient Data";
  }
  for (const lvl of levels) {
    if (score >= Number(lvl.min_score) && score <= Number(lvl.max_score)) {
      return lvl.label;
    }
  }
  return score >= 85 ? "Highly Ready" : score >= 70 ? "Ready" : score >= 50 ? "Developing" : "Needs Improvement";
}

export function computeReadinessScoreFromEvidence(evidenceByCategory = {}, config = {}) {
  const categories = (config.categories || DEFAULT_READINESS_CATEGORIES).filter((c) => c.enabled !== false);
  const levels = config.levels || DEFAULT_READINESS_LEVELS;
  const minCategories = Number(config.min_overall_evidence_categories ?? 2);

  let weightedSum = 0;
  let applicableWeightSum = 0;
  let categoriesWithEvidence = 0;
  const missingCategories = [];
  const breakdown = [];
  let forceInsufficient = false;

  for (const cat of categories) {
    const rawScores = Array.isArray(evidenceByCategory[cat.key]) ? evidenceByCategory[cat.key] : [];
    const hasEnoughEvidence = rawScores.length >= Number(cat.min_evidence_count ?? 1) && rawScores.length > 0;

    if (!hasEnoughEvidence) {
      missingCategories.push(cat.key);
      if (cat.missing_data_policy === "TREAT_AS_ZERO") {
        applicableWeightSum += Number(cat.weight || 0);
        breakdown.push({
          key: cat.key,
          name: cat.name,
          weight: Number(cat.weight || 0),
          score: 0,
          evidence_count: rawScores.length,
          missing_data: true,
          status: "TREATED_AS_ZERO",
        });
      } else {
        if (cat.missing_data_policy === "MINIMUM_EVIDENCE_REQUIRED") {
          forceInsufficient = true;
        }
        breakdown.push({
          key: cat.key,
          name: cat.name,
          weight: Number(cat.weight || 0),
          score: null,
          evidence_count: rawScores.length,
          missing_data: true,
          status: "INSUFFICIENT_DATA",
        });
      }
      continue;
    }

    categoriesWithEvidence += 1;
    const catScore = applyAttemptPolicy(rawScores, cat.attempt_policy || "AVERAGE");
    const bounded = Math.min(Number(cat.max_score ?? 100), Math.max(Number(cat.min_score ?? 0), catScore));
    weightedSum += bounded * Number(cat.weight || 0);
    applicableWeightSum += Number(cat.weight || 0);

    breakdown.push({
      key: cat.key,
      name: cat.name,
      weight: Number(cat.weight || 0),
      score: bounded,
      evidence_count: rawScores.length,
      missing_data: false,
      status: "CALCULATED",
    });
  }

  const coveragePct =
    categories.length > 0 ? Number(((categoriesWithEvidence / categories.length) * 100).toFixed(2)) : 0;
  const minCoverage = Number(config.min_coverage_percentage ?? 0);

  const includedComponents = breakdown.filter((b) => b.status === "CALCULATED" || b.status === "TREATED_AS_ZERO").map((b) => b.key);
  const excludedComponents = breakdown.filter((b) => b.status === "INSUFFICIENT_DATA").map((b) => b.key);

  if (forceInsufficient || categoriesWithEvidence < minCategories || coveragePct < minCoverage || applicableWeightSum <= 0) {
    return {
      overall_score: null,
      readiness_level: "Insufficient Data",
      calculation_status: "INSUFFICIENT_DATA",
      evidence_coverage_percentage: coveragePct,
      applicable_weight_sum: applicableWeightSum,
      included_components: includedComponents,
      excluded_components: excludedComponents,
      included_component_count: includedComponents.length,
      excluded_component_count: excludedComponents.length,
      category_breakdown: breakdown,
      missing_categories: missingCategories,
    };
  }

  const enrichedBreakdown = breakdown.map((b) => ({
    ...b,
    weighted_contribution:
      b.score !== null && (b.status === "CALCULATED" || b.status === "TREATED_AS_ZERO") && applicableWeightSum > 0
        ? Number(((Number(b.score) * Number(b.weight || 0)) / applicableWeightSum).toFixed(2))
        : 0,
  }));

  const overallScore = Math.min(100, Math.max(0, Number((weightedSum / applicableWeightSum).toFixed(2))));
  return {
    overall_score: overallScore,
    readiness_level: classifyReadinessLevel(overallScore, levels),
    calculation_status: "CALCULATED",
    evidence_coverage_percentage: coveragePct,
    applicable_weight_sum: applicableWeightSum,
    included_components: includedComponents,
    excluded_components: excludedComponents,
    included_component_count: includedComponents.length,
    excluded_component_count: excludedComponents.length,
    category_breakdown: enrichedBreakdown,
    missing_categories: missingCategories,
  };
}

// ==================== SCORE LIFECYCLE & RECALCULATION ====================

export async function recalculateStudentReadiness(
  studentId,
  { triggerSource = "MANUAL", idempotencyKey = null, instituteId = null, actor = {} } = {},
) {
  const sId = toObjectId(studentId, "student_id");
  const { student, rawSources, evidenceByCategory } = await collectStudentReadinessEvidence(sId);
  const resolvedInst = instituteId || student?.institute_id || student?.college_id || actor?.instituteId || null;
  const [config, activeComponents, academicEvaluation, technicalEvaluation, aptitudeEvaluation, codingEvaluation, interviewEvaluation] = await Promise.all([
    getActiveReadinessConfig(resolvedInst),
    getActiveScoreComponents(resolvedInst),
    evaluateAcademicPerformance(sId, { student, instituteId: resolvedInst }).catch(() => null),
    evaluateTechnicalSkills(sId, { student, instituteId: resolvedInst }).catch(() => null),
    evaluateAptitudePerformance(sId, { instituteId: resolvedInst }).catch(() => null),
    evaluateCodingPerformance(sId, { instituteId: resolvedInst }).catch(() => null),
    evaluateInterviewReadiness(sId, { instituteId: resolvedInst }).catch(() => null),
  ]);

  let effectiveEvidence = evidenceByCategory;
  let componentBreakdown = [];
  let componentConfigVersion = 1;
  if (activeComponents && activeComponents.length > 0 && rawSources) {
    const agg = aggregateCategoryScoresFromComponents(activeComponents, {
      ...rawSources,
      academicEvaluation,
      technicalEvaluation,
      aptitudeEvaluation,
      codingEvaluation,
      interviewEvaluation,
    });
    effectiveEvidence = agg.categoryScoresByKey;
    componentBreakdown = agg.componentBreakdown;
    componentConfigVersion = agg.componentConfigVersion;
  }

  const result = computeReadinessScoreFromEvidence(effectiveEvidence, config);
  const now = new Date();

  const snapshot = isModelActive(tbl_student_readiness_score, "findOneAndUpdate")
    ? await tbl_student_readiness_score.findOneAndUpdate(
        { institute_id: resolvedInst || null, student_id: sId },
        {
          institute_id: resolvedInst || null,
          student_id: sId,
          config_version: config.config_version || 1,
          component_config_version: componentConfigVersion,
          ...result,
          component_breakdown: componentBreakdown,
          last_calculated_at: now,
          last_error: "",
        },
        { upsert: true, new: true },
      )
    : {
        student_id: sId,
        config_version: config.config_version || 1,
        component_config_version: componentConfigVersion,
        ...result,
        component_breakdown: componentBreakdown,
        last_calculated_at: now,
      };

  if (isModelActive(tbl_student_readiness_history, "create")) {
    let dupHistory = false;
    if (idempotencyKey && isModelActive(tbl_student_readiness_history, "findOne")) {
      const existingHist = await resolveQuery(
        tbl_student_readiness_history.findOne({ student_id: sId, idempotency_key: idempotencyKey }),
      );
      if (existingHist) dupHistory = true;
    }
    if (!dupHistory) {
      const prevHist = isModelActive(tbl_student_readiness_history, "findOne")
        ? await resolveQuery(
            tbl_student_readiness_history
              .findOne({ student_id: sId, snapshot_status: { $ne: "FAILED" } })
              .sort({ calculated_at: -1 }),
          )
        : null;
      const prevScore = prevHist?.overall_score ?? null;
      const currScore = result.overall_score ?? null;
      const scoreDelta =
        prevScore !== null && currScore !== null ? Number((Number(currScore) - Number(prevScore)).toFixed(2)) : 0;
      const pctChange =
        prevScore !== null && Number(prevScore) > 0 && currScore !== null
          ? Number(((scoreDelta / Number(prevScore)) * 100).toFixed(2))
          : null;
      const changeStatus =
        prevHist === null
          ? "INITIAL"
          : scoreDelta > 0
            ? "IMPROVED"
            : scoreDelta < 0
              ? "DECLINED"
              : "UNCHANGED";
      const cfgVersion = config.config_version || 1;
      const configChanged = Boolean(prevHist && Number(prevHist.config_version || 1) !== cfgVersion);

      try {
        await tbl_student_readiness_history.create({
        student_id: sId,
        institute_id: resolvedInst || null,
        config_version: cfgVersion,
        component_config_version: componentConfigVersion,
        overall_score: currScore,
        readiness_level: result.readiness_level,
        calculation_status: result.calculation_status,
        evidence_coverage_percentage: result.evidence_coverage_percentage,
        category_breakdown: result.category_breakdown,
        component_breakdown: componentBreakdown,
        included_components: result.included_components || [],
        excluded_components: result.excluded_components || [],
        previous_score: prevScore,
        score_delta: scoreDelta,
        percentage_change: pctChange,
        previous_level: prevHist?.readiness_level || null,
        change_status: changeStatus,
        config_changed: configChanged,
        snapshot_status: "PUBLISHED",
        trigger_source: triggerSource,
        idempotency_key: idempotencyKey,
        calculated_at: now,
      });
      } catch (err) {
        if (err?.code !== 11000) throw err;
      }

      if (prevHist && currScore !== null && (Math.abs(scoreDelta) >= 5 || prevHist.readiness_level !== result.readiness_level)) {
        import("../notifications/notification.model.js")
          .then(({ default: tbl_notification }) => {
            if (!isModelActive(tbl_notification, "create")) return;
            return tbl_notification.create({
              user_id: sId,
              title: scoreDelta >= 0 ? "Career Readiness Score Improved" : "Career Readiness Score Updated",
              message: `Your Career Readiness Score is now ${currScore}/100 (${result.readiness_level}, ${scoreDelta >= 0 ? "+" : ""}${scoreDelta} pts).`,
              type: "READINESS_SCORE_CHANGE",
              metadata: { overall_score: currScore, score_delta: scoreDelta, readiness_level: result.readiness_level },
            });
          })
          .catch(() => {});
      }
    }
  }

  if (result.calculation_status === "CALCULATED" && triggerSource !== "AUTO_RECOMMENDATION_SYNC") {
    import("./recommendation.service.js")
      .then(({ generateStudentRecommendations }) =>
        generateStudentRecommendations(sId, {
          instituteId: resolvedInst,
          acad: academicEvaluation,
          tech: technicalEvaluation,
          apt: aptitudeEvaluation,
          coding: codingEvaluation,
          interview: interviewEvaluation,
        }),
      )
      .catch(() => {});
  }

  return snapshot;
}

export async function getStudentReadinessProfile(studentId, actor = {}) {
  if (!actor || !actor.role) throw httpError(401, "Authentication required");
  const targetId = actor.role === "Student" ? actor.userId : studentId;
  if (actor.role === "Student" && studentId && String(studentId) !== String(actor.userId)) {
    throw httpError(403, "Students can only view their own readiness score");
  }
  const sId = toObjectId(targetId, "student_id");

  let score = isModelActive(tbl_student_readiness_score, "findOne")
    ? await resolveQuery(tbl_student_readiness_score.findOne({ student_id: sId }))
    : null;

  if (!score) {
    score = await recalculateStudentReadiness(sId, { triggerSource: "AUTO_EVENT", actor });
  }

  const history = isModelActive(tbl_student_readiness_history, "find")
    ? await resolveQuery(tbl_student_readiness_history.find({ student_id: sId }).sort({ calculated_at: -1 }))
    : [];

  return { readiness: score, history: (history || []).slice(0, 20) };
}

export async function listInstituteReadinessOverview(query = {}, actor = {}) {
  if (!VIEWER_ROLES.has(actor?.role)) {
    throw httpError(403, "Unauthorized readiness dashboard access");
  }
  const instituteId = resolveInstituteId(actor, query);
  const filter = {};
  if (instituteId) filter.institute_id = instituteId;
  if (query.readiness_level) filter.readiness_level = query.readiness_level;
  if (query.calculation_status) filter.calculation_status = query.calculation_status;

  const page = Math.max(1, Number(query.page || 1));
  const limit = Math.min(100, Math.max(1, Number(query.limit || 25)));

  const records = isModelActive(tbl_student_readiness_score, "find")
    ? await resolveQuery(
        tbl_student_readiness_score
          .find(filter)
          .populate("student_id", "student_name email branch_id degree_id")
          .sort({ overall_score: -1 }),
      )
    : [];

  const calculated = records.filter((r) => r.calculation_status === "CALCULATED" && r.overall_score !== null);
  const avgScore =
    calculated.length > 0
      ? Number((calculated.reduce((s, r) => s + Number(r.overall_score || 0), 0) / calculated.length).toFixed(2))
      : null;

  return {
    summary: {
      total_students: records.length,
      calculated_count: calculated.length,
      insufficient_data_count: records.filter((r) => r.calculation_status === "INSUFFICIENT_DATA").length,
      highly_ready_count: records.filter((r) => r.readiness_level === "Highly Ready").length,
      ready_count: records.filter((r) => r.readiness_level === "Ready").length,
      developing_count: records.filter((r) => r.readiness_level === "Developing").length,
      needs_improvement_count: records.filter((r) => r.readiness_level === "Needs Improvement").length,
      average_readiness_score: avgScore,
    },
    total: records.length,
    page,
    limit,
    students: records.slice((page - 1) * limit, page * limit),
  };
}

export async function bulkRecalculateReadiness(payload = {}, actor = {}) {
  if (!COORDINATOR_ROLES.has(actor?.role)) {
    throw httpError(403, "Only Admin, TPO, or Coordinator can trigger bulk readiness recalculation");
  }
  const instituteId = resolveInstituteId(actor, payload);
  let studentIds = Array.isArray(payload.student_ids) ? payload.student_ids : [];
  if (studentIds.length > 100) {
    throw httpError(400, "Bulk recalculation batch size cannot exceed 100 students per request");
  }
  if (studentIds.length === 0 && isModelActive(tbl_student, "find")) {
    const stuFilter = instituteId ? { institute_id: instituteId } : {};
    const stus = await resolveQuery(tbl_student.find(stuFilter).select("_id").limit(100));
    studentIds = stus.map((s) => s._id);
  }

  let succeeded = 0;
  const failed = [];
  for (const sid of studentIds) {
    try {
      await recalculateStudentReadiness(sid, { triggerSource: "BULK", instituteId, actor });
      succeeded += 1;
    } catch (err) {
      failed.push({ student_id: String(sid), error: err.message });
    }
  }
  await writeAuditSafe({ actor, action: "READINESS_BULK_RECALCULATED", details: { succeeded, failedCount: failed.length } });
  return { total: studentIds.length, succeeded, failed };
}

export async function enqueueReadinessRecalculation({
  studentId,
  instituteId = null,
  triggerSource = "AUTO_EVENT",
  idempotencyKey,
} = {}) {
  if (!studentId || !idempotencyKey || !isModelActive(tbl_readiness_recalc_job, "findOneAndUpdate")) {
    return null;
  }
  return tbl_readiness_recalc_job.findOneAndUpdate(
    { idempotency_key: idempotencyKey },
    {
      $setOnInsert: {
        student_id: toObjectId(studentId, "student_id"),
        institute_id: instituteId ? toObjectId(instituteId, "institute_id") : null,
        trigger_source: triggerSource,
        idempotency_key: idempotencyKey,
        status: "PENDING",
        scheduled_for: new Date(),
      },
    },
    { upsert: true, new: true },
  );
}

export async function processDueReadinessRecalcJobs(now = new Date(), { batchLimit = 25, maxRetries = 3 } = {}) {
  if (!isModelActive(tbl_readiness_recalc_job, "findOneAndUpdate")) {
    return { processed: 0, completed: 0, retried: 0, failed: 0 };
  }
  let processed = 0;
  let completed = 0;
  let retried = 0;
  let failed = 0;
  const attempted = [];

  for (let i = 0; i < batchLimit; i += 1) {
    const job = await tbl_readiness_recalc_job.findOneAndUpdate(
      {
        ...(attempted.length > 0 ? { _id: { $nin: attempted } } : {}),
        status: "PENDING",
        scheduled_for: { $lte: now },
      },
      { $set: { status: "PROCESSING" } },
      { new: true },
    );
    if (!job) break;
    attempted.push(job._id);
    processed += 1;

    try {
      await recalculateStudentReadiness(job.student_id, {
        triggerSource: job.trigger_source,
        idempotencyKey: job.idempotency_key,
        instituteId: job.institute_id,
      });
      job.status = "COMPLETED";
      job.last_error = "";
      if (typeof job.save === "function") await job.save();
      completed += 1;
    } catch (err) {
      const nextRetry = Number(job.retry_count || 0) + 1;
      job.retry_count = nextRetry;
      job.last_error = String(err?.message || "Recalculation failed").slice(0, 500);
      if (nextRetry >= maxRetries) {
        job.status = "FAILED";
        failed += 1;
      } else {
        job.status = "PENDING";
        retried += 1;
      }
      if (typeof job.save === "function") await job.save();
    }
  }
  return { processed, completed, retried, failed };
}

export async function compareStudentReadinessHistory(studentId, actor = {}) {
  if (!actor || !actor.role) throw httpError(401, "Authentication required");
  const targetId = actor.role === "Student" ? actor.userId : studentId;
  if (actor.role === "Student" && studentId && String(studentId) !== String(actor.userId)) {
    throw httpError(403, "Students can only view their own readiness history");
  }
  if (actor.role !== "Student" && !VIEWER_ROLES.has(actor.role)) {
    throw httpError(403, "Unauthorized readiness history access");
  }
  const sId = toObjectId(targetId, "student_id");

  const [current, history] = await Promise.all([
    isModelActive(tbl_student_readiness_score, "findOne")
      ? resolveQuery(tbl_student_readiness_score.findOne({ student_id: sId }))
      : null,
    isModelActive(tbl_student_readiness_history, "find")
      ? resolveQuery(tbl_student_readiness_history.find({ student_id: sId }).sort({ calculated_at: -1 }))
      : [],
  ]);

  const list = history || [];
  const latest = list[0] || current || null;
  const previous = list[1] || null;

  const currentScore = latest?.overall_score ?? null;
  const previousScore = previous?.overall_score ?? null;
  const scoreDelta =
    currentScore !== null && previousScore !== null
      ? Number((Number(currentScore) - Number(previousScore)).toFixed(2))
      : 0;

  const calculatedCats = (latest?.category_breakdown || [])
    .filter((c) => c.score !== null && c.score !== undefined)
    .sort((a, b) => Number(b.score) - Number(a.score));

  return {
    student_id: sId,
    current_score: currentScore,
    previous_score: previousScore,
    score_delta: scoreDelta,
    current_level: latest?.readiness_level || "Insufficient Data",
    previous_level: previous?.readiness_level || null,
    strongest_components: calculatedCats.slice(0, 3),
    weakest_components: [...calculatedCats].reverse().slice(0, 3),
    history: list.slice(0, 20),
  };
}

export async function calculateTargetReadiness(studentId, { targetProfileCode, jobId, actor = {} } = {}) {
  if (!actor || !actor.role) throw httpError(401, "Authentication required");
  const targetId = actor.role === "Student" ? actor.userId : studentId;
  if (actor.role === "Student" && studentId && String(studentId) !== String(actor.userId)) {
    throw httpError(403, "Students can only view their own target readiness");
  }
  if (actor.role !== "Student" && !VIEWER_ROLES.has(actor.role)) {
    throw httpError(403, "Unauthorized target readiness access");
  }
  const sId = toObjectId(targetId, "student_id");
  const instId = actor.instituteId || actor.collegeId || null;

  const [{ analyzeStudentSkillGaps }, config] = await Promise.all([
    import("./skillGap.service.js"),
    getActiveReadinessConfig(instId),
  ]);
  const gapRes = await analyzeStudentSkillGaps(sId, { targetProfileCode, jobId, instituteId: instId, actor });
  const gaps = gapRes?.snapshot?.skill_gaps || [];

  let weightedSum = 0;
  let totalWeight = 0;
  let evidencedCount = 0;

  for (const g of gaps) {
    if (g.current_score !== null && g.current_score !== undefined) {
      evidencedCount += 1;
      const w = Number(g.weight || 0);
      weightedSum += Number(g.current_score) * w;
      totalWeight += w;
    }
  }

  const coveragePct = gaps.length > 0 ? Number(((evidencedCount / gaps.length) * 100).toFixed(2)) : 0;
  const targetScore = totalWeight > 0 ? Number(Math.min(100, Math.max(0, weightedSum / totalWeight)).toFixed(2)) : null;

  return {
    is_target_specific: true,
    placement_eligibility_authoritative: false,
    target_profile_code: gapRes?.snapshot?.target_profile_code || targetProfileCode || "CUSTOM",
    target_profile_name: gapRes?.snapshot?.target_profile_name || "Target Profile",
    target_profile_version: gapRes?.snapshot?.target_profile_version || 1,
    target_readiness_score: targetScore,
    readiness_level: classifyReadinessLevel(targetScore, config.levels),
    evidence_coverage_percentage: coveragePct,
    readiness_match_percentage: gapRes?.snapshot?.readiness_match_percentage ?? 0,
    skill_breakdown: gaps,
  };
}

export async function getReadinessCalculationStatus(actor = {}) {
  if (!VIEWER_ROLES.has(actor?.role)) {
    throw httpError(403, "Unauthorized calculation status access");
  }
  const instId = resolveInstituteId(actor, {});
  const filter = instId ? { institute_id: instId } : {};

  const [jobs, audits] = await Promise.all([
    isModelActive(tbl_readiness_recalc_job, "find")
      ? resolveQuery(tbl_readiness_recalc_job.find(filter).sort({ updatedAt: -1 }).limit(100))
      : [],
    isModelActive(tbl_audit_log, "find")
      ? resolveQuery(tbl_audit_log.find({ entity_type: "READINESS_SCORE" }).sort({ createdAt: -1 }).limit(20))
      : [],
  ]);

  const counts = { PENDING: 0, PROCESSING: 0, COMPLETED: 0, FAILED: 0 };
  for (const j of jobs || []) {
    if (counts[j.status] !== undefined) counts[j.status] += 1;
  }

  return {
    queue_counts: counts,
    recent_failed_jobs: (jobs || []).filter((j) => j.status === "FAILED").slice(0, 10),
    recent_audit_logs: audits || [],
  };
}
