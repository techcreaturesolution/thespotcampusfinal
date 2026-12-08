import mongoose from "mongoose";
import tbl_skill_gap_snapshot, {
  DEFAULT_TARGET_PROFILES,
  SKILL_PROFICIENCY_LEVELS,
  TARGET_PROFILE_TYPES,
  tbl_skill_target_profile,
} from "./skillGap.model.js";
import tbl_skill from "../skills/skill.model.js";
import tbl_student_skill from "../skills/studentSkill.model.js";
import tbl_coding_problem from "../codingProblem/codingProblem.model.js";
import { tbl_training_program } from "../training/training.model.js";
import tbl_jobpost from "../job/job.model.js";
import tbl_audit_log from "../audit/auditLog.model.js";
import { evaluateTechnicalSkills } from "./technicalSkill.service.js";
import { evaluateAptitudePerformance } from "./aptitudePerformance.service.js";
import { evaluateCodingPerformance } from "./codingPerformance.service.js";
import { evaluateInterviewReadiness } from "./interviewReadiness.service.js";
import { toObjectId } from "../exam/aptitude.service.js";

const VIEWER_ROLES = new Set(["Admin", "TPO", "College", "Faculty"]);
const PROFILE_MANAGER_ROLES = new Set(["Admin", "TPO", "College"]);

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

async function writeAuditSafe({ actor, action, targetId, details = {} }) {
  if (!isModelActive(tbl_audit_log, "create")) return;
  try {
    await tbl_audit_log.create({
      actor_id: actor?.userId || null,
      actor_role: actor?.role || "SYSTEM",
      action,
      entity_type: "SKILL_GAP_ANALYSIS",
      entity_id: targetId ? String(targetId) : null,
      details,
    });
  } catch {
    // Non-blocking
  }
}

export function mapScoreToProficiencyLevel(score) {
  if (score === null || score === undefined || !Number.isFinite(Number(score))) return 0;
  const s = Number(score);
  if (s >= 85) return 5;
  if (s >= 70) return 4;
  if (s >= 55) return 3;
  if (s >= 40) return 2;
  return 1;
}

export function classifySkillGap({ currentLevel, requiredLevel, isMandatory = false }) {
  if (!currentLevel || currentLevel <= 0) {
    return { gap_value: null, classification: "INSUFFICIENT_EVIDENCE" };
  }
  const gap = Number(requiredLevel) - Number(currentLevel);
  if (gap <= 0) return { gap_value: 0, classification: "NO_GAP" };
  if (gap === 1) return { gap_value: 1, classification: "LOW_GAP" };
  if (gap === 2) return { gap_value: 2, classification: "MEDIUM_GAP" };
  if (gap === 3) return { gap_value: 3, classification: isMandatory ? "CRITICAL_GAP" : "HIGH_GAP" };
  return { gap_value: gap, classification: "CRITICAL_GAP" };
}

export async function getSkillCatalog() {
  const skills = isModelActive(tbl_skill, "find")
    ? await resolveQuery(tbl_skill.find({ is_active: true, is_deleted: false }).sort({ category: 1, name: 1 }))
    : [];
  return {
    proficiency_levels: SKILL_PROFICIENCY_LEVELS,
    skills: skills || [],
  };
}

export async function listTargetProfiles(query = {}, actor = {}) {
  const instituteId = resolveInstituteId(actor, query);
  const persisted = isModelActive(tbl_skill_target_profile, "find")
    ? await resolveQuery(
        tbl_skill_target_profile
          .find({
            is_deleted: false,
            is_active: true,
            $or: [{ institute_id: instituteId }, { institute_id: null }],
          })
          .sort({ updatedAt: -1 }),
      )
    : [];

  if (persisted && persisted.length > 0) return persisted;
  return DEFAULT_TARGET_PROFILES.map((p) => ({ ...p, is_default: true }));
}

