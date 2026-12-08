import mongoose from "mongoose";
import tbl_audit_log from "../audit/auditLog.model.js";
import { toObjectId } from "../exam/aptitude.service.js";
import { tbl_career_conversation } from "../careerAssistant/careerAssistant.model.js";
import { tbl_resume_analysis } from "../resumeAnalysis/resumeAnalysis.model.js";
import { tbl_resume_feedback } from "../resumeAnalysis/resumeFeedback.model.js";
import { tbl_ai_mock_interview_session } from "../mockInterview/mockInterview.model.js";
import { tbl_ai_interview_feedback_report } from "../mockInterview/interviewFeedbackGen.model.js";
import { tbl_ai_usage_log } from "../aiGovernance/aiGovernance.model.js";
import { getGovernanceOverview } from "../aiGovernance/aiGovernance.service.js";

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
  if (actor.role !== "Student") throw httpError(403, "Only authenticated students can access personal AI history");
  return toObjectId(actor.userId, "student_id");
}

function csvSafeCell(val) {
  let s = String(val ?? "");
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}

export async function getMyAiHistory(actor, query = {}) {
  const studentId = assertStudentActor(actor);
  const page = Math.max(1, Number(query.page || 1));
  const limit = Math.min(50, Math.max(1, Number(query.limit || 20)));

  const [convs, analyses, feedbacks, mockSessions, ivReports] = await Promise.all([
    isModelActive(tbl_career_conversation, "find")
      ? resolveQuery(tbl_career_conversation.find({ student_id: studentId, is_deleted: { $ne: true } }).select("title topic status last_message_at createdAt").sort({ createdAt: -1 }).limit(30)).catch(() => [])
      : [],
    isModelActive(tbl_resume_analysis, "find")
      ? resolveQuery(tbl_resume_analysis.find({ student_id: studentId }).select("resume_version quality_score status createdAt").sort({ createdAt: -1 }).limit(30)).catch(() => [])
      : [],
    isModelActive(tbl_resume_feedback, "find")
      ? resolveQuery(tbl_resume_feedback.find({ student_id: studentId }).select("resume_version quality_classification overall_quality_score createdAt").sort({ createdAt: -1 }).limit(30)).catch(() => [])
      : [],
    isModelActive(tbl_ai_mock_interview_session, "find")
      ? resolveQuery(tbl_ai_mock_interview_session.find({ student_id: studentId }).select("interview_type target_role status createdAt").sort({ createdAt: -1 }).limit(30)).catch(() => [])
      : [],
    isModelActive(tbl_ai_interview_feedback_report, "find")
      ? resolveQuery(tbl_ai_interview_feedback_report.find({ student_id: studentId, approval_status: { $in: ["AUTO_GENERATED_PRACTICE", "APPROVED"] } }).select("source_type interview_type approval_status createdAt").sort({ createdAt: -1 }).limit(30)).catch(() => [])
      : [],
  ]);

  let items = [
    ...(convs || []).map((c) => ({
      record_id: String(c._id),
      feature_key: "S14_01_CAREER_ASSISTANT",
      interaction_type: "CONVERSATION",
      title: c.title || "Career Guidance Session",
      status: c.status || "ACTIVE",
      created_at: c.last_message_at || c.createdAt,
      target_url: "/student/career-assistant",
    })),
    ...(analyses || []).map((a) => ({
      record_id: String(a._id),
      feature_key: "S14_02_RESUME_ANALYSIS",
      interaction_type: "RESUME_ANALYSIS",
      title: `Resume Analysis (v${a.resume_version}) — Quality ${a.quality_score}/100`,
      status: a.status || "COMPLETED",
      created_at: a.createdAt,
      target_url: "/student/resume-analysis",
    })),
    ...(feedbacks || []).map((f) => ({
      record_id: String(f._id),
      feature_key: "S14_03_RESUME_FEEDBACK",
      interaction_type: "RESUME_FEEDBACK",
      title: `Resume Feedback (v${f.resume_version}) — ${f.quality_classification}`,
      status: "COMPLETED",
      created_at: f.createdAt,
      target_url: "/student/resume-analysis",
    })),
    ...(mockSessions || []).map((m) => ({
      record_id: String(m._id),
      feature_key: "S14_06_MOCK_INTERVIEW",
      interaction_type: "MOCK_INTERVIEW",
      title: `${m.interview_type} Mock Interview — ${m.target_role}`,
      status: m.status || "IN_PROGRESS",
      created_at: m.createdAt,
      target_url: "/student/mock-interview",
    })),
    ...(ivReports || []).map((r) => ({
      record_id: String(r._id),
      feature_key: "S14_07_INTERVIEW_FEEDBACK",
      interaction_type: "INTERVIEW_FEEDBACK",
      title: `Interview Feedback (${r.source_type})`,
      status: r.approval_status,
      created_at: r.createdAt,
      target_url: "/student/mock-interview",
    })),
  ];

  if (query.feature_key) {
    items = items.filter((i) => i.feature_key === String(query.feature_key));
  }
  if (query.status) {
    items = items.filter((i) => String(i.status).toUpperCase() === String(query.status).toUpperCase());
  }

  items.sort((a, b) => {
    const tA = new Date(a.created_at || 0).getTime();
    const tB = new Date(b.created_at || 0).getTime();
    return query.sort === "oldest" ? tA - tB : tB - tA;
  });

  const total = items.length;
  const paged = items.slice((page - 1) * limit, page * limit);

  return {
    items: paged,
    pagination: { page, limit, total, total_pages: Math.max(1, Math.ceil(total / limit)) },
  };
}

export async function getMyAiUsageHistory(actor, query = {}) {
  const studentId = assertStudentActor(actor);
  const filter = { user_id: studentId };
  if (query.feature_key) filter.feature_key = String(query.feature_key);
  if (query.status) filter.status = String(query.status).toUpperCase();

  const logs = isModelActive(tbl_ai_usage_log, "find")
    ? await resolveQuery(tbl_ai_usage_log.find(filter).select("feature_key provider model status total_tokens duration_ms createdAt").sort({ createdAt: -1 }).limit(50))
    : [];
  return { usage_logs: logs || [] };
}

export async function exportMyAiHistoryCsv(actor) {
  const { usage_logs } = await getMyAiUsageHistory(actor);
  const header = ["Feature", "Provider", "Model", "Status", "Total Tokens", "Duration (ms)", "Timestamp"].map(csvSafeCell).join(",");
  const rows = usage_logs.map((u) =>
    [u.feature_key, u.provider, u.model, u.status, u.total_tokens ?? "", u.duration_ms ?? 0, u.createdAt || ""].map(csvSafeCell).join(",")
  );

  if (isModelActive(tbl_audit_log, "create")) {
    try {
      await tbl_audit_log.create({
        actor_id: actor.userId,
        actor_role: actor.role,
        action: "AI_HISTORY_EXPORTED",
        entity_type: "AI_USAGE_LOG",
        details: { row_count: rows.length },
      });
    } catch {
      // Non-blocking audit
    }
  }

  return [header, ...rows].join("\n");
}

export async function getAdminAiHistoryAnalytics(actor, query = {}) {
  return getGovernanceOverview(actor, query);
}
