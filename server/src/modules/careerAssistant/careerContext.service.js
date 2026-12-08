import mongoose from "mongoose";
import tbl_student from "../student/student.model.js";
import tbl_job from "../job/job.model.js";
import tbl_coding_problem from "../codingProblem/codingProblem.model.js";
import { tbl_training_program, tbl_training_progress } from "../training/training.model.js";
import tbl_project from "../projects/project.model.js";
import tbl_internship from "../internships/internship.model.js";
import tbl_certification from "../certifications/certification.model.js";
import { getStudentReadinessProfile } from "../readiness/readiness.service.js";
import { getScoreTimeline } from "../readiness/scoreHistory.service.js";
import { getStudentSkillGapProfile } from "../readiness/skillGap.service.js";
import { listStudentRecommendations } from "../readiness/recommendation.service.js";
import { evaluateAcademicPerformance } from "../readiness/academicPerformance.service.js";
import { evaluateTechnicalSkills } from "../readiness/technicalSkill.service.js";
import { evaluateAptitudePerformance } from "../readiness/aptitudePerformance.service.js";
import { evaluateCodingPerformance } from "../readiness/codingPerformance.service.js";
import { evaluateInterviewReadiness } from "../readiness/interviewReadiness.service.js";
import { tbl_career_preference } from "./careerAssistant.model.js";
import { tbl_resume_analysis } from "../resumeAnalysis/resumeAnalysis.model.js";
import { tbl_resume_feedback } from "../resumeAnalysis/resumeFeedback.model.js";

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

async function safeCall(fn, fallback = null) {
  try {
    return await fn();
  } catch {
    return fallback;
  }
}