export async function createTargetProfile(payload = {}, actor = {}) {
  if (!PROFILE_MANAGER_ROLES.has(actor?.role)) {
    throw httpError(403, "Only Administrator, Coordinator, or TPO can create target skill profiles");
  }
  const instituteId = resolveInstituteId(actor, payload);
  if (!payload.name || !String(payload.name).trim()) throw httpError(400, "Target profile name is required");
  const code = String(payload.code || payload.name).trim().toUpperCase().replace(/[^A-Z0-9_]+/g, "_");
  if (!code) throw httpError(400, "Target profile code is required");
  if (payload.profile_type && !TARGET_PROFILE_TYPES.includes(payload.profile_type)) {
    throw httpError(400, `Invalid profile_type: ${payload.profile_type}`);
  }
  if (!Array.isArray(payload.required_skills) || payload.required_skills.length === 0) {
    throw httpError(400, "At least one required skill is needed");
  }

  for (const sk of payload.required_skills) {
    const lvl = Number(sk.required_level);
    if (!sk.skill_name || !Number.isFinite(lvl) || lvl < 1 || lvl > 5) {
      throw httpError(400, `Invalid required_level (1-5) for skill ${sk.skill_name || sk.skill_code}`);
    }
  }

  if (isModelActive(tbl_skill_target_profile, "findOne")) {
    const dup = await resolveQuery(
      tbl_skill_target_profile.findOne({ institute_id: instituteId, code, is_deleted: false }),
    );
    if (dup) throw httpError(409, `Target profile code "${code}" already exists`);
  }

  const doc = {
    institute_id: instituteId,
    name: String(payload.name).trim(),
    code,
    description: String(payload.description || "").trim(),
    profile_type: payload.profile_type || "CAREER_ROLE",
    job_id: payload.job_id || null,
    company_id: payload.company_id || null,
    placement_drive_id: payload.placement_drive_id || null,
    required_skills: payload.required_skills.map((s) => ({
      skill_code: String(s.skill_code || s.skill_name).trim().toUpperCase().replace(/[^A-Z0-9_]+/g, "_"),
      skill_name: String(s.skill_name).trim(),
      category: String(s.category || "Technical").trim(),
      subskills: Array.isArray(s.subskills) ? s.subskills : [],
      required_level: Number(s.required_level),
      weight: Number(s.weight ?? 20),
      is_mandatory: Boolean(s.is_mandatory),
    })),
    profile_version: 1,
    is_active: payload.is_active !== false,
    effective_date: payload.effective_date ? new Date(payload.effective_date) : new Date(),
    created_by: actor.userId ? toObjectId(actor.userId, "userId") : null,
    updated_by: actor.userId ? toObjectId(actor.userId, "userId") : null,
  };

  const created = isModelActive(tbl_skill_target_profile, "create")
    ? await tbl_skill_target_profile.create(doc)
    : { _id: new mongoose.Types.ObjectId(), ...doc };

  await writeAuditSafe({
    actor,
    action: "SKILL_TARGET_PROFILE_CREATED",
    targetId: created._id,
    details: { code, profile_type: doc.profile_type },
  });

  return created;
}

export async function updateTargetProfile(profileId, payload = {}, actor = {}) {
  if (!PROFILE_MANAGER_ROLES.has(actor?.role)) {
    throw httpError(403, "Only Administrator, Coordinator, or TPO can update target skill profiles");
  }
  const existing = isModelActive(tbl_skill_target_profile, "findById")
    ? await tbl_skill_target_profile.findById(toObjectId(profileId, "profileId"))
    : null;
  if (!existing || existing.is_deleted) throw httpError(404, "Target skill profile not found");

  if (payload.name !== undefined) existing.name = String(payload.name).trim();
  if (payload.description !== undefined) existing.description = String(payload.description).trim();
  if (Array.isArray(payload.required_skills) && payload.required_skills.length > 0) {
    existing.required_skills = payload.required_skills.map((s) => ({
      skill_code: String(s.skill_code || s.skill_name).trim().toUpperCase().replace(/[^A-Z0-9_]+/g, "_"),
      skill_name: String(s.skill_name).trim(),
      category: String(s.category || "Technical").trim(),
      subskills: Array.isArray(s.subskills) ? s.subskills : [],
      required_level: Number(s.required_level),
      weight: Number(s.weight ?? 20),
      is_mandatory: Boolean(s.is_mandatory),
    }));
  }
  if (payload.is_active !== undefined) existing.is_active = Boolean(payload.is_active);
  existing.profile_version = Number(existing.profile_version || 1) + 1;
  existing.updated_by = actor.userId ? toObjectId(actor.userId, "userId") : null;
  if (typeof existing.save === "function") await existing.save();

  await writeAuditSafe({
    actor,
    action: "SKILL_TARGET_PROFILE_UPDATED",
    targetId: existing._id,
    details: { code: existing.code, profile_version: existing.profile_version },
  });

  return existing;
}

