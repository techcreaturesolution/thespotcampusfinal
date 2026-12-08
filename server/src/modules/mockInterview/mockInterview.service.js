import mongoose from "mongoose";
import { toObjectId } from "../exam/aptitude.service.js";
import { generateCareerAssistantResponse, sanitizeUntrustedStudentMessage } from "../careerAssistant/aiProvider.service.js";
import { detectMissingSkills } from "../readiness/missingSkills.service.js";
import {
  DEFAULT_MOCK_RUBRIC_WEIGHTS,
  MOCK_INTERVIEW_DIFFICULTIES,
  MOCK_INTERVIEW_TYPES,
  tbl_ai_mock_interview_session,
} from "./mockInterview.model.js";

const TPO_ROLES = new Set(["Admin", "TPO", "College", "Faculty"]);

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
  if (actor.role !== "Student") throw httpError(403, "Only authenticated students can run AI mock interviews");
  return toObjectId(actor.userId, "student_id");
}

export function getMockInterviewTemplates() {
  return {
    templates: [
      { id: "tech_sde", title: "Technical SDE Practice", interview_type: "TECHNICAL", target_role: "Software Developer", difficulty: "Intermediate", question_count: 5 },
      { id: "hr_general", title: "HR & Communication Practice", interview_type: "HR", target_role: "Campus Placement", difficulty: "Beginner", question_count: 5 },
      { id: "behavioral_star", title: "Behavioral (STAR) Practice", interview_type: "BEHAVIORAL", target_role: "Software Engineer", difficulty: "Intermediate", question_count: 4 },
      { id: "backend_role", title: "Backend Developer Role Practice", interview_type: "ROLE_SPECIFIC", target_role: "Backend Developer", difficulty: "Intermediate", question_count: 5 },
    ],
    rubric_weights: DEFAULT_MOCK_RUBRIC_WEIGHTS,
    note: "AI Mock Interviews are practice simulations only and remain separate from official recruitment interviews and Step 13 readiness scores.",
  };
}

function buildSeedQuestions({ interviewType, targetRole, difficulty, count, focusSkills = [] }) {
  const skillA = focusSkills[0] || "Data Structures & Algorithms";
  const skillB = focusSkills[1] || "Database & API Design";

  const banks = {
    TECHNICAL: [
      `[${difficulty}] Explain the core concepts and trade-offs of ${skillA} in a ${targetRole} project.`,
      `[${difficulty}] How would you design and optimize ${skillB} for high-concurrency requests?`,
      `[${difficulty}] Walk through how you debug a memory leak or slow query in production.`,
      `[${difficulty}] Compare synchronous vs asynchronous execution and when to use each.`,
      `[${difficulty}] Describe a technical challenge you solved and how you verified correctness.`,
    ],
    HR: [
      `Introduce yourself and explain why you are interested in ${targetRole} roles.`,
      `Describe a time you worked in a team and handled a disagreement constructively.`,
      `What is one technical area you are actively improving right now, and how?`,
      `How do you prioritize tasks when multiple deadlines overlap?`,
      `Where do you see your technical growth over the next 12 months?`,
    ],
    BEHAVIORAL: [
      `[STAR] Describe a situation where you had to learn a new technology quickly to meet a goal.`,
      `[STAR] Tell me about a mistake or bug you introduced and how you resolved it.`,
      `[STAR] Share an example where you took initiative without being asked.`,
      `[STAR] Describe a high-pressure situation during a project or exam and how you stayed organized.`,
    ],
  };

  const pool = banks[interviewType] || banks.TECHNICAL;
  return Array.from({ length: count }, (_, idx) => ({
    question_id: `q_${idx + 1}`,
    order: idx + 1,
    question_text: pool[idx % pool.length],
    question_type: interviewType,
    focus_skill: focusSkills[idx % Math.max(1, focusSkills.length)] || targetRole,
    is_followup: false,
  }));
}

