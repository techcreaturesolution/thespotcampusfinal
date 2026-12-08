import mongoose from "mongoose";
import tbl_improvement_recommendation, {
  RECOMMENDATION_STATUSES,
} from "./recommendation.model.js";
import tbl_coding_problem from "../codingProblem/codingProblem.model.js";
import { tbl_training_program } from "../training/training.model.js";
import tbl_notification from "../notifications/notification.model.js";
import tbl_audit_log from "../audit/auditLog.model.js";
import { evaluateAcademicPerformance } from "./academicPerformance.service.js";
import { evaluateTechnicalSkills } from "./technicalSkill.service.js";
import { evaluateAptitudePerformance } from "./aptitudePerformance.service.js";
import { evaluateCodingPerformance } from "./codingPerformance.service.js";
import { evaluateInterviewReadiness } from "./interviewReadiness.service.js";
import { analyzeStudentSkillGaps } from "./skillGap.service.js";
import { toObjectId } from "../exam/aptitude.service.js";

const VIEWER_ROLES = new Set(["Admin", "TPO", "College", "Faculty"]);
const COORDINATOR_ROLES = new Set(["Admin", "TPO", "College"]);
const ACTIVE_REC_STATUSES = ["GENERATED", "PENDING", "ACCEPTED", "ASSIGNED", "IN_PROGRESS"];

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
  return inst ? toObjectId(inst, "institute_id") : null;
}

async function sendNotificationSafe({ userId, title, message, meta = {} }) {
  if (!isModelActive(tbl_notification, "create")) return;
  try {
    await tbl_notification.create({
      user_id: userId,
      title,
      message,
      type: "IMPROVEMENT_RECOMMENDATION",
      metadata: meta,
    });
  } catch {
    // Non-blocking
  }
}

async function writeAuditSafe({ actor, action, targetId, details = {} }) {
  if (!isModelActive(tbl_audit_log, "create")) return;
  try {
    await tbl_audit_log.create({
      actor_id: actor?.userId || null,
      actor_role: actor?.role || "SYSTEM",
      action,
      entity_type: "IMPROVEMENT_RECOMMENDATION",
      entity_id: targetId ? String(targetId) : null,
      details,
    });
  } catch {
    // Non-blocking
  }
}

export function calculateRecommendationPriority({ score = null, isMandatory = false, gapClassification = null } = {}) {
  if (gapClassification === "INSUFFICIENT_EVIDENCE" || score === null || score === undefined) {
    return "MEDIUM";
  }
  const s = Number(score);
  if (gapClassification === "CRITICAL_GAP" || (s < 40 && isMandatory) || s < 35) return "CRITICAL";
  if (gapClassification === "HIGH_GAP" || s < 55) return "HIGH";
  if (gapClassification === "MEDIUM_GAP" || gapClassification === "LOW_GAP" || s < 70) return "MEDIUM";
  return "LOW";
}

async function findMatchingResources(instituteId = null) {
  const [programs, codingProblems] = await Promise.all([
    isModelActive(tbl_training_program, "find")
      ? resolveQuery(
          tbl_training_program
            .find({ is_deleted: false, status: { $in: ["ACTIVE", "PUBLISHED", "UPCOMING", "ONGOING"] }, ...(instituteId ? { $or: [{ institute_id: instituteId }, { institute_id: null }] } : {}) })
            .select("title category")
            .limit(30),
        )
      : [],
    isModelActive(tbl_coding_problem, "find")
      ? resolveQuery(tbl_coding_problem.find({ is_deleted: false, status: "PUBLISHED" }).select("title difficulty tags").limit(30))
      : [],
  ]);
  return { programs: programs || [], codingProblems: codingProblems || [] };
}