export async function buildVerifiedProficiencyMap(studentId, options = {}) {
  const sId = toObjectId(studentId, "student_id");
  const [techEval, aptEval, codingEval, intEval, studentSkills] = await Promise.all([
    options.techEval ? options.techEval : evaluateTechnicalSkills(sId, options).catch(() => null),
    options.aptEval ? options.aptEval : evaluateAptitudePerformance(sId, options).catch(() => null),
    options.codingEval ? options.codingEval : evaluateCodingPerformance(sId, options).catch(() => null),
    options.intEval ? options.intEval : evaluateInterviewReadiness(sId, options).catch(() => null),
    options.studentSkills
      ? options.studentSkills
      : isModelActive(tbl_student_skill, "find")
        ? resolveQuery(tbl_student_skill.find({ student_id: sId, is_deleted: false }).populate("skill_id", "name normalized_name"))
        : [],
  ]);

  const verifiedMap = new Map();
  const put = (key, score, source) => {
    if (score === null || score === undefined || !Number.isFinite(Number(score))) return;
    verifiedMap.set(String(key).toUpperCase(), {
      score: Number(score),
      level: mapScoreToProficiencyLevel(score),
      source,
    });
  };

  if (codingEval) {
    put("CODING", codingEval.overall_coding_score, "S13-06 Coding Performance");
    put("DSA", codingEval.problem_solving?.score, "S13-06 Problem Solving");
    for (const lp of codingEval.language_performance || []) {
      put(lp.language.toUpperCase(), lp.accuracy_percentage, `S13-06 ${lp.language.toUpperCase()} Submissions`);
    }
  }
  if (techEval) {
    put("TECHNICAL_KNOWLEDGE", techEval.overall_technical_score, "S13-04 Technical Skills");
    for (const lp of techEval.language_proficiency || []) {
      if (!verifiedMap.has(lp.language.toUpperCase())) {
        put(lp.language.toUpperCase(), lp.verified_score, `S13-04 ${lp.language.toUpperCase()}`);
      }
    }
  }
  if (aptEval) {
    put("APTITUDE", aptEval.overall_aptitude_score, "S13-05 Aptitude Performance");
    for (const cat of aptEval.category_breakdown || []) {
      put(cat.key, cat.score, `S13-05 ${cat.name}`);
    }
  }
  if (intEval) {
    const commScore = intEval.subcomponent_breakdown?.find((s) => s.key === "INT_COMMUNICATION")?.score;
    put("COMMUNICATION", commScore ?? intEval.overall_interview_score, "S13-07 Interview & Communication");
    put("INTERVIEW", intEval.overall_interview_score, "S13-07 Interview Readiness");
  }

  const selfDeclaredSet = new Set(
    (studentSkills || [])
      .filter((s) => !s.is_deleted)
      .map((s) => String(s.skill_id?.normalized_name || s.skill_id?.name || "").trim().toUpperCase())
      .filter(Boolean),
  );

  return { verifiedMap, selfDeclaredSet };
}

export async function generateSkillRecommendations(skillGaps = [], instituteId = null) {
  const actionable = (skillGaps || []).filter((g) => !["NO_GAP"].includes(g.classification));
  if (actionable.length === 0) return [];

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
      ? resolveQuery(
          tbl_coding_problem
            .find({ is_deleted: false, status: "PUBLISHED" })
            .select("title difficulty tags")
            .limit(30),
        )
      : [],
  ]);

  const recommendations = [];
  const seenIds = new Set();

  for (const gap of actionable) {
    const keyword = String(gap.skill_name || gap.skill_code || "").toLowerCase();
    const cat = String(gap.category || "").toLowerCase();
    const priority = ["CRITICAL_GAP", "HIGH_GAP"].includes(gap.classification) ? "HIGH" : "MEDIUM";

    const matchingProg = (programs || []).find((p) => {
      const text = `${p.title || ""} ${p.category || ""}`.toLowerCase();
      return text.includes(keyword) || (cat && text.includes(cat));
    });
    if (matchingProg && !seenIds.has(`prog:${matchingProg._id}`)) {
      seenIds.add(`prog:${matchingProg._id}`);
      recommendations.push({
        skill_code: gap.skill_code,
        resource_type: "TRAINING_PROGRAM",
        resource_id: String(matchingProg._id),
        title: matchingProg.title,
        priority,
        status: "RECOMMENDED",
        source: "AUTO",
      });
    }

    const matchingProb = (codingProblems || []).find((cp) => {
      const text = `${cp.title || ""} ${(cp.tags || []).join(" ")}`.toLowerCase();
      return text.includes(keyword) || keyword.includes("dsa") || keyword.includes("coding");
    });
    if (matchingProb && !seenIds.has(`prob:${matchingProb._id}`)) {
      seenIds.add(`prob:${matchingProb._id}`);
      recommendations.push({
        skill_code: gap.skill_code,
        resource_type: "CODING_PROBLEM",
        resource_id: String(matchingProb._id),
        title: matchingProb.title,
        priority,
        status: "RECOMMENDED",
        source: "AUTO",
      });
    }
  }

  return recommendations;
}

