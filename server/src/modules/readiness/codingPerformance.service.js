import mongoose from "mongoose";
import tbl_coding_problem, {
  tbl_coding_practice_submission,
} from "../codingProblem/codingProblem.model.js";
import { toObjectId } from "../exam/aptitude.service.js";

const VIEWER_ROLES = new Set(["Admin", "TPO", "College", "Faculty"]);

export const DEFAULT_CODING_SUBCOMPONENT_WEIGHTS = Object.freeze({
  CODING_PROBLEM_SOLVING: 30,
  CODING_TEST_ACCURACY: 30,
  CODING_DIFFICULTY: 20,
  CODING_ASSESSMENT: 15,
  CODING_EXECUTION: 5,
});

export const DEFAULT_CODING_DIFFICULTY_WEIGHTS = Object.freeze({
  EASY: 1.0,
  MEDIUM: 1.3,
  HARD: 1.6,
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

export function isValidEvaluatedCodingSubmission(sub) {
  if (!sub) return false;
  if (sub.mode === "RUN_SAMPLE") return false;
  if (sub.evaluation_status && sub.evaluation_status !== "EVALUATED") return false;
  if (["CANCELLED", "EVALUATION_FAILED", "QUEUED", "PROCESSING"].includes(sub.submission_status)) {
    return false;
  }
  return true;
}

function isAcceptedSubmission(sub) {
  return sub.submission_status === "ACCEPTED" || sub.verdict === "ACCEPTED";
}

function getSubmissionPercentage(sub) {
  const hardFail = new Set(["COMPILATION_ERROR", "RUNTIME_ERROR", "TIME_LIMIT_EXCEEDED", "MEMORY_LIMIT_EXCEEDED"]);
  if (hardFail.has(sub.submission_status)) return 0;
  if (isAcceptedSubmission(sub)) {
    if (sub.max_score > 0 && sub.score !== undefined) {
      return Math.min(100, Math.max(0, (Number(sub.score) / Number(sub.max_score)) * 100));
    }
    return 100;
  }
  if (sub.total_test_cases > 0) {
    return Math.min(100, Math.max(0, (Number(sub.passed_test_cases || 0) / Number(sub.total_test_cases)) * 100));
  }
  if (sub.max_score > 0 && sub.score !== undefined) {
    return Math.min(100, Math.max(0, (Number(sub.score) / Number(sub.max_score)) * 100));
  }
  if (sub.score !== undefined && sub.score !== null) {
    return Math.min(100, Math.max(0, Number(sub.score)));
  }
  return 0;
}

function selectByRule(vals = [], rule = "BEST") {
  const valid = vals.filter((v) => Number.isFinite(v));
  if (valid.length === 0) return null;
  if (rule === "LATEST") return Number(valid[valid.length - 1].toFixed(2));
  if (rule === "AVERAGE") return Number((valid.reduce((a, b) => a + b, 0) / valid.length).toFixed(2));
  return Number(Math.max(...valid).toFixed(2));
}

export function calculateProblemSolvingPerformance(submissions = [], attemptRule = "BEST") {
  const valid = (submissions || []).filter(isValidEvaluatedCodingSubmission);
  if (valid.length === 0) {
    return { score: null, unique_problems_evaluated: 0, unique_problems_solved: 0, success_rate: 0, missing_data: true };
  }

  const byProblem = new Map();
  for (const sub of valid) {
    const pid = String(sub.problem_id?._id || sub.problem_id || sub._id);
    if (!byProblem.has(pid)) byProblem.set(pid, []);
    byProblem.get(pid).push(sub);
  }

  let solvedCount = 0;
  const problemScores = [];
  for (const subs of byProblem.values()) {
    if (subs.some(isAcceptedSubmission)) solvedCount += 1;
    const sel = selectByRule(subs.map(getSubmissionPercentage), attemptRule);
    if (sel !== null) problemScores.push(sel);
  }

  const uniqueEvaluated = byProblem.size;
  const successRate = uniqueEvaluated > 0 ? Number(((solvedCount / uniqueEvaluated) * 100).toFixed(2)) : 0;
  const score =
    problemScores.length > 0
      ? Number((problemScores.reduce((a, b) => a + b, 0) / problemScores.length).toFixed(2))
      : null;

  return {
    score,
    unique_problems_evaluated: uniqueEvaluated,
    unique_problems_solved: solvedCount,
    success_rate: successRate,
    missing_data: score === null,
  };
}

export function calculateTestCaseAccuracy(submissions = []) {
  const valid = (submissions || []).filter(isValidEvaluatedCodingSubmission);
  if (valid.length === 0) {
    return { score: null, passed_test_cases: 0, total_test_cases: 0, hidden_passed: 0, hidden_total: 0, missing_data: true };
  }

  // Deduplicate by problem_id using best test-case pass ratio so repeated submissions don't inflate
  const bestByProblem = new Map();
  for (const sub of valid) {
    const pid = String(sub.problem_id?._id || sub.problem_id || sub._id);
    const total = Number(sub.total_test_cases || 0);
    const passed = Number(sub.passed_test_cases || 0);
    const hasScoreFallback = total <= 0 && !isAcceptedSubmission(sub) && sub.score !== undefined && sub.score !== null;
    const effTotal = total > 0 ? total : hasScoreFallback ? Number(sub.max_score || 100) : 1;
    const effPassed = total > 0 ? passed : hasScoreFallback ? Math.min(effTotal, Math.max(0, Number(sub.score))) : isAcceptedSubmission(sub) ? 1 : 0;
    const ratio = effTotal > 0 ? effPassed / effTotal : 0;
    const prev = bestByProblem.get(pid);
    if (!prev || ratio > prev.ratio) {
      bestByProblem.set(pid, {
        ratio,
        passed: effPassed,
        total: effTotal,
        hidden_passed: Number(sub.hidden_summary?.passed || 0),
        hidden_total: Number(sub.hidden_summary?.total || 0),
      });
    }
  }

  let sumPassed = 0;
  let sumTotal = 0;
  let sumHiddenPassed = 0;
  let sumHiddenTotal = 0;
  for (const entry of bestByProblem.values()) {
    sumPassed += entry.passed;
    sumTotal += entry.total;
    sumHiddenPassed += entry.hidden_passed;
    sumHiddenTotal += entry.hidden_total;
  }

  const score = sumTotal > 0 ? Number(Math.min(100, Math.max(0, (sumPassed / sumTotal) * 100)).toFixed(2)) : null;
  return {
    score,
    passed_test_cases: sumPassed,
    total_test_cases: sumTotal,
    hidden_passed: sumHiddenPassed,
    hidden_total: sumHiddenTotal,
    missing_data: score === null,
  };
}

export function calculateDifficultyPerformance(
  submissions = [],
  problemsById = {},
  { attemptRule = "BEST", difficultyWeights = DEFAULT_CODING_DIFFICULTY_WEIGHTS } = {},
) {
  const valid = (submissions || []).filter(isValidEvaluatedCodingSubmission);
  if (valid.length === 0) {
    return {
      score: null,
      by_difficulty: {
        EASY: { attempted: 0, solved: 0, average_score: null },
        MEDIUM: { attempted: 0, solved: 0, average_score: null },
        HARD: { attempted: 0, solved: 0, average_score: null },
      },
      missing_data: true,
    };
  }

  const byProblem = new Map();
  for (const sub of valid) {
    const pid = String(sub.problem_id?._id || sub.problem_id || sub._id);
    if (!byProblem.has(pid)) byProblem.set(pid, []);
    byProblem.get(pid).push(sub);
  }

  const buckets = {
    EASY: { attempted: 0, solved: 0, scores: [] },
    MEDIUM: { attempted: 0, solved: 0, scores: [] },
    HARD: { attempted: 0, solved: 0, scores: [] },
  };

  let weightedSum = 0;
  let totalWeight = 0;
  for (const [pid, subs] of byProblem.entries()) {
    const prob = typeof subs[0].problem_id === "object" && subs[0].problem_id?.difficulty ? subs[0].problem_id : problemsById[pid] || null;
    const rawDiff = String(prob?.difficulty || "MEDIUM").toUpperCase();
    const diff = buckets[rawDiff] ? rawDiff : "MEDIUM";
    const agg = selectByRule(subs.map(getSubmissionPercentage), attemptRule);
    if (agg === null) continue;

    buckets[diff].attempted += 1;
    if (subs.some(isAcceptedSubmission)) buckets[diff].solved += 1;
    buckets[diff].scores.push(agg);

    const w = Number(difficultyWeights[diff] ?? 1.0);
    weightedSum += agg * w;
    totalWeight += w;
  }

  const byDifficulty = {};
  for (const [lvl, b] of Object.entries(buckets)) {
    byDifficulty[lvl] = {
      attempted: b.attempted,
      solved: b.solved,
      average_score: b.scores.length ? Number((b.scores.reduce((a, x) => a + x, 0) / b.scores.length).toFixed(2)) : null,
    };
  }

  return {
    score: totalWeight > 0 ? Number(Math.min(100, Math.max(0, weightedSum / totalWeight)).toFixed(2)) : null,
    by_difficulty: byDifficulty,
    missing_data: totalWeight === 0,
  };
}

export function calculateCodingLanguagePerformance(submissions = []) {
  const valid = (submissions || []).filter(isValidEvaluatedCodingSubmission);
  const byLang = new Map();

  for (const sub of valid) {
    const lang = String(sub.language || "unknown").toLowerCase();
    const pid = String(sub.problem_id?._id || sub.problem_id || sub._id);
    if (!byLang.has(lang)) byLang.set(lang, new Map());
    const langProbs = byLang.get(lang);
    if (!langProbs.has(pid)) langProbs.set(pid, []);
    langProbs.get(pid).push(sub);
  }

  const out = [];
  for (const [language, probMap] of byLang.entries()) {
    let solved = 0;
    const scores = [];
    let latestAt = null;
    for (const subs of probMap.values()) {
      if (subs.some(isAcceptedSubmission)) solved += 1;
      const best = selectByRule(subs.map(getSubmissionPercentage), "BEST");
      if (best !== null) scores.push(best);
      for (const s of subs) {
        if (s.evaluated_at && (!latestAt || new Date(s.evaluated_at) > new Date(latestAt))) {
          latestAt = s.evaluated_at;
        }
      }
    }
    const accuracy = scores.length ? Number((scores.reduce((a, b) => a + b, 0) / scores.length).toFixed(2)) : 0;
    out.push({
      language,
      unique_problems: probMap.size,
      solved_problems: solved,
      accuracy_percentage: accuracy,
      latest_activity: latestAt,
    });
  }
  return out;
}

export function calculateExecutionPerformance(submissions = []) {
  const valid = (submissions || []).filter(isValidEvaluatedCodingSubmission);
  if (valid.length === 0) {
    return { score: null, runtime_compliant_count: 0, total_evaluated: 0, missing_data: true };
  }

  const nonCompliant = new Set(["COMPILATION_ERROR", "RUNTIME_ERROR", "TIME_LIMIT_EXCEEDED", "MEMORY_LIMIT_EXCEEDED"]);
  let compliantCount = 0;
  let totalRuntime = 0;
  let runtimeSamples = 0;

  for (const sub of valid) {
    if (!nonCompliant.has(sub.submission_status)) {
      compliantCount += 1;
    }
    if (sub.runtime_ms !== undefined && sub.runtime_ms !== null && Number(sub.runtime_ms) > 0) {
      totalRuntime += Number(sub.runtime_ms);
      runtimeSamples += 1;
    }
  }

  const score = Number(((compliantCount / valid.length) * 100).toFixed(2));
  return {
    score,
    runtime_compliant_count: compliantCount,
    total_evaluated: valid.length,
    average_runtime_ms: runtimeSamples > 0 ? Number((totalRuntime / runtimeSamples).toFixed(2)) : null,
    missing_data: false,
  };
}

export function calculateCodingAssessmentPerformance(submissions = [], attemptRule = "BEST") {
  const assessmentSubs = (submissions || []).filter(
    (s) => isValidEvaluatedCodingSubmission(s) && ["ASSESSMENT", "RECRUITMENT_ROUND"].includes(s.submission_type),
  );
  if (assessmentSubs.length === 0) {
    return { score: null, assessment_count: 0, missing_data: true };
  }

  const byEntity = new Map();
  for (const sub of assessmentSubs) {
    const key = `${sub.submission_type}:${sub.exam_id || sub.placement_drive_id || sub.problem_id || sub._id}:${sub.problem_id || ""}`;
    if (!byEntity.has(key)) byEntity.set(key, []);
    byEntity.get(key).push(getSubmissionPercentage(sub));
  }

  const scores = [];
  for (const vals of byEntity.values()) {
    const sel = selectByRule(vals, attemptRule);
    if (sel !== null) scores.push(sel);
  }

  const score = scores.length ? Number((scores.reduce((a, b) => a + b, 0) / scores.length).toFixed(2)) : null;
  return { score, assessment_count: scores.length, missing_data: score === null };
}

export async function evaluateCodingPerformance(studentId, options = {}) {
  const sId = toObjectId(studentId, "student_id");
  const attemptRule = options.attemptRule || "BEST";

  const submissions = options.submissions
    ? options.submissions
    : isModelActive(tbl_coding_practice_submission, "find")
      ? await resolveQuery(tbl_coding_practice_submission.find({ student_id: sId }).sort({ createdAt: 1 }))
      : [];

  let problemsById = options.problemsById || {};
  if (Object.keys(problemsById).length === 0 && (submissions || []).length > 0 && isModelActive(tbl_coding_problem, "find")) {
    const pids = [...new Set(submissions.map((s) => s.problem_id).filter(Boolean))];
    if (pids.length > 0) {
      const probs = await resolveQuery(tbl_coding_problem.find({ _id: { $in: pids } }).select("difficulty tags title"));
      problemsById = Object.fromEntries((probs || []).map((p) => [String(p._id), p]));
    }
  }

  const problemSolving = calculateProblemSolvingPerformance(submissions, attemptRule);
  const testAccuracy = calculateTestCaseAccuracy(submissions);
  const difficultyPerf = calculateDifficultyPerformance(submissions, problemsById, {
    attemptRule,
    difficultyWeights: options.difficultyWeights || DEFAULT_CODING_DIFFICULTY_WEIGHTS,
  });
  const assessmentPerf = calculateCodingAssessmentPerformance(submissions, attemptRule);
  const executionPerf = calculateExecutionPerformance(submissions);
  const languagePerformance = calculateCodingLanguagePerformance(submissions);

  const weights = options.weights || DEFAULT_CODING_SUBCOMPONENT_WEIGHTS;
  const subcomponents = [
    { key: "CODING_PROBLEM_SOLVING", name: "Problem-Solving Performance", weight: Number(weights.CODING_PROBLEM_SOLVING ?? 30), score: problemSolving.score, missing_data: problemSolving.missing_data },
    { key: "CODING_TEST_ACCURACY", name: "Test-Case Accuracy", weight: Number(weights.CODING_TEST_ACCURACY ?? 30), score: testAccuracy.score, missing_data: testAccuracy.missing_data },
    { key: "CODING_DIFFICULTY", name: "Difficulty-Based Performance", weight: Number(weights.CODING_DIFFICULTY ?? 20), score: difficultyPerf.score, missing_data: difficultyPerf.missing_data },
    { key: "CODING_ASSESSMENT", name: "Coding Assessment Performance", weight: Number(weights.CODING_ASSESSMENT ?? 15), score: assessmentPerf.score, missing_data: assessmentPerf.missing_data },
    { key: "CODING_EXECUTION", name: "Execution Performance", weight: Number(weights.CODING_EXECUTION ?? 5), score: executionPerf.score, missing_data: executionPerf.missing_data },
  ];

  const available = subcomponents.filter((s) => s.score !== null && !s.missing_data && s.weight > 0);
  const totalW = available.reduce((sum, s) => sum + s.weight, 0);
  const overallCodingScore =
    totalW > 0
      ? Number((available.reduce((sum, s) => sum + s.score * s.weight, 0) / totalW).toFixed(2))
      : null;

  const validSubs = (submissions || []).filter(isValidEvaluatedCodingSubmission);
  const chronoScores = validSubs.map(getSubmissionPercentage);
  let trend = { trend: "INSUFFICIENT_HISTORY", delta: 0 };
  if (chronoScores.length >= 2) {
    const delta = Number((chronoScores[chronoScores.length - 1] - chronoScores[0]).toFixed(2));
    trend = {
      trend: delta >= 5 ? "IMPROVING" : delta <= -5 ? "DECLINING" : "STABLE",
      delta,
    };
  }

  return {
    student_id: sId,
    overall_coding_score: overallCodingScore,
    evidence_coverage_percentage: Number(((available.length / subcomponents.length) * 100).toFixed(2)),
    subcomponent_breakdown: subcomponents,
    problem_solving: problemSolving,
    test_case_accuracy: testAccuracy,
    difficulty_performance: difficultyPerf.by_difficulty,
    language_performance: languagePerformance,
    assessment_performance: assessmentPerf,
    execution_performance: executionPerf,
    trend,
    last_calculated_at: new Date(),
  };
}

export async function getCodingReadinessProfile(studentId, actor = {}) {
  if (!actor || !actor.role) throw httpError(401, "Authentication required");
  const targetId = actor.role === "Student" ? actor.userId : studentId;
  if (actor.role === "Student" && studentId && String(studentId) !== String(actor.userId)) {
    throw httpError(403, "Students can only view their own coding readiness score");
  }
  if (actor.role !== "Student" && !VIEWER_ROLES.has(actor.role)) {
    throw httpError(403, "Unauthorized coding readiness access");
  }
  return evaluateCodingPerformance(targetId, { instituteId: actor.instituteId || actor.collegeId || null });
}
