import mongoose from "mongoose";
import { toObjectId } from "../exam/aptitude.service.js";
import tbl_job from "../job/job.model.js";
import tbl_student from "../student/student.model.js";
import { tbl_resume_analysis } from "../resumeAnalysis/resumeAnalysis.model.js";
import {
  buildVerifiedProficiencyMap,
  getInstituteSkillGapAnalytics,
  getSkillCatalog,
  listTargetProfiles,
} from "./skillGap.service.js";
import { listStudentRecommendations } from "./recommendation.service.js";

const VIEWER_ROLES = new Set(["Admin", "TPO", "College", "Faculty"]);

const RELATED_SKILL_MAP = Object.freeze({
  javascript: ["typescript", "node.js", "react"],
  typescript: ["javascript", "react", "node.js"],
  react: ["javascript", "typescript", "frontend development"],
  sql: ["mysql", "postgresql", "relational databases"],
  "node.js": ["javascript", "express", "rest api"],
  python: ["machine learning", "data science"],
});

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

function computeSeverity({ mandatory = true, gap = 0, status = "MISSING" }) {
  if (status === "MET" || status === "NOT_APPLICABLE") return "LOW";
  if (mandatory && (status === "MISSING" || gap >= 2.5)) return "CRITICAL";
  if (mandatory || gap >= 1.5 || status === "UNVERIFIED") return "HIGH";
  if (gap > 0 || status === "INSUFFICIENT_EVIDENCE") return "MEDIUM";
  return "LOW";
}