export async function analyzeStudentSkillGaps(studentId, { targetProfileCode, jobId, instituteId, actor = {} } = {}) {
  const sId = toObjectId(studentId, "student_id");
  let targetProfile = null;

  if (jobId && isModelActive(tbl_jobpost, "findById")) {
    const job = await resolveQuery(tbl_jobpost.findById(toObjectId(jobId, "jobId")));
    if (job) {
      const skills = Array.isArray(job.job_skills) ? job.job_skills : [];
      targetProfile = {
        _id: job._id,
        code: `JOB_${String(job._id).slice(-6).toUpperCase()}`,
        name: job.job_title || "Placement Role",
        profile_version: 1,
        required_skills: skills.map((s) => ({
          skill_code: String(s).trim().toUpperCase().replace(/[^A-Z0-9_]+/g, "_"),
          skill_name: String(s).trim(),
          category: "Placement Role",
          required_level: 3,
          weight: Number((100 / Math.max(1, skills.length)).toFixed(2)),
          is_mandatory: true,
        })),
      };
    }
  }

  if (!targetProfile) {
    const profiles = await listTargetProfiles({ institute_id: instituteId }, actor.role ? actor : { role: "Admin" });
    targetProfile =
      profiles.find((p) => p.code === String(targetProfileCode || "").toUpperCase()) ||
      profiles[0] ||
      DEFAULT_TARGET_PROFILES[0];
  }

  const { verifiedMap, selfDeclaredSet } = await buildVerifiedProficiencyMap(sId, { instituteId });

  const skillGaps = [];
  let weightedGapSum = 0;
  let totalWeight = 0;
  let meetingCount = 0;
  let criticalCount = 0;

  for (const reqSkill of targetProfile.required_skills || []) {
    const code = String(reqSkill.skill_code).toUpperCase();
    const nameKey = String(reqSkill.skill_name).toUpperCase();
    const verified = verifiedMap.get(code) || verifiedMap.get(nameKey) || null;
    const currentLevel = verified ? verified.level : 0;
    const currentScore = verified ? verified.score : null;
    const selfDeclaredOnly = !verified && (selfDeclaredSet.has(code) || selfDeclaredSet.has(nameKey));

    const { gap_value, classification } = classifySkillGap({
      currentLevel,
      requiredLevel: reqSkill.required_level,
      isMandatory: reqSkill.is_mandatory,
    });

    if (classification === "NO_GAP") meetingCount += 1;
    if (classification === "CRITICAL_GAP") criticalCount += 1;

    const w = Number(reqSkill.weight ?? 20);
    if (gap_value !== null && w > 0) {
      weightedGapSum += (gap_value / Number(reqSkill.required_level || 1)) * 100 * w;
      totalWeight += w;
    }

    skillGaps.push({
      skill_code: code,
      skill_name: reqSkill.skill_name,
      category: reqSkill.category,
      current_level: currentLevel,
      current_level_label: SKILL_PROFICIENCY_LEVELS[currentLevel],
      current_score: currentScore,
      required_level: reqSkill.required_level,
      required_level_label: SKILL_PROFICIENCY_LEVELS[reqSkill.required_level],
      gap_value,
      classification,
      is_mandatory: Boolean(reqSkill.is_mandatory),
      weight: w,
      evidence_source: verified?.source || null,
      self_declared_only: selfDeclaredOnly,
      reason:
        classification === "INSUFFICIENT_EVIDENCE"
          ? selfDeclaredOnly
            ? "Self-declared only; verified assessment evidence required"
            : "No verified assessment evidence available"
          : classification === "NO_GAP"
            ? "Meets or exceeds target proficiency"
            : `Below target level (${currentLevel} vs ${reqSkill.required_level})`,
    });
  }

  const overallGapScore = totalWeight > 0 ? Number(Math.min(100, Math.max(0, weightedGapSum / totalWeight)).toFixed(2)) : null;
  const totalSkills = skillGaps.length;
  const matchPct = totalSkills > 0 ? Number(((meetingCount / totalSkills) * 100).toFixed(2)) : 0;
  const recommendations = await generateSkillRecommendations(skillGaps, instituteId);

  const prevSnapshot = isModelActive(tbl_skill_gap_snapshot, "findOne")
    ? await resolveQuery(
        tbl_skill_gap_snapshot
          .findOne({ student_id: sId, target_profile_code: targetProfile.code })
          .sort({ calculated_at: -1 }),
      )
    : null;

  const snapshotPayload = {
    student_id: sId,
    institute_id: instituteId || null,
    target_profile_id: targetProfile._id || null,
    target_profile_code: targetProfile.code,
    target_profile_name: targetProfile.name,
    target_profile_version: targetProfile.profile_version || 1,
    overall_gap_score: overallGapScore,
    readiness_match_percentage: matchPct,
    critical_gaps_count: criticalCount,
    skills_meeting_target: meetingCount,
    total_target_skills: totalSkills,
    skill_gaps: skillGaps,
    recommendations,
    calculated_at: new Date(),
  };

  const saved = isModelActive(tbl_skill_gap_snapshot, "create")
    ? await tbl_skill_gap_snapshot.create(snapshotPayload)
    : snapshotPayload;

  return {
    snapshot: saved,
    previous_match_percentage: prevSnapshot?.readiness_match_percentage ?? null,
    gap_reduction:
      prevSnapshot?.overall_gap_score !== undefined && prevSnapshot?.overall_gap_score !== null && overallGapScore !== null
        ? Number((prevSnapshot.overall_gap_score - overallGapScore).toFixed(2))
        : 0,
  };
}

