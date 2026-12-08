import mongoose from "mongoose";
import Notification from "../notifications/notification.model.js";
import { toObjectId } from "../exam/aptitude.service.js";
import {
  CAREER_TOPICS,
  tbl_career_assistant_usage,
  tbl_career_conversation,
  tbl_career_message,
  tbl_career_preference,
  tbl_career_prep_plan,
} from "./careerAssistant.model.js";
import { generateCareerAssistantResponse, sanitizeUntrustedStudentMessage } from "./aiProvider.service.js";
import {
  buildCareerPathSuggestions,
  buildInterviewPrepGuidance,
  buildReadinessExplanation,
  buildResumeProfileGuidance,
  gatherAuthorizedStudentContext,
} from "./careerContext.service.js";

const TPO_ROLES = new Set(["Admin", "TPO", "College", "Faculty"]);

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

function assertStudentActor(actor) {
  if (!actor || !actor.userId) throw httpError(401, "Authentication required");
  if (actor.role !== "Student") throw httpError(403, "Only authenticated students can access personal career conversations");
  return toObjectId(actor.userId, "student_id");
}

function detectTopic(message = "", explicitTopic = "") {
  if (explicitTopic && CAREER_TOPICS.includes(explicitTopic)) return explicitTopic;
  const m = String(message || "").toLowerCase();
  if (/readiness|score|employability|weight|history|coverage/.test(m)) return "READINESS_SCORE";
  if (/skill\s*gap|missing\s*skill|proficiency|weak/.test(m)) return "SKILL_GAP";
  if (/job|role|company|target|eligible|suitab/.test(m)) return "JOB_MATCHING";
  if (/plan|30-day|15-day|7-day|60-day|schedule|roadmap/.test(m)) return "PREPARATION_PLAN";
  if (/interview|hr|mock|technical round/.test(m)) return "INTERVIEW_PREP";
  if (/resume|cv|profile|project|portfolio/.test(m)) return "RESUME_GUIDANCE";
  if (/career|path|option|stream|transition/.test(m)) return "CAREER_GUIDANCE";
  return "GENERAL";
}

function buildCompactContextForAi(context) {
  return {
    student: {
      academic_batch: context.student.academic_batch,
      academic_year: context.student.academic_year,
      current_sem: context.student.current_sem,
      self_declared_skills: context.student.self_declared_skills,
    },
    preferences: context.preferences,
    readiness: context.readiness,
    components: context.components,
    skill_gaps: {
      target_profile_name: context.skill_gaps?.target_profile_name,
      readiness_match_percentage: context.skill_gaps?.readiness_match_percentage,
      missing_skills: (context.skill_gaps?.missing_skills || []).slice(0, 6),
      improvement_needed: (context.skill_gaps?.improvement_needed || []).slice(0, 6),
    },
    recommendations: (context.recommendations || []).slice(0, 5),
    job_matches: (context.job_matches || []).slice(0, 4),
    interview: context.components?.interview,
    resume_profile: context.resume_profile,
    missing_evidence: context.missing_evidence,
  };
}

export async function createConversation(actor, payload = {}) {
  const studentId = assertStudentActor(actor);
  const title = String(payload.title || "Career Guidance Session").trim().slice(0, 160) || "Career Guidance Session";
  const topic = CAREER_TOPICS.includes(payload.topic) ? payload.topic : "GENERAL";

  const conv = await tbl_career_conversation.create({
    student_id: studentId,
    institute_id: actor.instituteId ? toObjectId(actor.instituteId, "institute_id") : null,
    title,
    topic,
  });
  return conv;
}

export async function listConversations(actor, { limit = 25 } = {}) {
  const studentId = assertStudentActor(actor);
  const rows = await resolveQuery(
    tbl_career_conversation
      .find({ student_id: studentId, is_deleted: { $ne: true } })
      .sort({ last_message_at: -1, createdAt: -1 })
      .limit(Math.min(50, Math.max(1, Number(limit || 25))))
  );
  return { conversations: rows || [] };
}

