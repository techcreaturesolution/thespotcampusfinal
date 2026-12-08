import mongoose from "mongoose";
import { toObjectId } from "../exam/aptitude.service.js";
import { generateCareerAssistantResponse } from "../careerAssistant/aiProvider.service.js";
import { tbl_resume_analysis, tbl_uploaded_resume } from "./resumeAnalysis.model.js";
import { FEEDBACK_ITEM_STATUSES, tbl_resume_feedback } from "./resumeFeedback.model.js";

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
  if (actor.role !== "Student") throw httpError(403, "Only authenticated students can access personal resume feedback");
  return toObjectId(actor.userId, "student_id");
}

function classifyQuality(score = 0) {
  if (score >= 85) return "Strong";
  if (score >= 70) return "Good";
  if (score >= 50) return "Developing";
  return "Needs Improvement";
}

function buildSectionFeedback(sections = {}, skillClassification = {}) {
  const verifiedSet = new Set((skillClassification.institutionally_assessed || []).map((s) => s.toLowerCase()));
  const resumeSkills = skillClassification.resume_mentioned || [];

  return {
    professional_summary: {
      present: Boolean(sections.professional_summary?.present),
      evaluation: sections.professional_summary?.present
        ? "Summary detected. Ensure it states your target role and verified strengths concisely without generic buzzwords."
        : "Missing Professional Summary. Add a 2-3 line summary tailored to your target role without inventing experience.",
    },
    education: {
      present: Boolean(sections.education?.present),
      evaluation: sections.education?.present
        ? "Education section detected. Verify degree, institution, and graduation year are consistently formatted."
        : "Education section not clearly detected. Include degree, institution, and academic timeline.",
    },
    technical_skills: {
      present: Boolean(sections.technical_skills?.present || sections.programming_languages?.present),
      evaluation:
        resumeSkills.length > 0
          ? `${resumeSkills.length} technical skills detected (${resumeSkills.filter((s) => verifiedSet.has(s.toLowerCase())).length} institutionally verified). Group into Languages, Frameworks, and Tools.`
          : "No dedicated Technical Skills section detected.",
    },
    projects: {
      present: Boolean(sections.projects?.present),
      evaluation: sections.projects?.present
        ? "Projects section detected. Ensure each project states the problem, tech stack, and your exact contribution."
        : "Projects section missing. Add 2-3 academic or personal projects with real technologies used.",
    },
    experience_internships: {
      present: Boolean(sections.internships?.present || sections.work_experience?.present),
      evaluation:
        sections.internships?.present || sections.work_experience?.present
          ? "Experience/Internship section detected. Highlight responsibilities and technical contributions."
          : "No internship or work experience detected (if none, emphasize academic projects and training).",
    },
    certifications_training: {
      present: Boolean(sections.certifications?.present || sections.training?.present),
      evaluation:
        sections.certifications?.present || sections.training?.present
          ? "Certifications/Training detected. Include issuing organization and completion dates."
          : "No certifications or training listed; include completed Step 12 training if relevant.",
    },
    achievements_extracurricular: {
      present: Boolean(sections.achievements?.present || sections.extracurricular?.present),
      evaluation:
        sections.achievements?.present || sections.extracurricular?.present
          ? "Achievements/Extracurriculars detected. Keep items specific and role-relevant."
          : "Optional: add verified hackathon, coding contest, or leadership achievements.",
    },
  };
}

