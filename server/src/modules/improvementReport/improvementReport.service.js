import mongoose from "mongoose";
import * as XLSX from "xlsx";
import { getStudentSectionPerformance } from "../sectionPerformance/sectionPerformance.service.js";
import { getConsolidatedStudentPracticeDashboard } from "../studentPractice/studentPractice.service.js";
import TestAttempt from "../preparation/mocktest/testattempt.model.js";
import MockTest from "../preparation/mocktest/mocktest.model.js";
import { toObjectId } from "../exam/aptitude.service.js";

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

function round2(val) {
  return Number(Number(val || 0).toFixed(2));
}

function sanitizeFormulaCell(val) {
  const str = String(val ?? "");
  return /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
}

function assertStudentActor(actor = {}, query = {}) {
  if (!actor || !actor.userId) throw httpError(401, "Authentication required");
  if (actor.role !== "Student") {
    throw httpError(403, "Only students can access Student Improvement Reports");
  }
  if (query.student_id && String(query.student_id) !== String(actor.userId)) {
    throw httpError(403, "Students cannot access another student's improvement reports");
  }
  return toObjectId(actor.userId, "student_id");
}

export function resolveReportingPeriods(query = {}, now = new Date()) {
  const period = String(query.period || "30d").toLowerCase();
  const end = query.date_to ? new Date(query.date_to) : new Date(now);
  let start;

  if (period === "custom" && query.date_from) {
    start = new Date(query.date_from);
  } else {
    const daysMap = { "7d": 7, "30d": 30, "3m": 90, "6m": 180, "12m": 365 };
    const days = daysMap[period] || 30;
    start = new Date(end.getTime() - days * 86400 * 1000);
  }

  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) {
    throw httpError(400, "Invalid reporting date range");
  }

  const spanMs = Math.max(86400 * 1000, end.getTime() - start.getTime());
  const prevEnd = new Date(start.getTime() - 1);
  const prevStart = new Date(prevEnd.getTime() - spanMs);

  return {
    period,
    current: { date_from: start.toISOString(), date_to: end.toISOString() },
    previous: { date_from: prevStart.toISOString(), date_to: prevEnd.toISOString() },
  };
}

function computeDelta(currVal, prevVal, hasPrevBaseline) {
  if (!hasPrevBaseline) {
    return {
      point_difference: null,
      percentage_change: null,
      direction: "INSUFFICIENT_BASELINE",
    };
  }
  const diff = round2(currVal - prevVal);
  const pctChange = prevVal > 0 ? round2((diff / prevVal) * 100) : null;
  return {
    point_difference: diff,
    percentage_change: pctChange,
    direction: diff > 0 ? "IMPROVED" : diff < 0 ? "DECLINED" : "UNCHANGED",
  };
}

function classifyTopicImprovement(currAcc, prevAcc, attemptedCount, hasPrev, minAttempts = 3) {
  if (attemptedCount < minAttempts) return "Insufficient Data";
  if (hasPrev && currAcc - prevAcc >= 5) return "Improving";
  if (currAcc >= 75) return "Strong";
  if (currAcc < 50) return "Weak";
  return "Needs Practice";
}

export async function getComparableAttemptComparisons(studentId) {
  const attempts = isModelActive(TestAttempt, "find")
    ? await resolveQuery(TestAttempt.find({ student_id: studentId, status: "completed" }))
    : [];

  const byMock = new Map();
  for (const att of attempts) {
    if (!att.mock_test_id) continue;
    const key = String(att.mock_test_id);
    if (!byMock.has(key)) byMock.set(key, []);
    byMock.get(key).push(att);
  }

  const multiMockIds = Array.from(byMock.entries())
    .filter(([, list]) => list.length >= 2)
    .map(([id]) => id);
  const mocks =
    multiMockIds.length > 0 && isModelActive(MockTest, "find")
      ? await resolveQuery(MockTest.find({ _id: { $in: multiMockIds } }))
      : [];
  const mockTitleMap = new Map(mocks.map((m) => [String(m._id), m.title]));

  const comparisons = [];
  for (const [mockId, list] of byMock.entries()) {
    if (list.length < 2) continue;
    const sorted = [...list].sort(
      (a, b) => new Date(a.completed_at || a.createdAt || 0) - new Date(b.completed_at || b.createdAt || 0),
    );
    const mapped = sorted.map((a, idx) => {
      const maxScore = Number(a.max_score || 1);
      const pct = Number(a.percentage ?? round2((Number(a.score || 0) / maxScore) * 100));
      return {
        attempt_number: idx + 1,
        attempt_id: String(a._id),
        attempt_date: a.completed_at || a.createdAt || null,
        score: Number(a.score || 0),
        max_score: maxScore,
        percentage: pct,
        correct_answers: Number(a.correct_answers || 0),
        wrong_answers: Number(a.wrong_answers || 0),
      };
    });
    const best = mapped.reduce((b, cur) => (cur.percentage > b.percentage ? cur : b), mapped[0]);
    const latest = mapped[mapped.length - 1];
    const first = mapped[0];
    comparisons.push({
      mock_test_id: mockId,
      title: mockTitleMap.get(mockId) || "Assessment",
      attempts: mapped,
      best_attempt_number: best.attempt_number,
      latest_attempt_number: latest.attempt_number,
      score_difference: round2(latest.score - first.score),
      accuracy_difference_pp: round2(latest.percentage - first.percentage),
    });
  }
  return comparisons;
}