export async function getConversationDetail(conversationId, actor) {
  const studentId = assertStudentActor(actor);
  const convId = toObjectId(conversationId, "conversation_id");
  const conv = await resolveQuery(tbl_career_conversation.findById(convId));
  if (!conv || conv.is_deleted) throw httpError(404, "Conversation not found");
  if (String(conv.student_id) !== String(studentId)) {
    throw httpError(403, "Forbidden: cannot access another student's career conversation");
  }

  const messages = await resolveQuery(
    tbl_career_message
      .find({ conversation_id: convId, student_id: studentId, is_deleted: { $ne: true } })
      .sort({ createdAt: 1 })
      .limit(100)
  );
  return { conversation: conv, messages: messages || [] };
}

export async function deleteConversation(conversationId, actor) {
  const studentId = assertStudentActor(actor);
  const convId = toObjectId(conversationId, "conversation_id");
  const conv = await resolveQuery(tbl_career_conversation.findById(convId));
  if (!conv || conv.is_deleted) throw httpError(404, "Conversation not found");
  if (String(conv.student_id) !== String(studentId)) {
    throw httpError(403, "Forbidden: cannot delete another student's conversation");
  }

  await tbl_career_conversation.updateOne({ _id: convId, student_id: studentId }, { $set: { is_deleted: true, status: "ARCHIVED" } });
  await tbl_career_message.updateMany({ conversation_id: convId, student_id: studentId }, { $set: { is_deleted: true } });
  return { deleted: true, conversation_id: String(convId) };
}

export async function sendCareerAssistantMessage(actor, payload = {}) {
  const studentId = assertStudentActor(actor);
  const rawMessage = String(payload.message || "").trim();
  if (!rawMessage) throw httpError(400, "Message is required");
  if (rawMessage.length > 2000) throw httpError(400, "Message exceeds maximum length of 2000 characters");

  const cleanMessage = sanitizeUntrustedStudentMessage(rawMessage);
  const topic = detectTopic(cleanMessage, payload.topic);

  let conv = null;
  if (payload.conversation_id) {
    const convId = toObjectId(payload.conversation_id, "conversation_id");
    conv = await resolveQuery(tbl_career_conversation.findById(convId));
    if (!conv || conv.is_deleted) throw httpError(404, "Conversation not found");
    if (String(conv.student_id) !== String(studentId)) {
      throw httpError(403, "Forbidden: cannot post to another student's conversation");
    }
  } else {
    conv = await createConversation(actor, {
      title: cleanMessage.slice(0, 80),
      topic,
    });
  }

  const historyDocs = isModelActive(tbl_career_message, "find")
    ? await resolveQuery(
        tbl_career_message
          .find({ conversation_id: conv._id, student_id: studentId, is_deleted: { $ne: true } })
          .sort({ createdAt: -1 })
          .limit(10)
      )
    : [];
  const history = [...(historyDocs || [])].reverse();

  const context = await gatherAuthorizedStudentContext(studentId, actor, {
    targetProfileCode: payload.target_profile_code || "",
  });

  const compactContext = buildCompactContextForAi(context);
  const aiRes = await generateCareerAssistantResponse({
    message: cleanMessage,
    history,
    contextSummary: compactContext,
    topic,
  });

  const evidenceSources = ["S13-10_READINESS", "S13-08_SKILL_GAP", "S13-09_RECOMMENDATIONS"];
  if (context.readiness?.history_count > 0) evidenceSources.push("S13-11_HISTORY");

  let structuredPayload = null;
  if (topic === "READINESS_SCORE") structuredPayload = buildReadinessExplanation(context);
  else if (topic === "JOB_MATCHING") structuredPayload = { matches: context.job_matches };
  else if (topic === "INTERVIEW_PREP") structuredPayload = buildInterviewPrepGuidance(context);
  else if (topic === "RESUME_GUIDANCE") structuredPayload = buildResumeProfileGuidance(context);
  else if (topic === "CAREER_GUIDANCE") structuredPayload = { career_paths: context.career_paths };

  const userMsg = await tbl_career_message.create({
    conversation_id: conv._id,
    student_id: studentId,
    role: "user",
    content: cleanMessage,
    topic,
  });

  const assistantMsg = await tbl_career_message.create({
    conversation_id: conv._id,
    student_id: studentId,
    role: "assistant",
    content: aiRes.text,
    topic,
    evidence_sources: evidenceSources,
    structured_payload: structuredPayload,
    ai_metadata: {
      provider: aiRes.provider,
      model: aiRes.model,
      fallback_used: aiRes.fallback_used,
      latency_ms: aiRes.latency_ms,
      tokens_used: aiRes.tokens_used,
    },
  });

  if (isModelActive(tbl_career_conversation, "updateOne")) {
    await tbl_career_conversation.updateOne(
      { _id: conv._id },
      { $set: { last_message_at: new Date(), topic }, $inc: { message_count: 2 } }
    );
  }

  if (isModelActive(tbl_career_assistant_usage, "create")) {
    try {
      await tbl_career_assistant_usage.create({
        institute_id: context.student.institute_id ? toObjectId(context.student.institute_id, "institute_id") : null,
        student_id: studentId,
        topic,
        provider: aiRes.provider,
        fallback_used: aiRes.fallback_used,
        action_type: "CHAT",
      });
    } catch {
      // Non-blocking usage telemetry
    }
  }

  return {
    conversation: conv,
    user_message: userMsg,
    assistant_message: assistantMsg,
    evidence_sources: evidenceSources,
  };
}