function buildFeedbackItems(analysis = {}, sections = {}) {
  const items = [];
  const skillCls = analysis.skill_classification || {};
  const ats = analysis.ats_feedback || analysis.ats_analysis || {};
  const jobMatch = analysis.job_match || null;

  if (!sections.projects?.present) {
    items.push({
      item_id: "fb_missing_projects",
      title: "Add Projects Section",
      category: "Project Presentation",
      section: "Projects",
      issue: "No dedicated Projects section was detected in your resume.",
      supporting_evidence: "Projects section missing from extracted S14-02 sections.",
      why_it_matters: "Campus recruiters rely heavily on projects to evaluate practical problem-solving.",
      suggested_improvement: "Add 2-3 projects with title, problem statement, tech stack, and your contribution.",
      priority: "CRITICAL",
      action_required: true,
      status: "PENDING",
      original_text: "",
      suggested_text: "Project Title | Tech Stack: [Your Stack]\n- Built [feature] to solve [problem]; implemented [your contribution].",
      change_explanation: "Template only — fill in your actual project details without inventing metrics.",
    });
  }

  if (!sections.professional_summary?.present) {
    items.push({
      item_id: "fb_missing_summary",
      title: "Add Targeted Professional Summary",
      category: "Content Improvement",
      section: "Professional Summary",
      issue: "Professional Summary is missing.",
      supporting_evidence: "No summary/objective heading detected.",
      why_it_matters: "Helps recruiters quickly understand your target role and core skills.",
      suggested_improvement: "Write a concise 2-3 line summary aligned with your target role.",
      priority: "HIGH",
      action_required: true,
      status: "PENDING",
      original_text: "",
      suggested_text: "Final-year student skilled in [Verified Skills], seeking [Target Role] opportunities.",
      change_explanation: "Uses only your verified skills and target role.",
    });
  } else {
    const origSum = String(sections.professional_summary.source_text || "").slice(0, 400);
    items.push({
      item_id: "fb_refine_summary",
      title: "Sharpen Professional Summary",
      category: "Content Improvement",
      section: "Professional Summary",
      issue: "Review summary for role specificity and remove generic statements.",
      supporting_evidence: `Extracted summary (${sections.professional_summary.line_count} lines).`,
      why_it_matters: "Specific technical identity outperforms generic career objectives.",
      suggested_improvement: "Lead with your degree, verified technical stack, and target role.",
      priority: "MEDIUM",
      action_required: true,
      status: "PENDING",
      original_text: origSum,
      suggested_text: origSum,
      change_explanation: "Keep factual meaning; replace generic phrases with your verified skills.",
    });
  }

  const verifiedMissing = (skillCls.institutionally_assessed || []).filter(
    (s) => !(skillCls.resume_mentioned || []).some((rs) => rs.toLowerCase() === s.toLowerCase())
  );
  if (verifiedMissing.length > 0) {
    items.push({
      item_id: "fb_missing_verified_skills",
      title: "Highlight Verified Platform Skills",
      category: "Technical Skills",
      section: "Technical Skills",
      issue: `Verified skills (${verifiedMissing.slice(0, 5).join(", ")}) are not listed in your resume.`,
      supporting_evidence: "Step 11/12/13 verified skill records.",
      why_it_matters: "Highlighting verified skills improves role matching and recruiter confidence.",
      suggested_improvement: `Add ${verifiedMissing.slice(0, 5).join(", ")} to your Technical Skills section.`,
      priority: "HIGH",
      action_required: true,
      status: "PENDING",
    });
  }

  if (!ats.headings_ok) {
    items.push({
      item_id: "fb_ats_headings",
      title: "Use Standard ATS Section Headings",
      category: "ATS Compatibility",
      section: "Structure & Formatting",
      issue: "Non-standard or missing core section headings detected.",
      supporting_evidence: `Extraction quality: ${ats.extraction_quality || "MEDIUM"}`,
      why_it_matters: "ATS parsers rely on standard headings like Education, Technical Skills, and Projects.",
      suggested_improvement: "Rename custom headings to standard labels (Education, Technical Skills, Projects, Experience).",
      priority: "MEDIUM",
      action_required: true,
      status: "PENDING",
    });
  }

  if (jobMatch && (jobMatch.missing_skills || []).length > 0) {
    items.push({
      item_id: "fb_role_missing_skills",
      title: `Address Missing Skills for ${jobMatch.job_title}`,
      category: "Job Role Relevance",
      section: "Technical Skills",
      issue: `Missing role skills: ${jobMatch.missing_skills.slice(0, 5).join(", ")}.`,
      supporting_evidence: `Job-role alignment coverage: ${jobMatch.evidence_coverage}% (${jobMatch.source}).`,
      why_it_matters: "Aligning resume keywords with role requirements improves screening relevance.",
      suggested_improvement: "Only add skills you genuinely possess or complete Step 11/12 practice to build them first.",
      priority: "HIGH",
      action_required: true,
      status: "PENDING",
    });
  }

  return items;
}