export async function generateStudentRecommendations(studentId, options = {}) {
  const sId = toObjectId(studentId, "student_id");
  const instituteId = options.instituteId || null;

  const [acad, tech, apt, coding, interview, skillGapRes, resources] = await Promise.all([
    options.acad ?? evaluateAcademicPerformance(sId, { instituteId }).catch(() => null),
    options.tech ?? evaluateTechnicalSkills(sId, { instituteId }).catch(() => null),
    options.apt ?? evaluateAptitudePerformance(sId, { instituteId }).catch(() => null),
    options.coding ?? evaluateCodingPerformance(sId, { instituteId }).catch(() => null),
    options.interview ?? evaluateInterviewReadiness(sId, { instituteId }).catch(() => null),
    options.skillGapRes ?? analyzeStudentSkillGaps(sId, { targetProfileCode: options.targetProfileCode, instituteId }).catch(() => null),
    findMatchingResources(instituteId),
  ]);

  const candidates = [];
  const matchProgram = (kw) =>
    resources.programs.find((p) => `${p.title || ""} ${p.category || ""}`.toLowerCase().includes(kw.toLowerCase()));
  const matchCoding = (diff = null) =>
    resources.codingProblems.find((cp) => !diff || String(cp.difficulty || "").toUpperCase() === diff);

  if (apt && (apt.overall_aptitude_score === null || apt.overall_aptitude_score < 70)) {
    const prog = matchProgram("aptitude");
    candidates.push({
      dedup_key: "APTITUDE:OVERALL",
      title: "Strengthen Quantitative & Logical Aptitude",
      description: "Practice weak aptitude topics and complete timed mock assessments.",
      category: "APTITUDE",
      related_component: "APTITUDE",
      related_skill: "Aptitude",
      reason: apt.overall_aptitude_score === null ? "Insufficient verified aptitude evidence" : `Aptitude score (${apt.overall_aptitude_score}%) is below target (70%)`,
      source_evidence_ref: `S13-05:${apt.attempt_count || 0}_attempts`,
      priority: calculateRecommendationPriority({ score: apt.overall_aptitude_score, isMandatory: true }),
      recommended_action: prog ? `Enroll in ${prog.title}` : "Attempt topic-wise aptitude practice tests",
      resource_type: prog ? "TRAINING_PROGRAM" : "APTITUDE_PRACTICE",
      resource_id: prog ? String(prog._id) : null,
      resource_title: prog?.title || "Aptitude Practice Set",
      initial_score: apt.overall_aptitude_score,
      target_score: 75,
    });
  }

  if (coding && (coding.overall_coding_score === null || coding.overall_coding_score < 70)) {
    const prob = matchCoding(coding.overall_coding_score !== null && coding.overall_coding_score < 50 ? "EASY" : "MEDIUM");
    candidates.push({
      dedup_key: "CODING:PROBLEM_SOLVING",
      title: "Improve Coding Accuracy & Problem Solving",
      description: "Solve curated coding problems focusing on edge cases and test-case accuracy.",
      category: "CODING",
      related_component: "CODING",
      related_skill: "DSA & Coding",
      reason: coding.overall_coding_score === null ? "No evaluated coding submissions yet" : `Coding score (${coding.overall_coding_score}%) is below target (70%)`,
      source_evidence_ref: `S13-06:${coding.problem_solving?.unique_problems_evaluated || 0}_problems`,
      priority: calculateRecommendationPriority({ score: coding.overall_coding_score, isMandatory: true }),
      recommended_action: prob ? `Solve coding problem: ${prob.title}` : "Practice Easy/Medium coding problems",
      resource_type: "CODING_PROBLEM",
      resource_id: prob ? String(prob._id) : null,
      resource_title: prob?.title || "Coding Practice Problems",
      initial_score: coding.overall_coding_score,
      target_score: 75,
    });
  }

  if (tech && (tech.overall_technical_score === null || tech.overall_technical_score < 70)) {
    const prog = matchProgram("technical") || matchProgram("dsa") || resources.programs[0];
    candidates.push({
      dedup_key: "TECHNICAL:CORE",
      title: "Strengthen Core Technical & CS Concepts",
      description: "Complete technical assessments and practical assignments to build verified proficiency.",
      category: "TECHNICAL",
      related_component: "TECHNICAL",
      related_skill: "Core CS & Technical",
      reason: tech.overall_technical_score === null ? "Insufficient verified technical assessment evidence" : `Technical score (${tech.overall_technical_score}%) is below target (70%)`,
      source_evidence_ref: `S13-04:${tech.evidence_coverage_percentage || 0}%_coverage`,
      priority: calculateRecommendationPriority({ score: tech.overall_technical_score, isMandatory: true }),
      recommended_action: prog ? `Complete training: ${prog.title}` : "Complete technical module assessments",
      resource_type: "TRAINING_PROGRAM",
      resource_id: prog ? String(prog._id) : null,
      resource_title: prog?.title || "Technical Skill Training",
      initial_score: tech.overall_technical_score,
      target_score: 75,
    });
  }

  if (interview && (interview.overall_interview_score === null || interview.overall_interview_score < 70)) {
    candidates.push({
      dedup_key: "INTERVIEW:PREPARATION",
      title: "Improve Technical & HR Interview Readiness",
      description: "Schedule mock interviews and focus on structured technical explanations and communication.",
      category: "INTERVIEW",
      related_component: "INTERVIEW",
      related_skill: "Interview & Communication",
      reason: interview.overall_interview_score === null ? `Interview status: ${interview.readiness_status}` : `Interview score (${interview.overall_interview_score}%) is below target (70%)`,
      source_evidence_ref: `S13-07:${interview.evaluated_sessions_count || 0}_sessions`,
      priority: calculateRecommendationPriority({ score: interview.overall_interview_score }),
      recommended_action: "Schedule a mock technical & HR interview session",
      resource_type: "MOCK_INTERVIEW",
      resource_id: null,
      resource_title: "Mock Interview Preparation",
      initial_score: interview.overall_interview_score,
      target_score: 75,
    });
  }

  if (acad && acad.overall_academic_score !== null && acad.overall_academic_score < 65) {
    candidates.push({
      dedup_key: "ACADEMIC:PERFORMANCE",
      title: "Improve Academic & Backlog Standing",
      description: "Focus on core semester subjects and clearing any active backlogs.",
      category: "ACADEMIC",
      related_component: "ACADEMIC",
      related_skill: "Academic Performance",
      reason: `Academic score (${acad.overall_academic_score}%) is below 65%`,
      source_evidence_ref: `S13-03:${acad.completion?.completed_semesters || 0}_semesters`,
      priority: calculateRecommendationPriority({ score: acad.overall_academic_score }),
      recommended_action: "Review weak subjects and clear pending backlogs",
      resource_type: "ACADEMIC_ACTION",
      resource_id: null,
      resource_title: "Academic Improvement Plan",
      initial_score: acad.overall_academic_score,
      target_score: 70,
    });
  }

  // Also generate from S13-08 CRITICAL/HIGH skill gaps
  for (const gap of skillGapRes?.snapshot?.skill_gaps || []) {
    if (!["CRITICAL_GAP", "HIGH_GAP"].includes(gap.classification)) continue;
    const dedup = `SKILL_GAP:${gap.skill_code}`;
    if (candidates.some((c) => c.dedup_key === dedup)) continue;
    const prog = matchProgram(gap.skill_name) || matchProgram(gap.category);
    candidates.push({
      dedup_key: dedup,
      title: `Close ${gap.skill_name} Skill Gap`,
      description: gap.reason,
      category: "TRAINING",
      related_component: gap.category,
      related_skill: gap.skill_name,
      reason: `Target requires L${gap.required_level}, current verified is L${gap.current_level} (${gap.classification})`,
      source_evidence_ref: `S13-08:${skillGapRes.snapshot.target_profile_code}`,
      priority: calculateRecommendationPriority({ score: gap.current_score, isMandatory: gap.is_mandatory, gapClassification: gap.classification }),
      recommended_action: prog ? `Complete ${prog.title}` : `Practice ${gap.skill_name} exercises`,
      resource_type: prog ? "TRAINING_PROGRAM" : "CODING_PROBLEM",
      resource_id: prog ? String(prog._id) : null,
      resource_title: prog?.title || `${gap.skill_name} Practice`,
      initial_score: gap.current_score,
      target_score: 75,
    });
  }

  const persisted = [];
  for (const item of candidates) {
    if (!isModelActive(tbl_improvement_recommendation, "findOne")) {
      persisted.push({ ...item, student_id: sId, status: "GENERATED", verification_status: "UNVERIFIED" });
      continue;
    }

    const existing = await tbl_improvement_recommendation.findOne({
      student_id: sId,
      dedup_key: item.dedup_key,
      is_deleted: false,
      status: { $in: ACTIVE_REC_STATUSES },
    });

    if (existing) {
      existing.priority = item.priority;
      existing.reason = item.reason;
      existing.latest_score = item.initial_score;
      if (typeof existing.save === "function") await existing.save();
      persisted.push(existing);
    } else {
      const created = await tbl_improvement_recommendation.create({
        ...item,
        student_id: sId,
        institute_id: instituteId,
        latest_score: item.initial_score,
        status: "GENERATED",
        verification_status: "UNVERIFIED",
      });
      persisted.push(created);

      if (["CRITICAL", "HIGH"].includes(item.priority)) {
        await sendNotificationSafe({
          userId: sId,
          title: `Action Recommended: ${item.title}`,
          message: `${item.reason}. ${item.recommended_action}.`,
          meta: { recommendation_id: String(created._id), priority: item.priority, category: item.category },
        });
      }
    }
  }

  return persisted;
}