export async function getStudentCareerOverview(actor, query = {}) {
  const studentId = assertStudentActor(actor);
  const context = await gatherAuthorizedStudentContext(studentId, actor, {
    targetProfileCode: query.target_profile_code || "",
  });

  return {
    profile: {
      student_name: context.student.student_name,
      academic_batch: context.student.academic_batch,
      academic_year: context.student.academic_year,
      current_sem: context.student.current_sem,
      verified_skills: context.verified_skills_set,
      self_declared_skills: context.student.self_declared_skills,
      preferences: context.preferences,
      missing_evidence: context.missing_evidence,
    },
    readiness_explanation: buildReadinessExplanation(context),
    career_paths: buildCareerPathSuggestions(context),
    job_matches: context.job_matches,
    skill_gaps: context.skill_gaps,
    recommendations: context.recommendations,
    interview_prep: buildInterviewPrepGuidance(context),
    resume_guidance: buildResumeProfileGuidance(context),
  };
}

export async function upsertCareerPreferences(actor, payload = {}) {
  const studentId = assertStudentActor(actor);
  const cleanArr = (arr) =>
    Array.isArray(arr) ? [...new Set(arr.map((v) => String(v).trim()).filter(Boolean))].slice(0, 15) : [];

  const update = {
    preferred_roles: cleanArr(payload.preferred_roles),
    preferred_technologies: cleanArr(payload.preferred_technologies),
    career_interests: cleanArr(payload.career_interests),
    preferred_industries: cleanArr(payload.preferred_industries),
    preferred_locations: cleanArr(payload.preferred_locations),
    internship_interest: payload.internship_interest !== undefined ? Boolean(payload.internship_interest) : true,
    placement_interest: payload.placement_interest !== undefined ? Boolean(payload.placement_interest) : true,
  };

  const doc = await resolveQuery(
    tbl_career_preference.findOneAndUpdate(
      { student_id: studentId },
      { $set: update, $setOnInsert: { student_id: studentId } },
      { new: true, upsert: true }
    )
  );
  return { preferences: doc };
}