export async function generateOrGetFeedbackForAnalysis(analysisId, actor, { force_refresh = false } = {}) {
  const studentId = assertStudentActor(actor);
  const aId = toObjectId(analysisId, "analysis_id");

  const analysis = await resolveQuery(tbl_resume_analysis.findById(aId));
  if (!analysis) throw httpError(404, "Resume analysis not found");
  if (String(analysis.student_id) !== String(studentId)) {
    throw httpError(403, "Forbidden: cannot access another student's resume analysis");
  }

  if (!force_refresh && isModelActive(tbl_resume_feedback, "findOne")) {
    const existing = await resolveQuery(
      tbl_resume_feedback.findOne({ analysis_id: aId, student_id: studentId }).sort({ createdAt: -1 })
    );
    if (existing) return { feedback: existing, cached: true };
  }

  const resume = await resolveQuery(tbl_uploaded_resume.findById(analysis.resume_id));
  const sections = resume?.extracted_sections || {};
  const dims = [...(analysis.dimension_scores || [])].sort((a, b) => Number(b.score || 0) - Number(a.score || 0));
  const strongest = dims.slice(0, 2).map((d) => d.dimension.replace(/_/g, " "));
  const weakest = dims.slice(-2).map((d) => d.dimension.replace(/_/g, " "));

  const sectionFeedback = buildSectionFeedback(sections, analysis.skill_classification || {});
  const feedbackItems = buildFeedbackItems(analysis, sections);

  const aiRes = await generateCareerAssistantResponse({
    message: `Summarize top 2 resume quality priorities for score ${analysis.quality_score}/100 without inventing any facts.`,
    contextSummary: {
      quality_score: analysis.quality_score,
      strongest_sections: strongest,
      weakest_sections: weakest,
    },
    topic: "RESUME_GUIDANCE",
  });

  const feedback = await tbl_resume_feedback.create({
    analysis_id: aId,
    resume_id: analysis.resume_id,
    student_id: studentId,
    resume_version: analysis.resume_version,
    idempotency_key: `${String(aId)}:v${analysis.resume_version}`,
    overall_quality_score: analysis.quality_score,
    quality_classification: classifyQuality(analysis.quality_score),
    strongest_sections: strongest,
    weakest_sections: weakest,
    section_feedback: sectionFeedback,
    feedback_items: feedbackItems,
    ats_feedback: {
      ...(analysis.ats_analysis || {}),
      what_detected: (analysis.ats_analysis?.layout_risks || []).join("; ") || "Standard layout",
      why_parsing_risk: "Complex tables, graphics, or non-standard headings can cause ATS parsers to skip text.",
    },
    job_role_feedback: analysis.job_match || null,
    verified_skills_crosscheck: analysis.skill_classification || {},
    ai_metadata: {
      provider: aiRes.provider,
      model: aiRes.model,
      fallback_used: aiRes.fallback_used,
      latency_ms: aiRes.latency_ms,
    },
  });

  return { feedback, cached: false };
}

export async function getMyFeedbackReports(actor) {
  const studentId = assertStudentActor(actor);
  const reports = await resolveQuery(
    tbl_resume_feedback.find({ student_id: studentId }).sort({ createdAt: -1 }).limit(20)
  );
  return { reports: reports || [] };
}

export async function updateFeedbackItemStatus(feedbackId, itemId, status, actor) {
  const studentId = assertStudentActor(actor);
  if (!FEEDBACK_ITEM_STATUSES.includes(status)) {
    throw httpError(400, "Invalid feedback item status");
  }
  const fId = toObjectId(feedbackId, "feedback_id");
  const fb = await tbl_resume_feedback.findById(fId);
  if (!fb) throw httpError(404, "Feedback report not found");
  if (String(fb.student_id) !== String(studentId)) {
    throw httpError(403, "Forbidden: cannot update another student's resume feedback");
  }

  const item = (fb.feedback_items || []).find((i) => i.item_id === itemId);
  if (!item) throw httpError(404, "Feedback item not found");

  item.status = status;
  item.completed_at = status === "COMPLETED" ? new Date() : null;
  await fb.save();

  return {
    feedback: fb,
    official_score_unchanged: true,
    note: "Checklist status updated. Upload an updated resume to verify whether the issue is resolved.",
  };
}

export async function compareFeedbackVersions(feedbackIdA, feedbackIdB, actor) {
  const studentId = assertStudentActor(actor);
  const idA = toObjectId(feedbackIdA, "feedbackIdA");
  const idB = toObjectId(feedbackIdB, "feedbackIdB");

  const [fbA, fbB] = await Promise.all([
    resolveQuery(tbl_resume_feedback.findById(idA)),
    resolveQuery(tbl_resume_feedback.findById(idB)),
  ]);

  if (!fbA || !fbB) throw httpError(404, "Both feedback reports are required for comparison");
  if (String(fbA.student_id) !== String(studentId) || String(fbB.student_id) !== String(studentId)) {
    throw httpError(403, "Forbidden: cannot compare another student's feedback reports");
  }

  const idsA = new Set((fbA.feedback_items || []).map((i) => i.item_id));
  const idsB = new Set((fbB.feedback_items || []).map((i) => i.item_id));

  const resolved_items = (fbA.feedback_items || []).filter((i) => !idsB.has(i.item_id)).map((i) => i.title);
  const new_issues = (fbB.feedback_items || []).filter((i) => !idsA.has(i.item_id)).map((i) => i.title);

  return {
    version_a: { id: String(fbA._id), resume_version: fbA.resume_version, score: fbA.overall_quality_score },
    version_b: { id: String(fbB._id), resume_version: fbB.resume_version, score: fbB.overall_quality_score },
    score_delta: Number((fbB.overall_quality_score - fbA.overall_quality_score).toFixed(2)),
    resolved_items,
    new_issues,
    config_note: "Comparison reflects extracted resume content changes between versions.",
  };
}
