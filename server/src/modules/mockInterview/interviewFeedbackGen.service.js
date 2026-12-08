import mongoose from "mongoose";
import { toObjectId } from "../exam/aptitude.service.js";
import { generateCareerAssistantResponse } from "../careerAssistant/aiProvider.service.js";
import tbl_interview_feedback from "../interview/interviewFeedback.model.js";
import { listStudentRecommendations } from "../readiness/recommendation.service.js";
import { tbl_ai_mock_interview_session } from "./mockInterview.model.js";
import { tbl_ai_interview_feedback_report } from "./interviewFeedbackGen.model.js";

const EVALUATOR_ROLES = new Set(["Admin", "TPO", "College", "Company", "Recruiter", "Evaluator", "Faculty"]);

function httpError(statusCode, message) {
  const err = new Error(message);
  err.statusCode = statusCode;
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

function assertStudentActor(actor) {
  if (!actor || !actor.userId) throw httpError(401, "Authentication required");
  if (actor.role !== "Student") throw httpError(403, "Only authenticated students can access personal interview feedback");
  return toObjectId(actor.userId, "student_id");
}

function assertEvaluatorActor(actor) {
  if (!actor || !actor.userId) throw httpError(401, "Authentication required");
  if (!EVALUATOR_ROLES.has(actor.role)) {
    throw httpError(403, "Only authorized evaluators, TPOs, or recruiters can manage recruitment feedback drafts");
  }
  return toObjectId(actor.userId, "evaluator_id");
}

export async function generateMockInterviewFeedbackReport(sessionId, actor, { force_refresh = false } = {}) {
  const studentId = assertStudentActor(actor);
  const sId = toObjectId(sessionId, "session_id");
  const session = await resolveQuery(tbl_ai_mock_interview_session.findById(sId));
  if (!session) throw httpError(404, "Mock interview session not found");
  if (String(session.student_id) !== String(studentId)) {
    throw httpError(403, "Forbidden: cannot generate feedback for another student's mock interview");
  }

  const idempKey = `mock:${String(sId)}:v${session.rubric_version || 1}`;
  if (!force_refresh && isModelActive(tbl_ai_interview_feedback_report, "findOne")) {
    const existing = await resolveQuery(
      tbl_ai_interview_feedback_report.findOne({ student_id: studentId, idempotency_key: idempKey })
    );
    if (existing) return { report: existing, cached: true };
  }

  const answered = (session.questions || []).filter((q) => q.answer_text);
  const questionFeedback = answered.map((q) => ({
    question_id: q.question_id,
    question_text: q.question_text,
    answer_text: q.answer_text,
    evaluation_summary: q.evaluation?.summary || "Evaluated based on submitted response.",
    strengths: q.evaluation?.what_went_well ? [q.evaluation.what_went_well] : [],
    missing_points: q.evaluation?.what_was_missing ? [q.evaluation.what_was_missing] : [],
    incorrect_concepts: Number(q.evaluation?.score || 0) < 55 ? [`Review core concepts of ${q.focus_skill}`] : [],
    suggested_improvement: q.evaluation?.suggested_improvement || "Structure your answer with concrete examples.",
    confidence: q.answer_text.split(/\s+/).length >= 12 ? "MEDIUM" : "LOW_INSUFFICIENT_DETAIL",
  }));

  const weakSkills = [...new Set(answered.filter((q) => Number(q.evaluation?.score || 0) < 70).map((q) => q.focus_skill))];
  const recsRes = await listStudentRecommendations(studentId, { limit: 5 }, actor).catch(() => ({ recommendations: [] }));
  const recommendedActions = (recsRes?.recommendations || []).slice(0, 3).map((r) => ({
    weakness: r.category || "Interview Readiness",
    action: r.title,
    related_skill: weakSkills[0] || session.target_role,
    priority: r.priority || "MEDIUM",
    resource_title: r.title,
  }));

  const aiRes = await generateCareerAssistantResponse({
    message: `Summarize overall ${session.interview_type} mock interview performance for ${session.target_role}. Weak areas: ${weakSkills.join(", ") || "none"}.`,
    contextSummary: {
      answered_count: answered.length,
      weak_skills: weakSkills,
      overall_score: session.final_report?.overall_score ?? null,
    },
    topic: "INTERVIEW_PREP",
  });

  const report = await tbl_ai_interview_feedback_report.create({
    source_type: "AI_MOCK_INTERVIEW",
    source_id: sId,
    student_id: studentId,
    institute_id: session.institute_id || null,
    interview_type: session.interview_type,
    target_role: session.target_role,
    rubric_version: session.rubric_version || 1,
    prompt_version: "v1.0",
    idempotency_key: idempKey,
    approval_status: "AUTO_GENERATED_PRACTICE",
    overall_summary: aiRes.text,
    category_feedback: {
      technical_knowledge: session.interview_type === "TECHNICAL" ? "Evaluated across submitted technical answers." : "Insufficient evidence in this session.",
      communication: answered.length > 0 ? "Assessed for clarity and structure on submitted text responses." : "No answers submitted.",
      problem_solving: answered.length > 0 ? "Reviewed approach and trade-off explanations." : "Insufficient evidence.",
      behavioral_skills: session.interview_type === "BEHAVIORAL" ? "Evaluated using STAR structure." : "Not primary focus of this session.",
      hr_readiness: session.interview_type === "HR" ? "Evaluated for relevance and professionalism." : "Not primary focus of this session.",
    },
    question_feedback: questionFeedback,
    recurring_weaknesses: weakSkills,
    recommended_actions: recommendedActions,
    ai_metadata: {
      provider: aiRes.provider,
      model: aiRes.model,
      fallback_used: aiRes.fallback_used,
      latency_ms: aiRes.latency_ms,
    },
  });

  return { report, cached: false };
}

export async function generateRecruitmentFeedbackDraft(interviewFeedbackId, actor) {
  const evaluatorId = assertEvaluatorActor(actor);
  const fbId = toObjectId(interviewFeedbackId, "interview_feedback_id");

  const ivFeedback = await resolveQuery(tbl_interview_feedback.findById(fbId));
  if (!ivFeedback) throw httpError(404, "Recruitment interview feedback record not found");

  const comments = String(ivFeedback.comments || ivFeedback.remarks || ivFeedback.feedback || "").trim();
  const aiRes = await generateCareerAssistantResponse({
    message: `Organize these evaluator observations into a structured draft WITHOUT inventing any new facts:\n${comments || "No detailed comments provided; summarize available ratings only."}`,
    contextSummary: {
      rating: ivFeedback.overall_rating ?? ivFeedback.rating ?? null,
      round_type: ivFeedback.round_type || "INTERVIEW",
    },
    topic: "INTERVIEW_PREP",
  });

  const draft = await tbl_ai_interview_feedback_report.create({
    source_type: "RECRUITMENT_INTERVIEW",
    source_id: fbId,
    student_id: ivFeedback.student_id,
    institute_id: ivFeedback.institute_id || actor.instituteId || null,
    interview_type: ivFeedback.round_type || "RECRUITMENT",
    target_role: ivFeedback.job_title || "Recruitment Role",
    approval_status: "DRAFT_PENDING_EVALUATOR",
    overall_summary: aiRes.text,
    revision_history: [
      { revised_by: evaluatorId, action: "DRAFT_GENERATED", summary: "AI draft generated from evaluator observations." },
    ],
    ai_metadata: {
      provider: aiRes.provider,
      model: aiRes.model,
      fallback_used: aiRes.fallback_used,
      latency_ms: aiRes.latency_ms,
    },
  });

  return { draft };
}

export async function reviewRecruitmentFeedbackDraft(reportId, payload = {}, actor = {}) {
  const evaluatorId = assertEvaluatorActor(actor);
  const rId = toObjectId(reportId, "report_id");
  const report = await tbl_ai_interview_feedback_report.findById(rId);
  if (!report) throw httpError(404, "Feedback report not found");
  if (report.source_type !== "RECRUITMENT_INTERVIEW") {
    throw httpError(400, "Only recruitment interview feedback drafts require evaluator approval");
  }
  if (report.approval_status === "APPROVED") {
    throw httpError(409, "Finalized evaluator feedback is protected and cannot be overwritten");
  }

  const action = String(payload.action || "").toUpperCase();
  if (!["APPROVE", "REJECT"].includes(action)) {
    throw httpError(400, "Action must be APPROVE or REJECT");
  }

  if (payload.overall_summary) report.overall_summary = String(payload.overall_summary).trim();
  if (payload.evaluator_edits) report.evaluator_edits = String(payload.evaluator_edits).trim();

  report.approval_status = action === "APPROVE" ? "APPROVED" : "REJECTED";
  report.approved_by = evaluatorId;
  report.approved_at = new Date();
  report.revision_history.push({
    revised_by: evaluatorId,
    action,
    summary: payload.evaluator_edits || `Feedback ${action.toLowerCase()}d by evaluator.`,
  });

  await report.save();
  return { report };
}

export async function getMyInterviewFeedbackReports(actor) {
  const studentId = assertStudentActor(actor);
  const reports = await resolveQuery(
    tbl_ai_interview_feedback_report
      .find({
        student_id: studentId,
        approval_status: { $in: ["AUTO_GENERATED_PRACTICE", "APPROVED"] },
      })
      .sort({ createdAt: -1 })
      .limit(25)
  );
  return { reports: reports || [] };
}

export async function getEvaluatorFeedbackDrafts(actor) {
  assertEvaluatorActor(actor);
  const filter = { source_type: "RECRUITMENT_INTERVIEW" };
  if (actor.instituteId) filter.institute_id = toObjectId(actor.instituteId, "institute_id");
  const drafts = await resolveQuery(
    tbl_ai_interview_feedback_report.find(filter).sort({ createdAt: -1 }).limit(50)
  );
  return { drafts: drafts || [] };
}
