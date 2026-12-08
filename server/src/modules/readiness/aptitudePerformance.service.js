import mongoose from "mongoose";
import tbl_paper from "../exam/paper.model.js";
import tbl_exam from "../exam/exam.model.js";
import tbl_prep_testattempt from "../preparation/mocktest/testattempt.model.js";
import { toObjectId } from "../exam/aptitude.service.js";

const VIEWER_ROLES = new Set(["Admin", "TPO", "College", "Faculty"]);

export const DEFAULT_APTITUDE_CATEGORY_WEIGHTS = Object.freeze({
  APT_QUANT: 40,
  APT_LOGICAL: 35,
  APT_VERBAL: 25,
});

export const DEFAULT_APTITUDE_DIFFICULTY_WEIGHTS = Object.freeze({
  EASY: 1.0,
  MEDIUM: 1.25,
  HARD: 1.5,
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

export function extractAuthoritativeAttemptScore(attempt = {}) {
  if (attempt.percentage !== undefined && attempt.percentage !== null && Number.isFinite(Number(attempt.percentage))) {
    return Number(Math.min(100, Math.max(0, Number(attempt.percentage))).toFixed(2));
  }
  const maxScore = Number(attempt.max_score || attempt.total_marks || 0);
  if (maxScore > 0) {
    // Respect authoritative final_score/score (already includes negative marking — never deduct twice)
    const rawScore =
      attempt.final_score !== undefined && attempt.final_score !== null
        ? Number(attempt.final_score)
        : attempt.score !== undefined && attempt.score !== null
          ? Number(attempt.score)
          : Number(attempt.positive_marks || 0) - Number(attempt.negative_marks || 0);
    return Number(Math.min(100, Math.max(0, (rawScore / maxScore) * 100)).toFixed(2));
  }
  if (attempt.accuracy !== undefined && attempt.accuracy !== null && Number.isFinite(Number(attempt.accuracy))) {
    return Number(Math.min(100, Math.max(0, Number(attempt.accuracy))).toFixed(2));
  }
  return null;
}

export function selectAttemptScore(scores = [], rule = "BEST") {
  const valid = (scores || []).filter((s) => Number.isFinite(Number(s))).map((s) => Math.min(100, Math.max(0, Number(s))));
  if (valid.length === 0) return null;
  if (rule === "LATEST") return Number(valid[valid.length - 1].toFixed(2));
  if (rule === "AVERAGE") return Number((valid.reduce((a, b) => a + b, 0) / valid.length).toFixed(2));
  if (rule === "WEIGHTED_RECENT") {
    let wSum = 0;
    let totalW = 0;
    valid.forEach((s, idx) => {
      const w = idx + 1;
      wSum += s * w;
      totalW += w;
    });
    return Number((wSum / totalW).toFixed(2));
  }
  return Number(Math.max(...valid).toFixed(2));
}

export function classifyAptitudeCategory(meta = {}) {
  const explicit = String(meta.aptitude_category || meta.category || "").toUpperCase();
  if (explicit === "APT_QUANT" || explicit.includes("QUANT")) return "APT_QUANT";
  if (explicit === "APT_LOGICAL" || explicit.includes("LOGIC") || explicit.includes("REASON")) return "APT_LOGICAL";
  if (explicit === "APT_VERBAL" || explicit.includes("VERBAL") || explicit.includes("ENGLISH")) return "APT_VERBAL";
  if (explicit === "APT_ANALYTICAL" || explicit.includes("ANALYTIC")) return "APT_ANALYTICAL";

  const text = `${meta.title || ""} ${meta.topic || ""} ${meta.subject_name || ""} ${(meta.tags || []).join(" ")}`.toLowerCase();
  if (/logic|reason|puzzle|number\s*series|seating|syllog|blood|direction|coding-decod/.test(text)) return "APT_LOGICAL";
  if (/verbal|grammar|vocab|comprehension|synonym|antonym|sentence|para/.test(text)) return "APT_VERBAL";
  if (/quant|math|number\s*system|percent|profit|ratio|probab|algebra|time|permutation|arithmetic/.test(text)) return "APT_QUANT";
  return "APT_QUANT";
}

export function calculateDifficultyBreakdown(records = [], difficultyWeights = DEFAULT_APTITUDE_DIFFICULTY_WEIGHTS) {
  const buckets = {
    EASY: { count: 0, correct: 0, scores: [] },
    MEDIUM: { count: 0, correct: 0, scores: [] },
    HARD: { count: 0, correct: 0, scores: [] },
  };

  for (const r of records || []) {
    const diff = String(r.difficulty || "MEDIUM").toUpperCase();
    const key = buckets[diff] ? diff : "MEDIUM";
    buckets[key].count += 1;
    if (r.score !== null && r.score !== undefined && Number.isFinite(Number(r.score))) {
      buckets[key].scores.push(Number(r.score));
    }
    buckets[key].correct += Number(r.correct || 0);
  }

  let wSum = 0;
  let totalW = 0;
  const breakdown = {};
  for (const [lvl, b] of Object.entries(buckets)) {
    const avg = b.scores.length ? Number((b.scores.reduce((a, x) => a + x, 0) / b.scores.length).toFixed(2)) : null;
    breakdown[lvl] = { attempts: b.count, average_score: avg };
    if (avg !== null) {
      const w = Number(difficultyWeights[lvl] ?? 1.0);
      wSum += avg * w;
      totalW += w;
    }
  }

  return {
    breakdown,
    difficulty_weighted_score: totalW > 0 ? Number((wSum / totalW).toFixed(2)) : null,
  };
}

export function calculateTopicPerformance(records = []) {
  const byTopic = new Map();
  for (const r of records || []) {
    if (!r.topic || r.score === null || r.score === undefined) continue;
    const topic = String(r.topic).trim();
    if (!topic) continue;
    if (!byTopic.has(topic)) {
      byTopic.set(topic, { topic, attempts: 0, correct: 0, incorrect: 0, scores: [] });
    }
    const entry = byTopic.get(topic);
    entry.attempts += 1;
    entry.correct += Number(r.correct || 0);
    entry.incorrect += Number(r.incorrect || 0);
    entry.scores.push(Number(r.score));
  }

  return [...byTopic.values()].map((t) => {
    const totalAnswered = t.correct + t.incorrect;
    const avgScore = Number((t.scores.reduce((a, b) => a + b, 0) / t.scores.length).toFixed(2));
    const acc = totalAnswered > 0 ? Number(((t.correct / totalAnswered) * 100).toFixed(2)) : avgScore;
    return {
      topic: t.topic,
      attempts: t.attempts,
      correct: t.correct,
      incorrect: t.incorrect,
      accuracy_percentage: acc,
      average_score: avgScore,
    };
  });
}

export function calculateAptitudeTrend(chronologicalScores = []) {
  const valid = (chronologicalScores || []).filter((s) => Number.isFinite(Number(s)));
  if (valid.length < 2) {
    return {
      trend: "INSUFFICIENT_HISTORY",
      previous_score: valid.length === 1 ? valid[0] : null,
      current_score: valid.length === 1 ? valid[0] : null,
      delta: 0,
    };
  }
  const prev = Number(valid[valid.length - 2].toFixed(2));
  const curr = Number(valid[valid.length - 1].toFixed(2));
  const delta = Number((curr - prev).toFixed(2));
  const trend = delta >= 3 ? "IMPROVING" : delta <= -3 ? "DECLINING" : "STABLE";
  return { trend, previous_score: prev, current_score: curr, delta };
}

export async function evaluateAptitudePerformance(studentId, options = {}) {
  const sId = toObjectId(studentId, "student_id");
  const attemptRule = options.attemptRule || "BEST";

  const [papers, prepAttempts] = await Promise.all([
    options.papers
      ? options.papers
      : isModelActive(tbl_paper, "find")
        ? resolveQuery(tbl_paper.find({ student_id: sId, evaluation_status: "evaluated" }).sort({ createdAt: 1 }))
        : [],
    options.prepAttempts
      ? options.prepAttempts
      : isModelActive(tbl_prep_testattempt, "find")
        ? resolveQuery(tbl_prep_testattempt.find({ student_id: sId, status: "completed" }).sort({ createdAt: 1 }))
        : [],
  ]);

  let examsById = options.examsById || {};
  if (Object.keys(examsById).length === 0 && (papers || []).length > 0 && isModelActive(tbl_exam, "find")) {
    const eids = [...new Set(papers.map((p) => p.exam_id).filter(Boolean))];
    if (eids.length > 0) {
      const exams = await resolveQuery(tbl_exam.find({ _id: { $in: eids } }).select("title category topic difficulty"));
      examsById = Object.fromEntries((exams || []).map((e) => [String(e._id), e]));
    }
  }

  // Normalize & filter valid evaluated attempts (no cancelled/pending/abandoned)
  const normalizedRecords = [];
  let totalPositive = 0;
  let totalNegative = 0;
  let totalCorrect = 0;
  let totalIncorrect = 0;
  let totalUnanswered = 0;

  for (const p of papers || []) {
    if (p.evaluation_status && p.evaluation_status !== "evaluated") continue;
    if (p.status === "CANCELLED" || p.is_cancelled) continue;
    const score = extractAuthoritativeAttemptScore(p);
    if (score === null) continue;
    const examMeta = examsById[String(p.exam_id)] || p;
    totalPositive += Number(p.positive_marks || 0);
    totalNegative += Number(p.negative_marks || 0);
    totalCorrect += Number(p.correct_count || 0);
    totalIncorrect += Number(p.incorrect_count || 0);
    totalUnanswered += Number(p.unanswered_count || 0);

    normalizedRecords.push({
      entityId: `exam:${p.exam_id || p._id}`,
      category: classifyAptitudeCategory(examMeta),
      topic: examMeta.topic || p.topic || examMeta.title || null,
      difficulty: examMeta.difficulty || p.difficulty || "MEDIUM",
      score,
      correct: Number(p.correct_count || 0),
      incorrect: Number(p.incorrect_count || 0),
      completed_at: p.evaluated_at || p.createdAt || null,
    });
  }

  for (const a of prepAttempts || []) {
    if (a.status && a.status !== "completed") continue;
    const score = extractAuthoritativeAttemptScore(a);
    if (score === null) continue;
    totalCorrect += Number(a.correct_answers || 0);
    totalIncorrect += Number(a.wrong_answers || 0);
    totalUnanswered += Number(a.skipped || 0);

    normalizedRecords.push({
      entityId: `prep:${a.mock_test_id || a.test_id || a._id}`,
      category: classifyAptitudeCategory(a),
      topic: a.topic || a.test_type || null,
      difficulty: a.difficulty || "MEDIUM",
      score,
      correct: Number(a.correct_answers || 0),
      incorrect: Number(a.wrong_answers || 0),
      completed_at: a.completed_at || a.createdAt || null,
    });
  }

  // Group by category + entityId to prevent duplicate attempt inflation
  const weights = options.weights || DEFAULT_APTITUDE_CATEGORY_WEIGHTS;
  const categoryBreakdown = [];
  const catOrder = [
    { key: "APT_QUANT", name: "Quantitative Aptitude" },
    { key: "APT_LOGICAL", name: "Logical Reasoning" },
    { key: "APT_VERBAL", name: "Verbal Ability" },
  ];

  for (const cat of catOrder) {
    const catRecs = normalizedRecords.filter((r) => r.category === cat.key);
    const byEntity = new Map();
    for (const r of catRecs) {
      if (!byEntity.has(r.entityId)) byEntity.set(r.entityId, []);
      byEntity.get(r.entityId).push(r.score);
    }
    const entityScores = [];
    for (const vals of byEntity.values()) {
      const sel = selectAttemptScore(vals, attemptRule);
      if (sel !== null) entityScores.push(sel);
    }
    const catScore =
      entityScores.length > 0
        ? Number((entityScores.reduce((a, b) => a + b, 0) / entityScores.length).toFixed(2))
        : null;
    categoryBreakdown.push({
      key: cat.key,
      name: cat.name,
      weight: Number(weights[cat.key] ?? 0),
      score: catScore,
      assessment_count: entityScores.length,
      missing_data: catScore === null,
    });
  }

  const available = categoryBreakdown.filter((c) => c.score !== null && !c.missing_data && c.weight > 0);
  const totalW = available.reduce((s, c) => s + c.weight, 0);
  const overallAptitudeScore =
    totalW > 0
      ? Number((available.reduce((s, c) => s + c.score * c.weight, 0) / totalW).toFixed(2))
      : null;

  const coveragePct = Number(((available.length / categoryBreakdown.length) * 100).toFixed(2));
  const diffResult = calculateDifficultyBreakdown(normalizedRecords, options.difficultyWeights);
  const topicPerformance = calculateTopicPerformance(normalizedRecords);
  const trend = calculateAptitudeTrend(normalizedRecords.map((r) => r.score));
  const totalAnswered = totalCorrect + totalIncorrect;
  const accuracyPct =
    totalAnswered > 0
      ? Number(((totalCorrect / totalAnswered) * 100).toFixed(2))
      : overallAptitudeScore;

  return {
    student_id: sId,
    overall_aptitude_score: overallAptitudeScore,
    evidence_coverage_percentage: coveragePct,
    category_breakdown: categoryBreakdown,
    topic_performance: topicPerformance,
    difficulty_breakdown: diffResult.breakdown,
    difficulty_weighted_score: diffResult.difficulty_weighted_score,
    accuracy_percentage: accuracyPct,
    negative_marking_summary: {
      total_positive_marks: Number(totalPositive.toFixed(2)),
      total_negative_marks: Number(totalNegative.toFixed(2)),
      correct_count: totalCorrect,
      incorrect_count: totalIncorrect,
      unanswered_count: totalUnanswered,
    },
    trend,
    attempt_count: normalizedRecords.length,
    last_calculated_at: new Date(),
  };
}

export async function getAptitudeReadinessProfile(studentId, actor = {}) {
  if (!actor || !actor.role) throw httpError(401, "Authentication required");
  const targetId = actor.role === "Student" ? actor.userId : studentId;
  if (actor.role === "Student" && studentId && String(studentId) !== String(actor.userId)) {
    throw httpError(403, "Students can only view their own aptitude readiness score");
  }
  if (actor.role !== "Student" && !VIEWER_ROLES.has(actor.role)) {
    throw httpError(403, "Unauthorized aptitude readiness access");
  }
  return evaluateAptitudePerformance(targetId, { instituteId: actor.instituteId || actor.collegeId || null });
}
