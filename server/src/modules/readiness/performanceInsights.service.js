import { toObjectId } from "../exam/aptitude.service.js";
import { gatherAuthorizedStudentContext } from "../careerAssistant/careerContext.service.js";
import { generateCareerAssistantResponse } from "../careerAssistant/aiProvider.service.js";
import { getScoreTimeline } from "./scoreHistory.service.js";
import { getTpoReadinessAnalytics } from "./tpoReadinessAnalytics.service.js";

const VIEWER_ROLES = new Set(["Admin", "TPO", "College", "Faculty"]);

function httpError(statusCode, message) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

function classifyPerformance(score, missingData = false) {
  if (missingData || score === null || score === undefined) return "Insufficient Evidence";
  const n = Number(score);
  if (n >= 85) return "Excellent";
  if (n >= 70) return "Good";
  if (n >= 50) return "Satisfactory";
  return "Needs Improvement";
}

function computeTrendDirection(timeline = []) {
  if (!Array.isArray(timeline) || timeline.length < 2) return "INSUFFICIENT_HISTORY";
  const latest = timeline[0];
  if (latest?.change_status === "IMPROVED") return "IMPROVING";
  if (latest?.change_status === "DECLINED") return "DECLINING";
  return "STABLE";
}

export async function getStudentPerformanceInsights(studentId, query = {}, actor = {}) {
  if (!actor || !actor.userId) throw httpError(401, "Authentication required");
  if (actor.role === "Student" && String(actor.userId) !== String(studentId)) {
    throw httpError(403, "Forbidden: cannot access another student's performance insights");
  }
  if (actor.role !== "Student" && !VIEWER_ROLES.has(actor.role)) {
    throw httpError(403, "Insufficient permissions");
  }

  const stuObjId = toObjectId(studentId, "student_id");
  const [context, timelineRes] = await Promise.all([
    gatherAuthorizedStudentContext(stuObjId, actor),
    getScoreTimeline(stuObjId, { limit: 10 }, actor).catch(() => ({ timeline: [] })),
  ]);

  const timeline = timelineRes?.timeline || [];
  const trendDirection = computeTrendDirection(timeline);
  const comp = context.components || {};

  const categories = [
    {
      category: "ACADEMIC",
      title: "Academic Performance",
      score: comp.academic?.score ?? null,
      classification: classifyPerformance(comp.academic?.score, comp.academic?.missing_data),
      evidence: comp.academic?.cgpa ? [`CGPA: ${comp.academic.cgpa}`] : ["Academic records evaluated via S13-03"],
      source_module: "S13-03 Academic Performance",
    },
    {
      category: "APTITUDE",
      title: "Aptitude Performance",
      score: comp.aptitude?.score ?? null,
      classification: classifyPerformance(comp.aptitude?.score, comp.aptitude?.missing_data),
      evidence: ["Exam Engine & Practice Assessments (S13-05)"],
      source_module: "S13-05 Aptitude Performance",
    },
    {
      category: "CODING",
      title: "Coding Performance",
      score: comp.coding?.score ?? null,
      classification: classifyPerformance(comp.coding?.score, comp.coding?.missing_data),
      evidence: [`Solved problems: ${comp.coding?.solved_count ?? 0}`],
      source_module: "S13-06 Coding Performance & Step 11",
    },
    {
      category: "TECHNICAL",
      title: "Technical Skills",
      score: comp.technical?.score ?? null,
      classification: classifyPerformance(comp.technical?.score, comp.technical?.missing_data),
      evidence: [`Verified languages: ${(comp.technical?.verified_languages || []).join(", ") || "None yet"}`],
      source_module: "S13-04 Technical Skills",
    },
    {
      category: "TRAINING",
      title: "Training Progress",
      score: context.training?.enrolled_count > 0 ? 75 : null,
      classification: context.training?.enrolled_count > 0 ? "Good" : "Insufficient Evidence",
      evidence: [`Enrolled programs: ${context.training?.enrolled_count ?? 0}`],
      source_module: "Step 12 Training & Skill Development",
    },
    {
      category: "INTERVIEW",
      title: "Interview Readiness",
      score: comp.interview?.score ?? null,
      classification: classifyPerformance(comp.interview?.score, comp.interview?.missing_data),
      evidence: ["Official S13-07 Interview Readiness (separate from AI Mock practice)"],
      source_module: "S13-07 Interview Readiness",
    },
  ];

  const insights = categories.map((c) => {
    const isInsufficient = c.classification === "Insufficient Evidence";
    const isWeak = c.classification === "Needs Improvement";
    return {
      title: isInsufficient
        ? `${c.title}: Insufficient Evidence`
        : isWeak
          ? `${c.title} Needs Improvement`
          : `${c.title}: ${c.classification}`,
      category: c.category,
      description: isInsufficient
        ? `No sufficient verified evidence for ${c.title} yet. Missing data is not treated as zero.`
        : `Current ${c.title} is ${c.score}/100 (${c.classification}).`,
      supporting_evidence: c.evidence,
      source_module: c.source_module,
      observation_period: query.period || "CURRENT_TERM",
      trend_direction: trendDirection,
      confidence: isInsufficient ? "LOW" : "HIGH",
      priority: isWeak ? "HIGH" : isInsufficient ? "MEDIUM" : "LOW",
      recommended_action: isWeak
        ? `Complete targeted Step 11/12 practice for ${c.title}.`
        : isInsufficient
          ? `Attempt a verified assessment in ${c.source_module}.`
          : `Maintain consistency in ${c.title}.`,
    };
  });

  const aiSummaryRes = await generateCareerAssistantResponse({
    message: `Summarize student performance insights across categories without inventing any scores. Official readiness: ${context.readiness?.overall_score ?? "Insufficient Data"}.`,
    contextSummary: {
      readiness: context.readiness,
      trend: trendDirection,
      categories: categories.map((c) => ({ category: c.category, classification: c.classification, score: c.score })),
    },
    topic: "READINESS_SCORE",
  });

  const catFilter = query.category ? String(query.category).toUpperCase() : "";
  const filteredInsights = catFilter ? insights.filter((i) => i.category === catFilter) : insights;

  return {
    overview: {
      official_readiness_score: context.readiness?.overall_score ?? null,
      readiness_level: context.readiness?.readiness_level || "Insufficient Data",
      evidence_coverage_percentage: context.readiness?.evidence_coverage_percentage ?? 0,
      trend_direction: trendDirection,
      ai_summary: aiSummaryRes.text,
    },
    categories,
    insights: filteredInsights,
    recommendations: context.recommendations || [],
    note: "Performance insights reuse Step 13 & S14-01 data and never modify official employability scores.",
  };
}

export async function getInstitutionalPerformanceInsights(query = {}, actor = {}) {
  return getTpoReadinessAnalytics(query, actor);
}