function parseSkillsList(raw) {
  if (!raw) return [];
  if (Array.isArray(raw)) return raw.map((s) => String(s).trim()).filter(Boolean);
  return String(raw)
    .split(/[,;|]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export async function gatherAuthorizedStudentContext(studentId, actor = {}, { targetProfileCode = "" } = {}) {
  const stuActor = { ...actor, userId: actor.userId || studentId, role: actor.role || "Student" };

  const student = isModelActive(tbl_student, "findById")
    ? await safeCall(
        () =>
          resolveQuery(
            tbl_student
              .findById(studentId)
              .select("student_name student_email institute_id college_id degree_id branch_id academic_batch academic_year student_current_sem student_total_backlog student_skills")
          ),
        null,
      )
    : null;

  const instituteId = student?.institute_id || student?.college_id || actor?.instituteId || null;

  const preferences = isModelActive(tbl_career_preference, "findOne")
    ? await safeCall(() => resolveQuery(tbl_career_preference.findOne({ student_id: studentId })), null)
    : null;

  const latestResumeAnalysis = isModelActive(tbl_resume_analysis, "findOne")
    ? await safeCall(
        () => resolveQuery(tbl_resume_analysis.findOne({ student_id: studentId, status: "COMPLETED" }).sort({ createdAt: -1 })),
        null,
      )
    : null;

  const latestResumeFeedback = isModelActive(tbl_resume_feedback, "findOne")
    ? await safeCall(
        () => resolveQuery(tbl_resume_feedback.findOne({ student_id: studentId }).sort({ createdAt: -1 })),
        null,
      )
    : null;

  const [
    readinessOverview,
    readinessHistory,
    skillGapOverview,
    recommendationsRes,
    academicPerf,
    technicalPerf,
    aptitudePerf,
    codingPerf,
    interviewPerf,
  ] = await Promise.all([
    safeCall(() => getStudentReadinessProfile(studentId, stuActor), null),
    safeCall(() => getScoreTimeline(studentId, { limit: 10 }, stuActor), null),
    safeCall(() => getStudentSkillGapProfile(studentId, targetProfileCode ? { target_profile_code: targetProfileCode } : {}, stuActor), null),
    safeCall(() => listStudentRecommendations(studentId, { limit: 10 }, stuActor), null),
    safeCall(() => evaluateAcademicPerformance(studentId, { instituteId }), null),
    safeCall(() => evaluateTechnicalSkills(studentId, { instituteId }), null),
    safeCall(() => evaluateAptitudePerformance(studentId, { instituteId }), null),
    safeCall(() => evaluateCodingPerformance(studentId, { instituteId }), null),
    safeCall(() => evaluateInterviewReadiness(studentId, { instituteId }), null),
  ]);

  const [projectsCount, internshipsCount, certificationsCount, openJobs, codingProblems, trainingPrograms, trainingProgress] = await Promise.all([
    isModelActive(tbl_project, "countDocuments")
      ? safeCall(() => tbl_project.countDocuments({ student_id: studentId, is_deleted: { $ne: true } }), 0)
      : 0,
    isModelActive(tbl_internship, "countDocuments")
      ? safeCall(() => tbl_internship.countDocuments({ student_id: studentId, is_deleted: { $ne: true } }), 0)
      : 0,
    isModelActive(tbl_certification, "countDocuments")
      ? safeCall(() => tbl_certification.countDocuments({ student_id: studentId, is_deleted: { $ne: true } }), 0)
      : 0,
    isModelActive(tbl_job, "find")
      ? safeCall(
          () =>
            resolveQuery(
              tbl_job
                .find({ lifecycle_status: "PUBLISHED", is_deleted: { $ne: true } })
                .select("job_title job_position job_skills job_type job_company_id")
                .populate("job_company_id", "company_name")
                .limit(20)
            ),
          [],
        )
      : [],
    isModelActive(tbl_coding_problem, "find")
      ? safeCall(
          () =>
            resolveQuery(
              tbl_coding_problem
                .find({ is_active: { $ne: false } })
                .select("title difficulty tags slug")
                .limit(10)
            ),
          [],
        )
      : [],
    isModelActive(tbl_training_program, "find")
      ? safeCall(
          () =>
            resolveQuery(
              tbl_training_program
                .find({ status: { $in: ["PUBLISHED", "ONGOING", "ACTIVE"] } })
                .select("title category skills_covered")
                .limit(10)
            ),
          [],
        )
      : [],
    isModelActive(tbl_training_progress, "find")
      ? safeCall(() => resolveQuery(tbl_training_progress.find({ student_id: studentId }).limit(10)), [])
      : [],
  ]);

  const readiness = readinessOverview?.readiness || {};
  const history = readinessHistory?.history || [];
  const skillGap = skillGapOverview?.analysis || skillGapOverview || {};
  const recommendations = recommendationsRes?.recommendations || [];

  const missingEvidence = [];
  if (!academicPerf || academicPerf.missing_data) missingEvidence.push("Academic Performance");
  if (!technicalPerf || technicalPerf.missing_data) missingEvidence.push("Technical Skills");
  if (!aptitudePerf || aptitudePerf.missing_data) missingEvidence.push("Aptitude Performance");
  if (!codingPerf || codingPerf.missing_data) missingEvidence.push("Coding Performance");
  if (!interviewPerf || interviewPerf.missing_data) missingEvidence.push("Interview Readiness");

  const verifiedSkills = new Set();
  for (const sk of skillGap.possessed_skills || []) {
    if (sk.skill_name) verifiedSkills.add(String(sk.skill_name).toLowerCase());
    if (sk.skill_code) verifiedSkills.add(String(sk.skill_code).toLowerCase());
  }
  for (const lang of technicalPerf?.verified_languages || []) {
    verifiedSkills.add(String(lang).toLowerCase());
  }
  const selfDeclaredSkills = parseSkillsList(student?.student_skills);

  const context = {
    student: {
      student_id: String(studentId),
      student_name: student?.student_name || "Student",
      academic_batch: student?.academic_batch || null,
      academic_year: student?.academic_year || null,
      current_sem: student?.student_current_sem || null,
      institute_id: instituteId ? String(instituteId) : null,
      self_declared_skills: selfDeclaredSkills,
    },
    preferences: {
      preferred_roles: preferences?.preferred_roles || [],
      preferred_technologies: preferences?.preferred_technologies || [],
      career_interests: preferences?.career_interests || [],
      preferred_industries: preferences?.preferred_industries || [],
      preferred_locations: preferences?.preferred_locations || [],
      internship_interest: preferences?.internship_interest ?? true,
      placement_interest: preferences?.placement_interest ?? true,
    },
    readiness: {
      overall_score: readiness.overall_score ?? null,
      readiness_level: readiness.readiness_level || "Insufficient Data",
      calculation_status: readiness.calculation_status || "NOT_CALCULATED",
      evidence_coverage_percentage: readiness.evidence_coverage_percentage ?? 0,
      config_version: readiness.config_version || 1,
      category_breakdown: readiness.category_breakdown || [],
      history_count: history.length,
      latest_delta: history[0]?.score_delta ?? null,
      change_status: history[0]?.change_status || null,
    },
    components: {
      academic: academicPerf ? { score: academicPerf.score ?? null, missing_data: Boolean(academicPerf.missing_data), cgpa: academicPerf.cgpa ?? null } : { score: null, missing_data: true },
      technical: technicalPerf ? { score: technicalPerf.score ?? null, missing_data: Boolean(technicalPerf.missing_data), verified_languages: technicalPerf.verified_languages || [] } : { score: null, missing_data: true },
      aptitude: aptitudePerf ? { score: aptitudePerf.score ?? null, missing_data: Boolean(aptitudePerf.missing_data) } : { score: null, missing_data: true },
      coding: codingPerf ? { score: codingPerf.score ?? null, missing_data: Boolean(codingPerf.missing_data), solved_count: codingPerf.solved_count ?? 0 } : { score: null, missing_data: true },
      interview: interviewPerf ? { score: interviewPerf.score ?? null, missing_data: Boolean(interviewPerf.missing_data) } : { score: null, missing_data: true },
    },
    training: {
      enrolled_count: (trainingProgress || []).length,
      available_programs: (trainingPrograms || []).map((p) => ({ id: String(p._id), title: p.title, category: p.category || "Training" })),
    },
    coding_resources: (codingProblems || []).map((cp) => ({ id: String(cp._id), title: cp.title, difficulty: cp.difficulty || "Medium" })),
    skill_gaps: {
      target_profile_code: skillGap.target_profile_code || null,
      target_profile_name: skillGap.target_profile_name || null,
      readiness_match_percentage: skillGap.readiness_match_percentage ?? null,
      missing_skills: skillGap.missing_skills || [],
      improvement_needed: skillGap.improvement_needed || [],
      possessed_skills: skillGap.possessed_skills || [],
    },
    recommendations: recommendations.map((r) => ({
      id: r._id ? String(r._id) : null,
      title: r.title,
      priority: r.priority,
      category: r.category,
      status: r.status,
      action_url: r.action_url || null,
    })),
    resume_profile: {
      projects_count: projectsCount,
      internships_count: internshipsCount,
      certifications_count: certificationsCount,
      latest_quality_score: latestResumeAnalysis?.quality_score ?? null,
      latest_resume_version: latestResumeAnalysis?.resume_version ?? null,
      resume_mismatches: latestResumeAnalysis?.skill_classification?.mismatches || [],
      latest_feedback_summary: latestResumeFeedback
        ? {
            classification: latestResumeFeedback.quality_classification,
            weakest_sections: latestResumeFeedback.weakest_sections,
            top_items: (latestResumeFeedback.feedback_items || []).slice(0, 3).map((i) => ({ title: i.title, priority: i.priority, status: i.status })),
          }
        : null,
    },
    open_jobs: openJobs || [],
    verified_skills_set: [...verifiedSkills],
    missing_evidence: missingEvidence,
  };

  context.job_matches = computeJobRoleMatches(context);
  context.career_paths = buildCareerPathSuggestions(context);
  return context;
}

export function computeJobRoleMatches(context) {
  const verified = new Set((context.verified_skills_set || []).map((s) => s.toLowerCase()));
  const selfDeclared = new Set((context.student?.self_declared_skills || []).map((s) => s.toLowerCase()));
  const jobs = context.open_jobs || [];

  const matches = jobs.map((job) => {
    const reqSkills = parseSkillsList(job.job_skills);
    const matchingVerified = [];
    const matchingSelfDeclared = [];
    const missingSkills = [];

    for (const sk of reqSkills) {
      const low = sk.toLowerCase();
      if (verified.has(low)) matchingVerified.push(sk);
      else if (selfDeclared.has(low)) matchingSelfDeclared.push(sk);
      else missingSkills.push(sk);
    }

    const totalReq = reqSkills.length;
    const matchPct = totalReq > 0 ? Math.round(((matchingVerified.length + matchingSelfDeclared.length * 0.5) / totalReq) * 100) : 50;
    const gapSeverity =
      missingSkills.length === 0 ? "LOW" : missingSkills.length <= 2 ? "MEDIUM" : "HIGH";

    return {
      job_id: job._id ? String(job._id) : null,
      job_title: job.job_title || job.job_position || "Role",
      company_name: job.job_company_id?.company_name || "Institutional Opening",
      match_percentage: matchPct,
      matching_verified_skills: matchingVerified,
      matching_self_declared_skills: matchingSelfDeclared,
      missing_skills: missingSkills,
      gap_severity: gapSeverity,
      ai_suitability: matchPct >= 70 ? "Strong Fit (AI Suitability)" : matchPct >= 45 ? "Moderate Fit (Preparation Needed)" : "Early Preparation",
      official_eligibility_note: "Advisory AI match only. Official placement eligibility is governed strictly by the Step 4 Eligibility Engine.",
    };
  });

  return matches.sort((a, b) => b.match_percentage - a.match_percentage).slice(0, 6);
}

export function buildCareerPathSuggestions(context) {
  const codingScore = context.components?.coding?.score;
  const aptitudeScore = context.components?.aptitude?.score;
  const interviewScore = context.components?.interview?.score;
  const techScore = context.components?.technical?.score;
  const missing = (context.skill_gaps?.missing_skills || []).map((s) => s.skill_name || s.skill_code);

  const suggestions = [
    {
      role: "Software Development Engineer (SDE)",
      category: "Technical",
      why_suggested:
        codingScore !== null
          ? `Supported by your Coding (${codingScore}/100) and Technical (${techScore ?? "pending"}/100) readiness signals.`
          : "Core campus placement track; complete Step 11 coding assessments to verify your proficiency.",
      supporting_skills: context.verified_skills_set.slice(0, 4),
      missing_skills: missing.slice(0, 3),
      what_to_improve: codingScore !== null && codingScore < 70 ? "Medium-difficulty DSA problems and timed coding tests" : "System fundamentals and project depth",
      resources: (context.coding_resources || []).slice(0, 2).map((c) => c.title),
      advisory_note: "AI career guidance based on current evidence; not a placement or salary guarantee.",
    },
    {
      role: "Analyst / Associate Consultant",
      category: "Analytical & Non-Technical",
      why_suggested:
        aptitudeScore !== null
          ? `Backed by Aptitude (${aptitudeScore}/100) and Interview (${interviewScore ?? "pending"}/100) performance.`
          : "Strong fit if you build quantitative/logical accuracy and structured communication.",
      supporting_skills: context.verified_skills_set.slice(0, 3),
      missing_skills: missing.slice(0, 2),
      what_to_improve: aptitudeScore !== null && aptitudeScore < 70 ? "Quantitative & logical speed under timed mocks" : "Case-study communication and HR articulation",
      resources: (context.training?.available_programs || []).slice(0, 2).map((t) => t.title),
      advisory_note: "AI career guidance based on current evidence; not a placement or salary guarantee.",
    },
  ];

  return suggestions;
}

export function buildReadinessExplanation(context) {
  const r = context.readiness || {};
  const breakdown = (r.category_breakdown || []).map((c) => ({
    component: c.key,
    score: c.missing_data ? null : c.score,
    weight_percentage: c.weight ?? null,
    weighted_contribution: c.weighted_contribution ?? null,
    status: c.missing_data || c.score === null ? "INSUFFICIENT_EVIDENCE" : Number(c.score) >= 70 ? "POSITIVE_CONTRIBUTOR" : "NEEDS_IMPROVEMENT",
  }));

  return {
    official_score: r.overall_score,
    readiness_level: r.readiness_level,
    calculation_status: r.calculation_status,
    evidence_coverage_percentage: r.evidence_coverage_percentage,
    config_version: r.config_version,
    latest_delta: r.latest_delta,
    change_status: r.change_status,
    component_breakdown: breakdown,
    missing_evidence: context.missing_evidence || [],
    authority_note:
      "Official score comes strictly from Step 13 (S13-10) configurable readiness engine. Missing evidence is never treated as 0, and AI never alters official scores.",
  };
}

export function buildInterviewPrepGuidance(context) {
  const iv = context.components?.interview || {};
  const gaps = (context.skill_gaps?.missing_skills || []).map((s) => s.skill_name).slice(0, 3);
  return {
    official_interview_score: iv.score,
    evidence_status: iv.missing_data ? "Insufficient official interview evidence" : "Verified feedback available",
    practice_questions: [
      {
        type: "Technical",
        question: `Explain the architecture and trade-offs of one project from your profile (${context.resume_profile?.projects_count || 0} recorded).`,
        tip: "Structure your answer using Problem -> Architecture -> Bottleneck -> Measurable Result.",
      },
      {
        type: "Skill-Gap Focus",
        question: gaps.length ? `How would you apply ${gaps[0]} in a production feature?` : "Compare time/space complexity of two approaches you used in recent coding practice.",
        tip: "Be honest about what you have practiced vs what you are actively learning.",
      },
      {
        type: "HR & Communication",
        question: "Describe a technical setback during a test or project and how you resolved it.",
        tip: "Use the STAR format (Situation, Task, Action, Result) concisely within 90 seconds.",
      },
    ],
    advisory_note: "AI-generated mock interview guidance is strictly advisory and separate from official evaluator feedback and scores.",
  };
}

export function buildResumeProfileGuidance(context) {
  const rp = context.resume_profile || {};
  const alerts = [];
  if ((rp.projects_count || 0) === 0) alerts.push("Add at least 1-2 verified academic or personal projects with measurable outcomes.");
  if ((rp.internships_count || 0) === 0) alerts.push("Record any completed internships or practical training experiences.");
  if ((rp.certifications_count || 0) === 0) alerts.push("Upload verified technical certifications if completed.");
  if ((context.student?.self_declared_skills || []).length > 0 && (context.verified_skills_set || []).length === 0) {
    alerts.push("You have self-declared skills; complete Step 11/12 assessments to convert them into verified skills.");
  }

  return {
    profile_counts: rp,
    missing_profile_alerts: alerts,
    suggestions: [
      "Highlight verified skills separately from tools you are currently learning.",
      "Quantify project impact (e.g., latency reduced, test cases passed, users served) without fabricating metrics.",
      "Tailor your career objective to your target role before applying to campus drives.",
    ],
    review_required_note: "AI suggestions require your explicit review before updating your official resume or profile.",
  };
}