export async function getStudentImprovementReport(query = {}, actor = {}, now = new Date()) {
  const studentId = assertStudentActor(actor, query);
  const periods = resolveReportingPeriods(query, now);
  const minAttempts = Number(query.min_attempts || 3);

  const commonFilters = {};
  if (query.section) commonFilters.section = query.section;
  if (query.topic) commonFilters.topic = query.topic;
  if (query.difficulty) commonFilters.difficulty = query.difficulty;
  if (query.subject_id) commonFilters.subject_id = query.subject_id;
  if (query.mock_test_id) commonFilters.mock_test_id = query.mock_test_id;

  const [currReport, prevReport, practiceDash, attemptComparisons] = await Promise.all([
    getStudentSectionPerformance({ ...commonFilters, ...periods.current }, actor),
    getStudentSectionPerformance({ ...commonFilters, ...periods.previous }, actor),
    getConsolidatedStudentPracticeDashboard({}, actor, now).catch(() => null),
    getComparableAttemptComparisons(studentId),
  ]);

  const hasPrevBaseline = (prevReport.summary?.total_tests_attempted || 0) > 0;
  const currScore = currReport.summary?.average_score_pct ?? 0;
  const prevScore = prevReport.summary?.average_score_pct ?? 0;
  const currAcc = currReport.summary?.overall_accuracy ?? 0;
  const prevAcc = prevReport.summary?.overall_accuracy ?? 0;

  const scoreDelta = computeDelta(currScore, prevScore, hasPrevBaseline);
  const accDelta = computeDelta(currAcc, prevAcc, hasPrevBaseline);

  const prevTopicMap = new Map(
    (prevReport.topics || []).map((t) => [`${t.section_name}::${t.topic_name}`, t]),
  );
  const topics = (currReport.topics || []).map((t) => {
    const prev = prevTopicMap.get(`${t.section_name}::${t.topic_name}`);
    const hasPrevTopic = Boolean(prev && prev.attempted_questions >= minAttempts);
    const status = classifyTopicImprovement(
      t.accuracy_percentage,
      prev?.accuracy_percentage ?? 0,
      t.attempted_questions,
      hasPrevTopic,
      minAttempts,
    );
    return {
      ...t,
      previous_accuracy: prev ? prev.accuracy_percentage : null,
      accuracy_change_pp: hasPrevTopic
        ? round2(t.accuracy_percentage - prev.accuracy_percentage)
        : null,
      status,
    };
  });

  const prevSecMap = new Map((prevReport.sections || []).map((s) => [s.section_name, s]));
  const sections = (currReport.sections || []).map((s) => {
    const prev = prevSecMap.get(s.section_name);
    const hasPrevSec = Boolean(prev && prev.attempted_questions >= minAttempts);
    return {
      ...s,
      previous_score_pct: prev ? prev.section_percentage : null,
      previous_accuracy: prev ? prev.accuracy_percentage : null,
      score_change_pp: hasPrevSec ? round2(s.section_percentage - prev.section_percentage) : null,
      accuracy_change_pp: hasPrevSec
        ? round2(s.accuracy_percentage - prev.accuracy_percentage)
        : null,
    };
  });

  // Rule-based descriptive insights (strictly grounded in actual data)
  const insights = [];
  if ((currReport.summary?.total_tests_attempted || 0) === 0) {
    insights.push({
      type: "INSUFFICIENT_DATA",
      message: "Complete at least one assessment in this period to generate improvement insights.",
      link: "/dashboard/student/preparation/practice-dashboard",
    });
  } else {
    if (accDelta.direction === "IMPROVED") {
      insights.push({
        type: "ACCURACY_UP",
        message: `Overall accuracy improved by +${accDelta.point_difference} percentage points compared to the previous period.`,
        link: "/dashboard/student/preparation/section-performance",
      });
    } else if (accDelta.direction === "DECLINED") {
      insights.push({
        type: "ACCURACY_DOWN",
        message: `Overall accuracy declined by ${accDelta.point_difference} percentage points compared to the previous period.`,
        link: "/dashboard/student/preparation/subjects",
      });
    }
    const easyAcc = currReport.difficulty_breakdown?.find((d) => d.difficulty === "easy");
    const hardAcc = currReport.difficulty_breakdown?.find((d) => d.difficulty === "hard");
    if (easyAcc?.attempted >= minAttempts && hardAcc?.attempted >= minAttempts && hardAcc.accuracy_percentage < easyAcc.accuracy_percentage) {
      insights.push({
        type: "DIFFICULTY_GAP",
        message: `Hard question accuracy (${hardAcc.accuracy_percentage}%) is lower than Easy question accuracy (${easyAcc.accuracy_percentage}%).`,
        link: "/dashboard/student/preparation/test-series",
      });
    }
  }

  return {
    reporting_period: periods,
    summary: {
      current_period_score: currScore,
      previous_period_score: hasPrevBaseline ? prevScore : null,
      score_improvement: scoreDelta,
      current_accuracy: currAcc,
      previous_accuracy: hasPrevBaseline ? prevAcc : null,
      accuracy_change: accDelta,
      total_tests_attempted: currReport.summary?.total_tests_attempted ?? 0,
      topics_improved: topics.filter((t) => t.status === "Improving").length,
      topics_needing_improvement: topics.filter((t) => ["Weak", "Needs Practice"].includes(t.status)).length,
      normalization_method: "PERCENTAGE_OF_MAX_SCORE",
    },
    trends: currReport.trends || [],
    sections,
    topics,
    difficulty_breakdown: currReport.difficulty_breakdown || [],
    attempt_comparisons: attemptComparisons,
    practice_effectiveness: practiceDash
      ? {
          activities_completed: practiceDash.progress?.completed ?? 0,
          total_activities: practiceDash.progress?.total_activities ?? 0,
          completion_percentage: practiceDash.progress?.completion_percentage ?? 0,
          note: "Descriptive comparison of practice activity and observed assessment outcomes.",
        }
      : null,
    insights,
    recommendations: currReport.recommendations || [],
  };
}