export async function createMockInterviewSession(actor, payload = {}) {
  const studentId = assertStudentActor(actor);
  const interviewType = MOCK_INTERVIEW_TYPES.includes(payload.interview_type) ? payload.interview_type : "TECHNICAL";
  const difficulty = MOCK_INTERVIEW_DIFFICULTIES.includes(payload.difficulty) ? payload.difficulty : "Intermediate";
  const targetRole = String(payload.target_role || "Software Developer").trim().slice(0, 120);
  const questionCount = Math.min(10, Math.max(1, Number(payload.question_count || 5)));
  const durationMinutes = Math.min(90, Math.max(5, Number(payload.duration_minutes || 20)));

  let focusSkills = Array.isArray(payload.focus_skills) ? payload.focus_skills.map((s) => String(s).trim()).filter(Boolean) : [];
  if (focusSkills.length === 0) {
    try {
      const missingRes = await detectMissingSkills(studentId, {}, actor);
      focusSkills = (missingRes?.skills || [])
        .filter((s) => s.status !== "MET")
        .slice(0, 3)
        .map((s) => s.skill_name);
    } catch {
      focusSkills = [];
    }
  }

  const questions = buildSeedQuestions({
    interviewType,
    targetRole,
    difficulty,
    count: questionCount,
    focusSkills,
  });

  const session = await tbl_ai_mock_interview_session.create({
    student_id: studentId,
    institute_id: actor.instituteId ? toObjectId(actor.instituteId, "institute_id") : null,
    interview_type: interviewType,
    target_role: targetRole,
    company_name: String(payload.company_name || "").trim().slice(0, 120),
    difficulty,
    question_count: questionCount,
    duration_minutes: durationMinutes,
    focus_skills: focusSkills,
    status: "IN_PROGRESS",
    current_question_index: 0,
    questions,
    is_practice_simulation: true,
  });

  return { session };
}

export async function listMyMockInterviews(actor) {
  const studentId = assertStudentActor(actor);
  const sessions = await resolveQuery(
    tbl_ai_mock_interview_session
      .find({ student_id: studentId })
      .sort({ createdAt: -1 })
      .limit(20)
  );
  return { sessions: sessions || [] };
}

export async function getMockInterviewSession(sessionId, actor) {
  const studentId = assertStudentActor(actor);
  const sId = toObjectId(sessionId, "session_id");
  const session = await resolveQuery(tbl_ai_mock_interview_session.findById(sId));
  if (!session) throw httpError(404, "Mock interview session not found");
  if (String(session.student_id) !== String(studentId)) {
    throw httpError(403, "Forbidden: cannot access another student's mock interview");
  }
  return { session };
}

export async function submitMockAnswer(sessionId, questionId, answerText, actor) {
  const studentId = assertStudentActor(actor);
  const sId = toObjectId(sessionId, "session_id");
  const session = await tbl_ai_mock_interview_session.findById(sId);
  if (!session) throw httpError(404, "Mock interview session not found");
  if (String(session.student_id) !== String(studentId)) {
    throw httpError(403, "Forbidden: cannot submit to another student's mock interview");
  }
  if (session.status === "COMPLETED" || session.status === "EXPIRED") {
    throw httpError(400, `Cannot submit answer to a ${session.status} session`);
  }

  const q = (session.questions || []).find((item) => item.question_id === questionId);
  if (!q) throw httpError(404, "Question not found in session");
  if (q.answer_text !== null && q.answer_text !== undefined) {
    throw httpError(409, "Answer already submitted for this question (duplicate submission prevented)");
  }

  const cleanAnswer = sanitizeUntrustedStudentMessage(answerText || "");
  if (!cleanAnswer) throw httpError(400, "Answer text cannot be empty");

  const wordCount = cleanAnswer.split(/\s+/).filter(Boolean).length;
  const baseScore = Math.min(92, Math.max(35, 40 + Math.min(50, wordCount * 1.5)));

  const aiRes = await generateCareerAssistantResponse({
    message: `Evaluate this ${session.interview_type} mock interview answer concisely (what went well, what was missing, suggested improvement):\nQuestion: ${q.question_text}\nAnswer: ${cleanAnswer}`,
    contextSummary: { target_role: session.target_role, difficulty: session.difficulty },
    topic: "INTERVIEW_PREP",
  });

  q.answer_text = cleanAnswer;
  q.submitted_at = new Date();
  q.evaluation = {
    score: Math.round(baseScore),
    summary: aiRes.text,
    what_went_well: wordCount >= 15 ? "Provided structured explanation." : "Addressed the core prompt.",
    what_was_missing: wordCount < 20 ? "Add concrete technical details or examples." : "Consider discussing edge cases or trade-offs.",
    suggested_improvement: "Use clear structure (Context -> Approach -> Trade-offs -> Outcome).",
    related_skills: [q.focus_skill],
  };
  q.ai_metadata = {
    provider: aiRes.provider,
    model: aiRes.model,
    fallback_used: aiRes.fallback_used,
  };

  session.current_question_index = Math.min(session.questions.length - 1, session.current_question_index + 1);
  await session.save();

  return {
    session,
    evaluated_question: q,
  };
}