export async function listStudentRecommendations(studentId, query = {}, actor = {}) {
  if (!actor || !actor.role) throw httpError(401, "Authentication required");
  const targetId = actor.role === "Student" ? actor.userId : studentId;
  if (actor.role === "Student" && studentId && String(studentId) !== String(actor.userId)) {
    throw httpError(403, "Students can only view their own recommendations");
  }
  if (actor.role !== "Student" && !VIEWER_ROLES.has(actor.role)) {
    throw httpError(403, "Unauthorized recommendation access");
  }
  const sId = toObjectId(targetId, "student_id");
  const filter = { student_id: sId, is_deleted: false };
  if (query.category) filter.category = query.category;
  if (query.priority) filter.priority = query.priority;
  if (query.status) filter.status = query.status;

  let items = isModelActive(tbl_improvement_recommendation, "find")
    ? await resolveQuery(tbl_improvement_recommendation.find(filter).sort({ createdAt: -1 }))
    : [];

  if ((!items || items.length === 0) && !query.category && !query.priority && !query.status) {
    items = await generateStudentRecommendations(sId, { instituteId: actor.instituteId || actor.collegeId || null });
  }
  return items;
}

export async function updateRecommendationStatus(recId, status, actor = {}) {
  if (!actor || !actor.role) throw httpError(401, "Authentication required");
  if (!RECOMMENDATION_STATUSES.includes(status)) {
    throw httpError(400, `Invalid recommendation status: ${status}`);
  }
  const rec = isModelActive(tbl_improvement_recommendation, "findById")
    ? await tbl_improvement_recommendation.findById(toObjectId(recId, "recId"))
    : null;
  if (!rec || rec.is_deleted) throw httpError(404, "Recommendation not found");

  if (actor.role === "Student" && String(rec.student_id) !== String(actor.userId)) {
    throw httpError(403, "Students can only update their own recommendations");
  }
  if (actor.role === "Student" && !["ACCEPTED", "REJECTED", "IN_PROGRESS", "COMPLETED"].includes(status)) {
    throw httpError(403, `Students cannot set recommendation status to ${status}`);
  }

  rec.status = status;
  if (status === "COMPLETED") rec.completed_at = new Date();
  if (typeof rec.save === "function") await rec.save();
  return rec;
}

