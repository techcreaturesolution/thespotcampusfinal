import mongoose from "mongoose";
import tbl_interview from "../interview/interview.model.js";
import tbl_interview_feedback from "../interview/interviewFeedback.model.js";
import tbl_scorecard from "../interview/scorecard.model.js";
import { toObjectId } from "../exam/aptitude.service.js";

const VIEWER_ROLES = new Set(["Admin", "TPO", "College", "Faculty"]);

export const DEFAULT_INTERVIEW_SUBCOMPONENT_WEIGHTS = Object.freeze({
  INT_TECHNICAL: 35,
  INT_HR: 25,
  INT_COMMUNICATION: 20,
  INT_CONSISTENCY: 10,
  INT_MOCK: 10,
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

function selectByMethod(vals = [], method = "AVERAGE") {
  const valid = (vals || []).filter((v) => Number.isFinite(Number(v))).map((v) => Math.min(100, Math.max(0, Number(v))));
  if (valid.length === 0) return null;
  if (method === "LATEST") return Number(valid[valid.length - 1].toFixed(2));
  if (method === "BEST") return Number(Math.max(...valid).toFixed(2));
  if (method === "WEIGHTED_AVERAGE") {
    let wSum = 0;
    let totalW = 0;
    valid.forEach((v, idx) => {
      const w = idx + 1;
      wSum += v * w;
      totalW += w;
    });
    return Number((wSum / totalW).toFixed(2));
  }
  return Number((valid.reduce((a, b) => a + b, 0) / valid.length).toFixed(2));
}

function normalizeRating(rating, maxRating = 5) {
  const r = Number(rating);
  const m = Number(maxRating || 5);
  if (!Number.isFinite(r) || !Number.isFinite(m) || m <= 0 || r < 0) return null;
  return Number(Math.min(100, Math.max(0, (r / m) * 100)).toFixed(2));
}

function isValidSession(session) {
  if (!session) return false;
  const st = String(session.status || "").toUpperCase();
  if (["CANCELLED", "NO_SHOW", "RESCHEDULED"].includes(st)) return false;
  return true;
}

function isFinalizedScorecard(sc) {
  if (!sc) return false;
  const st = String(sc.status || "").toUpperCase();
  return ["FINALIZED", "SUBMITTED", "APPROVED"].includes(st);
}

function isSubmittedFeedback(fb) {
  if (!fb) return false;
  const st = String(fb.status || "").toUpperCase();
  return !["DRAFT", "CANCELLED"].includes(st);
}

export function deduplicateFeedbacksBySession(feedbacks = []) {
  const valid = (feedbacks || []).filter(isSubmittedFeedback);
  const bySession = new Map();

  for (const fb of valid) {
    const sid = String(fb.session_id || fb._id);
    const prev = bySession.get(sid);
    // Prefer consolidated feedback or latest feedback_version
    if (
      !prev ||
      (fb.is_consolidated && !prev.is_consolidated) ||
      Number(fb.feedback_version || 1) >= Number(prev.feedback_version || 1)
    ) {
      bySession.set(sid, fb);
    }
  }
  return [...bySession.values()];
}

export function extractFeedbackCategoryScores(feedbacks = []) {
  const deduped = deduplicateFeedbacksBySession(feedbacks);
  const technicalScores = [];
  const hrScores = [];
  const communicationScores = [];
  const overallScores = [];

  for (const fb of deduped) {
    const ratings = Array.isArray(fb.category_ratings) ? fb.category_ratings : [];
    for (const cr of ratings) {
      const cat = String(cr.category || "").toUpperCase();
      const norm = normalizeRating(cr.rating, cr.max_rating || 5);
      if (norm === null) continue;
      if (cat.includes("TECH") || cat.includes("PROBLEM") || cat.includes("CODING")) {
        technicalScores.push(norm);
      } else if (cat.includes("HR") || cat.includes("BEHAV") || cat.includes("ATTITUDE") || cat.includes("CULTURE")) {
        hrScores.push(norm);
      } else if (cat.includes("COMM") || cat.includes("CLARITY") || cat.includes("PRESENTATION")) {
        communicationScores.push(norm);
      }
    }

    // Also support direct numeric fields if present
    if (fb.technical_score !== undefined && fb.technical_score !== null) {
      technicalScores.push(Math.min(100, Math.max(0, Number(fb.technical_score))));
    } else if (fb.technical_rating !== undefined && fb.technical_rating !== null) {
      const n = normalizeRating(fb.technical_rating, 5);
      if (n !== null) technicalScores.push(n);
    }

    if (fb.hr_score !== undefined && fb.hr_score !== null) {
      hrScores.push(Math.min(100, Math.max(0, Number(fb.hr_score))));
    } else if (fb.hr_rating !== undefined && fb.hr_rating !== null) {
      const n = normalizeRating(fb.hr_rating, 5);
      if (n !== null) hrScores.push(n);
    }

    if (fb.communication_score !== undefined && fb.communication_score !== null) {
      communicationScores.push(Math.min(100, Math.max(0, Number(fb.communication_score))));
    } else if (fb.communication_rating !== undefined && fb.communication_rating !== null) {
      const n = normalizeRating(fb.communication_rating, 5);
      if (n !== null) communicationScores.push(n);
    }

    if (fb.overall_score !== undefined && fb.overall_score !== null) {
      overallScores.push(Math.min(100, Math.max(0, Number(fb.overall_score))));
    } else if (fb.overall_rating !== undefined && fb.overall_rating !== null) {
      const n = normalizeRating(fb.overall_rating, 5);
      if (n !== null) overallScores.push(n);
    }
  }

  return { technicalScores, hrScores, communicationScores, overallScores, sessionCount: deduped.length };
}

export function calculateInterviewConsistencyScore(chronologicalScores = []) {
  const valid = (chronologicalScores || []).filter((s) => Number.isFinite(Number(s)));
  if (valid.length < 2) {
    return { score: null, trend: "INSUFFICIENT_HISTORY", delta: 0, missing_data: true };
  }
  const mean = valid.reduce((a, b) => a + b, 0) / valid.length;
  const variance = valid.reduce((a, b) => a + (b - mean) ** 2, 0) / valid.length;
  const stdDev = Math.sqrt(variance);
  const delta = Number((valid[valid.length - 1] - valid[0]).toFixed(2));
  const trend = delta >= 4 ? "IMPROVING" : delta <= -4 ? "DECLINING" : "STABLE";
  const score = Number(Math.min(100, Math.max(0, 100 - stdDev * 1.2 + (trend === "IMPROVING" ? 5 : 0))).toFixed(2));
  return { score, trend, delta, missing_data: false };
}

export async function evaluateInterviewReadiness(studentId, options = {}) {
  const sId = toObjectId(studentId, "student_id");
  const method = options.method || "AVERAGE";
  const minInterviews = Number(options.minInterviews ?? 1);

  const [sessions, scorecards, feedbacks] = await Promise.all([
    options.sessions
      ? options.sessions
      : isModelActive(tbl_interview, "find")
        ? resolveQuery(tbl_interview.find({ student_id: sId }).sort({ scheduled_at: 1 }))
        : [],
    options.scorecards
      ? options.scorecards
      : isModelActive(tbl_scorecard, "find")
        ? resolveQuery(tbl_scorecard.find({ student_id: sId }).sort({ finalized_at: 1 }))
        : [],
    options.feedbacks
      ? options.feedbacks
      : isModelActive(tbl_interview_feedback, "find")
        ? resolveQuery(tbl_interview_feedback.find({ student_id: sId }).sort({ createdAt: 1 }))
        : [],
  ]);

  const validSessions = (sessions || []).filter(isValidSession);
  const validSessionIds = new Set(validSessions.map((s) => String(s._id)));

  // Filter scorecards & feedbacks belonging to non-cancelled sessions (when sessions list is provided/non-empty)
  const activeScorecards = (scorecards || [])
    .filter(isFinalizedScorecard)
    .filter((sc) => validSessionIds.size === 0 || !sc.session_id || validSessionIds.has(String(sc.session_id)));

  const activeFeedbacks = (feedbacks || [])
    .filter(isSubmittedFeedback)
    .filter((fb) => validSessionIds.size === 0 || !fb.session_id || validSessionIds.has(String(fb.session_id)));

  const fbCats = extractFeedbackCategoryScores(activeFeedbacks);

  // Deduplicate scorecards per session_id (average panel evaluators per session)
  const scBySession = new Map();
  for (const sc of activeScorecards) {
    const sid = String(sc.session_id || sc._id);
    if (!scBySession.has(sid)) scBySession.set(sid, []);
    scBySession.get(sid).push(Number(sc.calculated_score ?? 0));
  }

  const sessionScoreList = [];
  const mockSessionScores = [];
  const sessionMap = new Map(validSessions.map((s) => [String(s._id), s]));

  for (const [sid, vals] of scBySession.entries()) {
    const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
    sessionScoreList.push(avg);
    const sess = sessionMap.get(sid);
    if (sess && !sess.placement_drive_id) {
      mockSessionScores.push(avg);
    }
  }
  for (const s of validSessions) {
    const sid = String(s._id);
    if (!scBySession.has(sid) && s.percentage !== undefined && s.percentage !== null) {
      const pct = Number(s.percentage);
      sessionScoreList.push(pct);
      if (!s.placement_drive_id) mockSessionScores.push(pct);
    }
  }

  const techScore = selectByMethod(
    fbCats.technicalScores.length > 0 ? fbCats.technicalScores : sessionScoreList,
    method,
  );
  const hrScore = selectByMethod(fbCats.hrScores, method);
  const commScore = selectByMethod(fbCats.communicationScores, method);
  const mockScore = selectByMethod(
    mockSessionScores.length > 0 ? mockSessionScores : fbCats.overallScores,
    method,
  );
  const consistency = calculateInterviewConsistencyScore(
    sessionScoreList.length >= 2 ? sessionScoreList : fbCats.overallScores,
  );

  const weights = options.weights || DEFAULT_INTERVIEW_SUBCOMPONENT_WEIGHTS;
  const subcomponents = [
    { key: "INT_TECHNICAL", name: "Technical Interview", weight: Number(weights.INT_TECHNICAL ?? 35), score: techScore, missing_data: techScore === null },
    { key: "INT_HR", name: "HR Interview", weight: Number(weights.INT_HR ?? 25), score: hrScore, missing_data: hrScore === null },
    { key: "INT_COMMUNICATION", name: "Communication Skills", weight: Number(weights.INT_COMMUNICATION ?? 20), score: commScore, missing_data: commScore === null },
    { key: "INT_CONSISTENCY", name: "Interview Consistency", weight: Number(weights.INT_CONSISTENCY ?? 10), score: consistency.score, missing_data: consistency.missing_data },
    { key: "INT_MOCK", name: "Mock & Practice Interviews", weight: Number(weights.INT_MOCK ?? 10), score: mockScore, missing_data: mockScore === null },
  ];

  const available = subcomponents.filter((s) => s.score !== null && !s.missing_data && s.weight > 0);
  const totalW = available.reduce((sum, s) => sum + s.weight, 0);
  const evaluatedSessionsCount = Math.max(scBySession.size, fbCats.sessionCount, sessionScoreList.length);

  let overallInterviewScore =
    totalW > 0
      ? Number((available.reduce((sum, s) => sum + s.score * s.weight, 0) / totalW).toFixed(2))
      : null;

  let readinessStatus = "Not Started";
  if (evaluatedSessionsCount === 0 && available.length === 0) {
    readinessStatus = "Not Started";
  } else if (evaluatedSessionsCount < minInterviews || available.length === 0) {
    readinessStatus = "Insufficient Evidence";
    if (evaluatedSessionsCount < minInterviews) overallInterviewScore = null;
  } else if (overallInterviewScore >= 70) {
    readinessStatus = "Ready";
  } else {
    readinessStatus = "Needs Improvement";
  }

  return {
    student_id: sId,
    overall_interview_score: overallInterviewScore,
    readiness_status: readinessStatus,
    evidence_coverage_percentage: Number(((available.length / subcomponents.length) * 100).toFixed(2)),
    evaluated_sessions_count: evaluatedSessionsCount,
    subcomponent_breakdown: subcomponents,
    consistency,
    last_calculated_at: new Date(),
  };
}

export async function getInterviewReadinessProfile(studentId, actor = {}) {
  if (!actor || !actor.role) throw httpError(401, "Authentication required");
  const targetId = actor.role === "Student" ? actor.userId : studentId;
  if (actor.role === "Student" && studentId && String(studentId) !== String(actor.userId)) {
    throw httpError(403, "Students can only view their own interview readiness score");
  }
  if (actor.role !== "Student" && !VIEWER_ROLES.has(actor.role)) {
    throw httpError(403, "Unauthorized interview readiness access");
  }
  return evaluateInterviewReadiness(targetId, { instituteId: actor.instituteId || actor.collegeId || null });
}