export async function pauseOrResumeMockInterview(sessionId, action, actor) {
  const studentId = assertStudentActor(actor);
  const sId = toObjectId(sessionId, "session_id");
  const session = await tbl_ai_mock_interview_session.findById(sId);
  if (!session) throw httpError(404, "Mock interview session not found");
  if (String(session.student_id) !== String(studentId)) {
    throw httpError(403, "Forbidden: cannot modify another student's mock interview");
  }
  if (session.status === "COMPLETED") throw httpError(400, "Completed session cannot be paused or resumed");

  session.status = action === "PAUSE" ? "PAUSED" : "IN_PROGRESS";
  await session.save();
  return { session };
}

export async function completeMockInterview(sessionId, actor) {
  const studentId = assertStudentActor(actor);
  const sId = toObjectId(sessionId, "session_id");
  const session = await tbl_ai_mock_interview_session.findById(sId);
  if (!session) throw httpError(404, "Mock interview session not found");
  if (String(session.student_id) !== String(studentId)) {
    throw httpError(403, "Forbidden: cannot complete another student's mock interview");
  }

  const answered = (session.questions || []).filter((q) => q.answer_text && q.evaluation);
  const unansweredCount = (session.questions || []).length - answered.length;
  const avgScore =
    answered.length > 0
      ? Math.round(answered.reduce((s, q) => s + Number(q.evaluation.score || 0), 0) / answered.length)
      : null;

  session.status = "COMPLETED";
  session.completed_at = new Date();
  session.final_report = {
    overall_score: avgScore,
    answered_count: answered.length,
    unanswered_count: unansweredCount,
    strengths: answered.filter((q) => Number(q.evaluation?.score || 0) >= 70).map((q) => q.focus_skill),
    weak_areas: answered.filter((q) => Number(q.evaluation?.score || 0) < 70).map((q) => q.focus_skill),
    communication_observations: "Evaluated for clarity and structure on submitted text responses.",
    recommended_topics: session.focus_skills || [],
    note: "AI Mock Interview Practice Report only. Does not modify official S7 recruitment scores or S13-10 employability scores.",
  };

  await session.save();
  return { session, final_report: session.final_report };
}

export async function getTpoMockInterviewAnalytics(actor) {
  if (!actor || !TPO_ROLES.has(actor.role)) {
    throw httpError(403, "Only TPO, Admin, College, or Faculty can view institutional mock interview analytics");
  }
  const filter = actor.instituteId ? { institute_id: toObjectId(actor.instituteId, "institute_id") } : {};
  const sessions = isModelActive(tbl_ai_mock_interview_session, "find")
    ? await resolveQuery(
        tbl_ai_mock_interview_session
          .find(filter)
          .select("student_id interview_type target_role status final_report.overall_score")
          .limit(500)
      )
    : [];

  const uniqueStudents = new Set((sessions || []).map((s) => String(s.student_id)));
  const completed = (sessions || []).filter((s) => s.status === "COMPLETED");

  return {
    privacy_notice: "Aggregated institutional analytics only. Private student interview transcripts are never exposed.",
    overview: {
      total_sessions: (sessions || []).length,
      completed_sessions: completed.length,
      participating_students: uniqueStudents.size,
    },
  };
}