export async function assignRecommendationActivity(recId, payload = {}, actor = {}) {
  if (!COORDINATOR_ROLES.has(actor?.role)) {
    throw httpError(403, "Only Administrator, Coordinator, or TPO can assign recommendation activities");
  }
  const rec = isModelActive(tbl_improvement_recommendation, "findById")
    ? await tbl_improvement_recommendation.findById(toObjectId(recId, "recId"))
    : null;
  if (!rec || rec.is_deleted) throw httpError(404, "Recommendation not found");

  if (payload.resource_type) rec.resource_type = payload.resource_type;
  if (payload.resource_id !== undefined) rec.resource_id = payload.resource_id;
  if (payload.resource_title) rec.resource_title = payload.resource_title;
  if (payload.recommended_action) rec.recommended_action = payload.recommended_action;
  if (payload.coordinator_notes !== undefined) rec.coordinator_notes = String(payload.coordinator_notes);
  if (payload.due_date) rec.due_date = new Date(payload.due_date);
  rec.assigned_by = actor.userId ? toObjectId(actor.userId, "userId") : null;
  rec.status = "ASSIGNED";
  if (typeof rec.save === "function") await rec.save();

  await writeAuditSafe({
    actor,
    action: "RECOMMENDATION_ASSIGNED",
    targetId: rec._id,
    details: { student_id: String(rec.student_id), resource_title: rec.resource_title },
  });

  await sendNotificationSafe({
    userId: rec.student_id,
    title: `Activity Assigned: ${rec.title}`,
    message: `Your coordinator assigned "${rec.resource_title || rec.recommended_action}".`,
    meta: { recommendation_id: String(rec._id) },
  });

  return rec;
}