export async function getStudentSkillGapProfile(studentId, query = {}, actor = {}) {
  if (!actor || !actor.role) throw httpError(401, "Authentication required");
  const targetId = actor.role === "Student" ? actor.userId : studentId;
  if (actor.role === "Student" && studentId && String(studentId) !== String(actor.userId)) {
    throw httpError(403, "Students can only view their own skill gap analysis");
  }
  if (actor.role !== "Student" && !VIEWER_ROLES.has(actor.role)) {
    throw httpError(403, "Unauthorized skill gap access");
  }
  return analyzeStudentSkillGaps(targetId, {
    targetProfileCode: query.target_profile_code,
    jobId: query.job_id,
    instituteId: actor.instituteId || actor.collegeId || null,
    actor,
  });
}

export async function getInstituteSkillGapAnalytics(query = {}, actor = {}) {
  if (!VIEWER_ROLES.has(actor?.role)) {
    throw httpError(403, "Unauthorized skill gap analytics access");
  }
  const instituteId = resolveInstituteId(actor, query);
  const snapshots = isModelActive(tbl_skill_gap_snapshot, "find")
    ? await resolveQuery(
        tbl_skill_gap_snapshot
          .find(instituteId ? { institute_id: instituteId } : {})
          .sort({ calculated_at: -1 })
          .limit(200),
      )
    : [];

  const latestByStudent = new Map();
  for (const snap of snapshots || []) {
    const sid = String(snap.student_id);
    if (!latestByStudent.has(sid)) latestByStudent.set(sid, snap);
  }

  const deficiencyCounts = new Map();
  let criticalStudents = 0;
  for (const snap of latestByStudent.values()) {
    if (Number(snap.critical_gaps_count || 0) > 0) criticalStudents += 1;
    for (const g of snap.skill_gaps || []) {
      if (!["NO_GAP"].includes(g.classification)) {
        deficiencyCounts.set(g.skill_name, (deficiencyCounts.get(g.skill_name) || 0) + 1);
      }
    }
  }

  const commonDeficiencies = [...deficiencyCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([skill_name, student_count]) => ({ skill_name, student_count }));

  return {
    students_analyzed: latestByStudent.size,
    students_with_critical_gaps: criticalStudents,
    common_deficiencies: commonDeficiencies,
  };
}
