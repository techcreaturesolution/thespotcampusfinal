import mongoose from "mongoose";
import { toObjectId } from "../exam/aptitude.service.js";
import { gatherAuthorizedStudentContext } from "./careerContext.service.js";
import { generatePreparationPlan } from "./careerAssistant.service.js";
import { tbl_career_preference } from "./careerAssistant.model.js";

const TPO_ROLES = new Set(["Admin", "TPO", "College", "Faculty"]);

export const DEFAULT_CAREER_REC_CONFIG = Object.freeze({
  config_version: 1,
  dimensions: {
    technical_skills: 30,
    academic_relevance: 15,
    aptitude: 15,
    projects_experience: 20,
    career_preferences: 10,
    training_interview: 10,
  },
});

const CAREER_PATH_CATALOG = [
  {
    code: "FULL_STACK_DEV",
    title: "Full Stack Development",
    category: "Software & Web",
    required_skills: ["JavaScript", "React", "Node.js", "SQL"],
    project_suggestion: {
      title: "Campus Placement & Skill Tracker",
      difficulty: "Intermediate",
      outcome: "Demonstrates REST APIs, relational/NoSQL data modeling, and responsive UI.",
    },
  },
  {
    code: "BACKEND_DEV",
    title: "Backend Development",
    category: "Software & Web",
    required_skills: ["Node.js", "Python", "SQL", "MongoDB"],
    project_suggestion: {
      title: "Rate-Limited Job Queue & Notification Service",
      difficulty: "Intermediate",
      outcome: "Demonstrates concurrency, caching, and idempotent API design.",
    },
  },
  {
    code: "DATA_ANALYTICS",
    title: "Data Analytics",
    category: "Data & AI",
    required_skills: ["Python", "SQL", "Machine Learning"],
    project_suggestion: {
      title: "Placement Trend & Cohort Analytics Dashboard",
      difficulty: "Beginner",
      outcome: "Demonstrates data cleaning, aggregation, and visual storytelling.",
    },
  },
  {
    code: "CLOUD_DEVOPS",
    title: "Cloud & DevOps",
    category: "Infrastructure",
    required_skills: ["Docker", "Kubernetes", "AWS", "Git"],
    project_suggestion: {
      title: "Containerized CI/CD Microservice Pipeline",
      difficulty: "Intermediate",
      outcome: "Demonstrates containerization, automated testing, and deployment.",
    },
  },
];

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
  if (actor.role !== "Student") throw httpError(403, "Only authenticated students can access personal career recommendations");
  return toObjectId(actor.userId, "student_id");
}

export async function getCareerRecommendations(actor, query = {}) {
  const studentId = assertStudentActor(actor);
  const context = await gatherAuthorizedStudentContext(studentId, actor);

  const verifiedSet = new Set((context.verified_skills_set || []).map((s) => s.toLowerCase()));
  const prefRoles = new Set((context.preferences?.preferred_roles || []).map((r) => r.toLowerCase()));
  const hasAnyEvidence =
    verifiedSet.size > 0 ||
    context.components?.coding?.score !== null ||
    context.components?.aptitude?.score !== null ||
    context.components?.academic?.score !== null;

  const paths = CAREER_PATH_CATALOG.map((cp) => {
    const matchedVerified = cp.required_skills.filter((s) => verifiedSet.has(s.toLowerCase()));
    const missingSkills = cp.required_skills.filter((s) => !verifiedSet.has(s.toLowerCase()));
    const prefMatch = prefRoles.has(cp.title.toLowerCase()) || [...prefRoles].some((pr) => cp.title.toLowerCase().includes(pr));

    let alignment = "INSUFFICIENT_EVIDENCE";
    let compatibilityScore = null;
    if (hasAnyEvidence) {
      const skillRatio = cp.required_skills.length > 0 ? matchedVerified.length / cp.required_skills.length : 0;
      compatibilityScore = Math.min(95, Math.round(skillRatio * 75 + (prefMatch ? 15 : 0) + (context.resume_profile?.projects_count > 0 ? 10 : 0)));
      alignment =
        compatibilityScore >= 70
          ? "STRONGLY_ALIGNED"
          : compatibilityScore >= 45
            ? "POTENTIALLY_SUITABLE"
            : "PREPARATION_NEEDED";
    }

    return {
      code: cp.code,
      title: cp.title,
      category: cp.category,
      alignment,
      compatibility_score: compatibilityScore,
      why_recommended:
        matchedVerified.length > 0
          ? `Matched verified skills: ${matchedVerified.join(", ")}${prefMatch ? " + aligns with your career preferences" : ""}.`
          : prefMatch
            ? "Matches your stated career preferences; complete Step 11/12 assessments to build verified evidence."
            : "Core placement track; complete baseline assessments to evaluate alignment.",
      what_needs_improvement: missingSkills.length > 0 ? `Build verified proficiency in: ${missingSkills.join(", ")}.` : "Maintain consistency via mock interviews.",
      matched_verified_skills: matchedVerified,
      missing_skills: missingSkills,
      project_suggestion: cp.project_suggestion,
      recommended_next_actions: [
        ...(context.recommendations || []).slice(0, 2).map((r) => r.title),
        `Practice ${cp.title} mock interview (S14-06)`,
      ],
      evidence_sources: ["S13-10_READINESS", "S13-08_SKILL_GAP", "S13-09_RECOMMENDATIONS", "S14-02_RESUME"],
      config_version: DEFAULT_CAREER_REC_CONFIG.config_version,
    };
  });

  const filtered = query.category
    ? paths.filter((p) => p.category.toLowerCase() === String(query.category).toLowerCase())
    : paths;

  return {
    config: DEFAULT_CAREER_REC_CONFIG,
    career_paths: filtered,
    job_matches: context.job_matches || [],
    official_readiness_note: "Career compatibility is advisory only and never modifies official Step 13 employability scores or placement eligibility.",
  };
}

export async function generateCareerRoadmap(actor, payload = {}) {
  const durationDays = Math.min(180, Math.max(7, Number(payload.duration_days || 60)));
  return generatePreparationPlan(actor, {
    duration_days: durationDays,
    target_role: payload.target_role || "Full Stack Development",
    target_profile_code: payload.target_profile_code || "",
  });
}

export async function getTpoCareerRecommendationAnalytics(actor) {
  if (!actor || !TPO_ROLES.has(actor.role)) {
    throw httpError(403, "Only TPO, Admin, College, or Faculty can view institutional career recommendation analytics");
  }
  const prefs = isModelActive(tbl_career_preference, "find")
    ? await resolveQuery(tbl_career_preference.find({}).select("preferred_roles preferred_technologies").limit(500))
    : [];

  const roleCounts = new Map();
  for (const p of prefs || []) {
    for (const r of p.preferred_roles || []) {
      roleCounts.set(r, (roleCounts.get(r) || 0) + 1);
    }
  }

  return {
    privacy_notice: "Aggregated institutional career interest analytics only. Private student recommendations are not exposed.",
    total_profiles_with_preferences: (prefs || []).length,
    top_preferred_roles: [...roleCounts.entries()]
      .map(([role, count]) => ({ role, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 10),
  };
}