export async function verifyRecommendationImprovement(recId, actor = {}, options = {}) {
  if (!actor || !actor.role) throw httpError(401, "Authentication required");
  const rec = isModelActive(tbl_improvement_recommendation, "findById")
    ? await tbl_improvement_recommendation.findById(toObjectId(recId, "recId"))
    : null;
  if (!rec || rec.is_deleted) throw httpError(404, "Recommendation not found");
  if (actor.role === "Student" && String(rec.student_id) !== String(actor.userId)) {
    throw httpError(403, "Students can only verify their own recommendations");
  }

  let latestScore = options.latestScore ?? null;
  if (latestScore === null) {
    if (rec.category === "APTITUDE") {
      latestScore = (await evaluateAptitudePerformance(rec.student_id).catch(() => null))?.overall_aptitude_score ?? null;
    } else if (rec.category === "CODING") {
      latestScore = (await evaluateCodingPerformance(rec.student_id).catch(() => null))?.overall_coding_score ?? null;
    } else if (rec.category === "TECHNICAL") {
      latestScore = (await evaluateTechnicalSkills(rec.student_id).catch(() => null))?.overall_technical_score ?? null;
    } else if (rec.category === "INTERVIEW") {
      latestScore = (await evaluateInterviewReadiness(rec.student_id).catch(() => null))?.overall_interview_score ?? null;
    } else if (rec.category === "ACADEMIC") {
      latestScore = (await evaluateAcademicPerformance(rec.student_id).catch(() => null))?.overall_academic_score ?? null;
    }
  }

  if (latestScore === null || latestScore === undefined) {
    rec.verification_status = "UNVERIFIED";
    if (typeof rec.save === "function") await rec.save();
    return rec;
  }

  const init = rec.initial_score ?? 0;
  const delta = Number((Number(latestScore) - Number(init)).toFixed(2));
  rec.latest_score = Number(latestScore);
  rec.improvement_amount = delta;
  rec.verified_at = new Date();
  if (delta > 0) {
    rec.verification_status = "IMPROVED";
    rec.status = "VERIFIED";
  } else if (delta < 0) {
    rec.verification_status = "DECLINED";
  } else {
    rec.verification_status = "NO_CHANGE";
  }
  if (typeof rec.save === "function") await rec.save();
  return rec;
}

export async function getCoordinatorRecommendationAnalytics(query = {}, actor = {}) {
  if (!VIEWER_ROLES.has(actor?.role)) {
    throw httpError(403, "Unauthorized recommendation analytics access");
  }
  const instituteId = resolveInstituteId(actor, query);
  const recs = isModelActive(tbl_improvement_recommendation, "find")
    ? await resolveQuery(
        tbl_improvement_recommendation.find({ is_deleted: false, ...(instituteId ? { institute_id: instituteId } : {}) }),
      )
    : [];

  const total = (recs || []).length;
  const criticalCount = (recs || []).filter((r) => r.priority === "CRITICAL").length;
  const completedOrVerified = (recs || []).filter((r) => ["COMPLETED", "VERIFIED"].includes(r.status)).length;
  const verifiedImproved = (recs || []).filter((r) => r.verification_status === "IMPROVED").length;

  return {
    total_recommendations: total,
    critical_recommendations: criticalCount,
    completed_or_verified: completedOrVerified,
    verified_improved: verifiedImproved,
    effectiveness_rate: completedOrVerified > 0 ? Number(((verifiedImproved / completedOrVerified) * 100).toFixed(2)) : 0,
  };
}