export async function generatePreparationPlan(actor, payload = {}) {
  const studentId = assertStudentActor(actor);
  const durationDays = Math.min(180, Math.max(1, Number(payload.duration_days || 30)));
  const targetRole = String(payload.target_role || "Software Developer").trim().slice(0, 120);

  const context = await gatherAuthorizedStudentContext(studentId, actor, {
    targetProfileCode: payload.target_profile_code || "",
  });

  const activities = [];
  let day = 1;
  const stepDay = Math.max(1, Math.floor(durationDays / 6));

  for (const cp of (context.coding_resources || []).slice(0, 2)) {
    activities.push({
      activity_id: `coding_${cp.id}`,
      title: `Solve Coding Problem: ${cp.title}`,
      target_skill: "Problem Solving & Coding",
      category: "CODING",
      reason: "Improve verified Step 11 coding performance.",
      priority: "HIGH",
      suggested_duration_minutes: 60,
      day_number: Math.min(durationDays, day),
      linked_resource_type: "STEP11_CODING",
      linked_resource_id: cp.id,
      linked_resource_url: `/student/preparation/coding/${cp.id}`,
      status: "PENDING",
      verification_requirement: "Submit accepted solution in Step 11 Coding Lab",
    });
    day += stepDay;
  }

  for (const tp of (context.training?.available_programs || []).slice(0, 2)) {
    activities.push({
      activity_id: `training_${tp.id}`,
      title: `Complete Training Module: ${tp.title}`,
      target_skill: tp.category || "Technical Skills",
      category: "TRAINING",
      reason: "Address identified skill gaps via Step 12 training.",
      priority: "HIGH",
      suggested_duration_minutes: 90,
      day_number: Math.min(durationDays, day),
      linked_resource_type: "STEP12_TRAINING",
      linked_resource_id: tp.id,
      linked_resource_url: `/student/preparation/training`,
      status: "PENDING",
      verification_requirement: "Complete Step 12 attendance & assessment",
    });
    day += stepDay;
  }

  for (const rec of (context.recommendations || []).slice(0, 2)) {
    activities.push({
      activity_id: `rec_${rec.id || activities.length + 1}`,
      title: rec.title,
      target_skill: rec.category || "Readiness",
      category: rec.category || "READINESS",
      reason: "Generated from Step 13 (S13-09) improvement recommendations.",
      priority: ["CRITICAL", "HIGH", "MEDIUM", "LOW"].includes(rec.priority) ? rec.priority : "MEDIUM",
      suggested_duration_minutes: 45,
      day_number: Math.min(durationDays, day),
      linked_resource_type: "S13_RECOMMENDATION",
      linked_resource_id: rec.id,
      linked_resource_url: rec.action_url || "/student/readiness",
      status: "PENDING",
      verification_requirement: "Verify via Step 13 readiness recalculation after assessment",
    });
    day += stepDay;
  }

  if (activities.length === 0) {
    activities.push({
      activity_id: "baseline_aptitude_coding",
      title: "Complete Baseline Aptitude & Coding Mock Assessment",
      target_skill: "Core Employability",
      category: "ASSESSMENT",
      reason: "Collect verified evidence across Step 11 & Exam Engine.",
      priority: "HIGH",
      suggested_duration_minutes: 60,
      day_number: 1,
      linked_resource_type: "STEP13_READINESS",
      linked_resource_id: null,
      linked_resource_url: "/student/readiness",
      status: "PENDING",
      verification_requirement: "Complete verified mock assessment",
    });
  }

  const plan = await tbl_career_prep_plan.create({
    student_id: studentId,
    institute_id: context.student.institute_id ? toObjectId(context.student.institute_id, "institute_id") : null,
    title: `${durationDays}-Day Career Preparation Plan — ${targetRole}`,
    target_role: targetRole,
    duration_days: durationDays,
    status: "DRAFT",
    student_approved: false,
    activities,
  });

  return {
    plan,
    confirmation_required: true,
    message: "Draft plan created. Review and click Approve Plan to activate it and schedule reminders.",
  };
}

export async function listPreparationPlans(actor) {
  const studentId = assertStudentActor(actor);
  const plans = await resolveQuery(
    tbl_career_prep_plan
      .find({ student_id: studentId, is_deleted: { $ne: true } })
      .sort({ createdAt: -1 })
      .limit(15)
  );
  return { plans: plans || [] };
}