export async function detectMissingSkills(studentId, query = {}, actor = {}) {
  if (!actor || !actor.userId) throw httpError(401, "Authentication required");
  if (actor.role === "Student" && String(actor.userId) !== String(studentId)) {
    throw httpError(403, "Forbidden: cannot access another student's missing skills");
  }
  if (actor.role !== "Student" && !VIEWER_ROLES.has(actor.role)) {
    throw httpError(403, "Insufficient permissions");
  }

  const stuObjId = toObjectId(studentId, "student_id");
  const instituteId = actor.instituteId || actor.collegeId || null;

  const [verifiedData, studentDoc, latestResume, recsRes, profilesRes] = await Promise.all([
    buildVerifiedProficiencyMap(stuObjId, { instituteId }).catch(() => ({ verified_map: new Map(), declared_skills: [] })),
    isModelActive(tbl_student, "findById")
      ? resolveQuery(tbl_student.findById(stuObjId).select("student_name student_skills institute_id")).catch(() => null)
      : null,
    isModelActive(tbl_resume_analysis, "findOne")
      ? resolveQuery(tbl_resume_analysis.findOne({ student_id: stuObjId, status: "COMPLETED" }).sort({ createdAt: -1 })).catch(() => null)
      : null,
    listStudentRecommendations(stuObjId, { limit: 10 }, actor).catch(() => ({ recommendations: [] })),
    listTargetProfiles({}, actor).catch(() => ({ profiles: [] })),
  ]);

  const verifiedMap = verifiedData?.verified_map instanceof Map ? verifiedData.verified_map : new Map();
  const resumeSkills = new Set((latestResume?.skill_classification?.resume_mentioned || []).map((s) => String(s).toLowerCase()));
  const declaredSkills = new Set(
    [
      ...(verifiedData?.declared_skills || []),
      ...String(studentDoc?.student_skills || "").split(/[,;|]/).map((s) => s.trim()).filter(Boolean),
    ].map((s) => s.toLowerCase())
  );

  // Determine requirement source: Job-specific (tbl_job) OR Career Role (S13-08 target profile)
  let sourceType = "CAREER_ROLE";
  let sourceTitle = "Software Developer";
  let requiredSkills = [];

  if (query.job_id && isModelActive(tbl_job, "findById")) {
    const job = await resolveQuery(tbl_job.findById(toObjectId(query.job_id, "job_id")).select("job_title job_position job_skills"));
    if (job) {
      sourceType = "JOB_SPECIFIC";
      sourceTitle = job.job_title || job.job_position || "Selected Job";
      requiredSkills = String(job.job_skills || "")
        .split(/[,;|]/)
        .map((s) => s.trim())
        .filter(Boolean)
        .map((name, idx) => ({
          skill_name: name,
          required_level: 3,
          mandatory: idx < 3,
        }));
    }
  }

  if (requiredSkills.length === 0) {
    const profiles = profilesRes?.profiles || [];
    const selected =
      profiles.find((p) => p.code === query.target_profile_code) ||
      profiles[0] ||
      {
        name: "Full Stack Developer",
        required_skills: [
          { skill_name: "JavaScript", required_level: 3, mandatory: true },
          { skill_name: "Node.js", required_level: 3, mandatory: true },
          { skill_name: "React", required_level: 3, mandatory: true },
          { skill_name: "SQL", required_level: 2.5, mandatory: false },
        ],
      };
    sourceTitle = selected.name || selected.code || "Career Role";
    requiredSkills = (selected.required_skills || []).map((rs) => ({
      skill_name: rs.skill_name || rs.skill_code,
      required_level: Number(rs.required_level || 3),
      mandatory: rs.mandatory !== undefined ? Boolean(rs.mandatory) : true,
    }));
  }

  const detected = requiredSkills.map((req) => {
    const key = String(req.skill_name).toLowerCase();
    const verified = verifiedMap.get(key);
    const currentLevel = verified ? Number(verified.level || 0) : null;

    let status = "MISSING";
    let evidenceCategory = "No available evidence";
    let evidenceSource = "None";

    if (verified && currentLevel !== null) {
      evidenceCategory = verified.source || "Institutionally verified";
      evidenceSource = verified.source || "Step 11/12/13";
      status = currentLevel >= req.required_level ? "MET" : "PARTIALLY_MET";
    } else {
      const relatedList = RELATED_SKILL_MAP[key] || [];
      const relatedMatch = relatedList.find((rk) => verifiedMap.has(rk));
      if (relatedMatch) {
        status = "PARTIALLY_MET";
        evidenceCategory = "Related skill partial evidence";
        evidenceSource = `Related verified skill: ${relatedMatch}`;
      } else if (resumeSkills.has(key)) {
        status = "UNVERIFIED";
        evidenceCategory = "Resume-mentioned";
        evidenceSource = "S14-02 Resume Analysis (unverified)";
      } else if (declaredSkills.has(key)) {
        status = "UNVERIFIED";
        evidenceCategory = "Self-declared";
        evidenceSource = "Student Profile (unverified)";
      }
    }

    const gap = currentLevel !== null ? Math.max(0, Number((req.required_level - currentLevel).toFixed(2))) : req.required_level;
    const severity = computeSeverity({ mandatory: req.mandatory, gap, status });

    return {
      skill_name: req.skill_name,
      mandatory: req.mandatory,
      required_proficiency: req.required_level,
      current_proficiency: currentLevel,
      proficiency_gap: gap,
      status,
      severity,
      evidence_category: evidenceCategory,
      evidence_source: evidenceSource,
    };
  });

  const severityFilter = query.severity ? String(query.severity).toUpperCase() : "";
  const filtered = severityFilter ? detected.filter((d) => d.severity === severityFilter) : detected;

  return {
    source_type: sourceType,
    source_title: sourceTitle,
    summary: {
      total_required: detected.length,
      met_count: detected.filter((d) => d.status === "MET").length,
      partially_met_count: detected.filter((d) => d.status === "PARTIALLY_MET").length,
      missing_count: detected.filter((d) => d.status === "MISSING").length,
      unverified_count: detected.filter((d) => d.status === "UNVERIFIED").length,
      critical_count: detected.filter((d) => d.severity === "CRITICAL").length,
    },
    skills: filtered,
    recommendations: (recsRes?.recommendations || []).slice(0, 6),
    available_roles: (profilesRes?.profiles || []).map((p) => ({ code: p.code, name: p.name })),
    skill_catalog_count: (await getSkillCatalog().catch(() => ({ skills: [] }))).skills?.length || 0,
    note: "Missing skills detection reuses S13-08 & S13-09 and never modifies official Step 13 readiness scores or placement eligibility.",
  };
}

export async function getTpoMissingSkillsAnalytics(query = {}, actor = {}) {
  return getInstituteSkillGapAnalytics(query, actor);
}