export async function exportStudentImprovementReport(query = {}, actor = {}, now = new Date()) {
  const report = await getStudentImprovementReport(query, actor, now);
  const format = String(query.format || "xlsx").toLowerCase();

  const summaryRows = [
    ["Metric", "Current Value", "Previous Value", "Change (pp)"],
    [
      "Average Score (%)",
      report.summary.current_period_score,
      report.summary.previous_period_score ?? "N/A",
      report.summary.score_improvement.point_difference ?? "N/A",
    ],
    [
      "Overall Accuracy (%)",
      report.summary.current_accuracy,
      report.summary.previous_accuracy ?? "N/A",
      report.summary.accuracy_change.point_difference ?? "N/A",
    ],
    ["Tests Attempted", report.summary.total_tests_attempted, "-", "-"],
  ].map((r) => r.map(sanitizeFormulaCell));

  const sectionRows = [
    ["Section", "Attempted", "Correct", "Incorrect", "Accuracy (%)", "Score (%)", "Classification"],
    ...report.sections.map((s) =>
      [
        s.section_name,
        s.attempted_questions,
        s.correct_answers,
        s.incorrect_answers,
        s.accuracy_percentage,
        s.section_percentage,
        s.classification,
      ].map(sanitizeFormulaCell),
    ),
  ];

  if (format === "csv") {
    const lines = [...summaryRows, [], ...sectionRows].map((row) =>
      row.map((c) => `"${String(c ?? "").replace(/"/g, '""')}"`).join(","),
    );
    return {
      contentType: "text/csv; charset=utf-8",
      filename: "student-improvement-report.csv",
      buffer: Buffer.from(lines.join("\n"), "utf8"),
    };
  }

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(summaryRows), "Summary");
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(sectionRows), "Sections");
  const buffer = XLSX.write(wb, { type: "buffer", bookType: "xlsx" });
  return {
    contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    filename: "student-improvement-report.xlsx",
    buffer,
  };
}