export async function approvePreparationPlan(planId, actor) {
  const studentId = assertStudentActor(actor);
  const pId = toObjectId(planId, "plan_id");
  const plan = await resolveQuery(tbl_career_prep_plan.findById(pId));
  if (!plan || plan.is_deleted) throw httpError(404, "Preparation plan not found");
  if (String(plan.student_id) !== String(studentId)) {
    throw httpError(403, "Forbidden: cannot approve another student's preparation plan");
  }

  const updated = await resolveQuery(
    tbl_career_prep_plan.findOneAndUpdate(
      { _id: pId, student_id: studentId },
      { $set: { student_approved: true, approved_at: new Date(), status: "ACTIVE" } },
      { new: true }
    )
  );

  // Deduplicated non-spam notification reminder via existing Notification model
  if (plan.institute_id && isModelActive(Notification, "findOneAndUpdate")) {
    try {
      const idempKey = `career_plan_approved:${String(studentId)}:${String(pId)}`;
      await Notification.findOneAndUpdate(
        { idempotency_key: idempKey },
        {
          $setOnInsert: {
            institute_id: plan.institute_id,
            recipient_id: studentId,
            recipient_role: "Student",
            event_type: "TRAINING_ASSIGNMENT_PUBLISHED",
            title: "Career Preparation Plan Activated",
            message: `Your ${plan.duration_days}-day preparation plan (${plan.target_role}) is now active.`,
            action_url: "/student/career-assistant",
            idempotency_key: idempKey,
          },
        },
        { upsert: true, new: true }
      );
    } catch {
      // Non-blocking notification
    }
  }

  return { plan: updated };
}

export async function updatePlanActivityStatus(planId, activityId, status, actor) {
  const studentId = assertStudentActor(actor);
  if (!["PENDING", "IN_PROGRESS", "COMPLETED"].includes(status)) {
    throw httpError(400, "Invalid activity status");
  }
  const pId = toObjectId(planId, "plan_id");
  const plan = await tbl_career_prep_plan.findById(pId);
  if (!plan || plan.is_deleted) throw httpError(404, "Preparation plan not found");
  if (String(plan.student_id) !== String(studentId)) {
    throw httpError(403, "Forbidden: cannot update another student's preparation plan");
  }

  const act = (plan.activities || []).find((a) => a.activity_id === activityId);
  if (!act) throw httpError(404, "Plan activity not found");

  act.status = status;
  act.completed_at = status === "COMPLETED" ? new Date() : null;
  await plan.save();

  return {
    plan,
    official_score_unchanged: true,
    note: "Activity progress saved. Official Step 13 readiness score updates only when verified assessment evidence is recorded.",
  };
}

export async function getTpoCareerAssistantAnalytics(actor, query = {}) {
  if (!actor || !TPO_ROLES.has(actor.role)) {
    throw httpError(403, "Only TPO, Admin, College, or Faculty can view institutional AI Career Assistant analytics");
  }
  const instId = actor.role === "Admin" && query.institute_id ? toObjectId(query.institute_id, "institute_id") : actor.instituteId ? toObjectId(actor.instituteId, "institute_id") : null;
  const filter = instId ? { institute_id: instId } : {};

  const usageDocs = isModelActive(tbl_career_assistant_usage, "find")
    ? await resolveQuery(tbl_career_assistant_usage.find(filter).sort({ createdAt: -1 }).limit(1000))
    : [];

  const uniqueStudents = new Set();
  const topicCounts = new Map();
  let fallbackCount = 0;

  for (const u of usageDocs || []) {
    if (u.student_id) uniqueStudents.add(String(u.student_id));
    const t = u.topic || "GENERAL";
    topicCounts.set(t, (topicCounts.get(t) || 0) + 1);
    if (u.fallback_used) fallbackCount += 1;
  }

  const plans = isModelActive(tbl_career_prep_plan, "find")
    ? await resolveQuery(tbl_career_prep_plan.find({ ...filter, is_deleted: { $ne: true } }).select("status student_approved").limit(500))
    : [];

  return {
    privacy_notice: "Aggregated institutional analytics only. Private student conversations are never exposed.",
    overview: {
      active_students_count: uniqueStudents.size,
      total_interactions: (usageDocs || []).length,
      fallback_responses: fallbackCount,
      total_prep_plans: (plans || []).length,
      approved_prep_plans: (plans || []).filter((p) => p.student_approved).length,
    },
    top_topics: [...topicCounts.entries()]
      .map(([topic, count]) => ({ topic, count }))
      .sort((a, b) => b.count - a.count),
  };
}
