import mongoose from "mongoose";
import tbl_student from "../student/student.model.js";
import tbl_student_skill from "../skills/studentSkill.model.js";
import tbl_paper from "../exam/paper.model.js";
import tbl_prep_testattempt from "../preparation/mocktest/testattempt.model.js";
import tbl_coding_problem, {
  tbl_coding_practice_submission,
} from "../codingProblem/codingProblem.model.js";
import tbl_interview_feedback from "../interview/interviewFeedback.model.js";
import { tbl_assignment_submission } from "../assignment/assignment.model.js";
import { toObjectId } from "../exam/aptitude.service.js";

const VIEWER_ROLES = new Set(["Admin", "TPO", "College", "Faculty"]);

export const DEFAULT_DIFFICULTY_WEIGHTS = Object.freeze({
  EASY: 1.0,
  MEDIUM: 1.3,
  HARD: 1.6,
});

export const DEFAULT_TECHNICAL_SUBCOMPONENT_WEIGHTS = Object.freeze({
  TECH_CODING: 35,
  TECH_ASSESSMENT: 25,
  TECH_PRACTICAL: 20,
  TECH_INTERVIEW: 20,
});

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

function applyAttemptRule(scores = [], rule = "BEST") {
  const valid = scores.filter((s) => Number.isFinite(s)).map((s) => Math.min(100, Math.max(0, s)));
  if (valid.length === 0) return null;
  if (rule === "LATEST") return Number(valid[valid.length - 1].toFixed(2));
  if (rule === "AVERAGE") return Number((valid.reduce((a, b) => a + b, 0) / valid.length).toFixed(2));
  return Number(Math.max(...valid).toFixed(2));
}

function isEvaluatedCodingSubmission(sub) {
  if (!sub) return false;
  if (sub.mode === "RUN_SAMPLE") return false;
  if (sub.evaluation_status && sub.evaluation_status !== "EVALUATED") return false;
  if (["CANCELLED", "EVALUATION_FAILED", "QUEUED", "PROCESSING"].includes(sub.submission_status)) return false;
  return true;
}

function computeSubmissionPercentage(sub) {
  const failedStatuses = new Set(["COMPILATION_ERROR", "RUNTIME_ERROR", "TIME_LIMIT_EXCEEDED", "MEMORY_LIMIT_EXCEEDED"]);
  if (failedStatuses.has(sub.submission_status)) return 0;
  if (sub.submission_status === "ACCEPTED" || sub.verdict === "ACCEPTED") {
    if (sub.max_score > 0 && sub.score !== undefined) {
      return Math.min(100, Math.max(0, (Number(sub.score) / Number(sub.max_score)) * 100));
    }
    return 100;
  }
  if (sub.total_test_cases > 0) {
    return Math.min(100, Math.max(0, (Number(sub.passed_test_cases || 0) / Number(sub.total_test_cases)) * 100));
  }
  if (sub.max_score > 0 && sub.score !== undefined) {
    return Math.min(100, Math.max(0, (Number(sub.score) / Number(sub.max_score)) * 100));
  }
  if (sub.score !== undefined && sub.score !== null) {
    return Math.min(100, Math.max(0, Number(sub.score)));
  }
  return 0;
}

export function calculateCodingTechnicalPerformance(
  submissions = [],
  problemsById = {},
  { attemptRule = "BEST", difficultyWeights = DEFAULT_DIFFICULTY_WEIGHTS } = {},
) {
  const validSubs = (submissions || []).filter(isEvaluatedCodingSubmission);
  if (validSubs.length === 0) {
    return {
      score: null,
      evaluated_problems: 0,
      accepted_problems: 0,
      total_submissions: 0,
      difficulty_breakdown: { EASY: 0, MEDIUM: 0, HARD: 0 },
      missing_data: true,
    };
  }

  const byProblem = new Map();
  for (const sub of validSubs) {
    const pid = String(sub.problem_id?._id || sub.problem_id || sub._id);
    if (!byProblem.has(pid)) byProblem.set(pid, []);
    byProblem.get(pid).push({
      pct: computeSubmissionPercentage(sub),
      accepted: sub.submission_status === "ACCEPTED" || sub.verdict === "ACCEPTED",
      problem: typeof sub.problem_id === "object" && sub.problem_id?.difficulty ? sub.problem_id : problemsById[pid] || null,
    });
  }

  let weightedSum = 0;
  let totalWeight = 0;
  let acceptedProblems = 0;
  const diffCounts = { EASY: 0, MEDIUM: 0, HARD: 0 };

  for (const entries of byProblem.values()) {
    const scores = entries.map((e) => e.pct);
    const aggScore = applyAttemptRule(scores, attemptRule);
    if (aggScore === null) continue;
    if (entries.some((e) => e.accepted)) acceptedProblems += 1;

    const diff = String(entries[0]?.problem?.difficulty || "MEDIUM").toUpperCase();
    if (diffCounts[diff] !== undefined) diffCounts[diff] += 1;
    const dWeight = Number(difficultyWeights[diff] ?? 1.0);
    weightedSum += aggScore * dWeight;
    totalWeight += dWeight;
  }

  const finalScore = totalWeight > 0 ? Number(Math.min(100, Math.max(0, weightedSum / totalWeight)).toFixed(2)) : null;

  return {
    score: finalScore,
    evaluated_problems: byProblem.size,
    accepted_problems: acceptedProblems,
    total_submissions: validSubs.length,
    difficulty_breakdown: diffCounts,
    missing_data: finalScore === null,
  };
}

export function calculateLanguageProficiency(submissions = [], studentSkills = []) {
  const validSubs = (submissions || []).filter(isEvaluatedCodingSubmission);
  const byLang = new Map();

  for (const sub of validSubs) {
    const lang = String(sub.language || "unknown").toLowerCase();
    if (!byLang.has(lang)) byLang.set(lang, { submissions: 0, accepted: 0, scores: [] });
    const entry = byLang.get(lang);
    entry.submissions += 1;
    if (sub.submission_status === "ACCEPTED" || sub.verdict === "ACCEPTED") entry.accepted += 1;
    entry.scores.push(computeSubmissionPercentage(sub));
  }

  const verifiedLanguages = [];
  for (const [language, info] of byLang.entries()) {
    const avg = info.scores.length
      ? Number((info.scores.reduce((a, b) => a + b, 0) / info.scores.length).toFixed(2))
      : 0;
    verifiedLanguages.push({
      language,
      verified_score: avg,
      submissions: info.submissions,
      accepted: info.accepted,
      proficiency_level: avg >= 80 ? "ADVANCED" : avg >= 55 ? "INTERMEDIATE" : "BEGINNER",
      verified: true,
    });
  }

  const selfDeclaredSkills = (studentSkills || [])
    .filter((s) => !s.is_deleted)
    .map((s) => ({
      skill_name: s.skill_id?.skill_name || s.skill_id?.name || String(s.skill_id || "Skill"),
      proficiency: s.proficiency || "INTERMEDIATE",
      years_of_experience: s.years_of_experience ?? null,
      verified: false,
    }));

  return { verified_languages: verifiedLanguages, self_declared_skills: selfDeclaredSkills };
}

export function calculateTechnicalAssessmentScore(papers = [], prepAttempts = [], attemptRule = "BEST") {
  const byExam = new Map();
  for (const p of papers || []) {
    if (p.evaluation_status && p.evaluation_status !== "evaluated") continue;
    if (p.percentage === undefined || p.percentage === null) continue;
    const eid = String(p.exam_id || p._id);
    if (!byExam.has(eid)) byExam.set(eid, []);
    byExam.get(eid).push(Number(p.percentage));
  }
  for (const a of prepAttempts || []) {
    if (a.status === "CANCELLED") continue;
    const pct =
      a.percentage !== undefined && a.percentage !== null
        ? Number(a.percentage)
        : a.total_marks
          ? (Number(a.score || 0) / Number(a.total_marks)) * 100
          : null;
    if (pct === null || !Number.isFinite(pct)) continue;
    const tid = String(a.test_id || a._id);
    if (!byExam.has(tid)) byExam.set(tid, []);
    byExam.get(tid).push(pct);
  }

  const examScores = [];
  for (const vals of byExam.values()) {
    const agg = applyAttemptRule(vals, attemptRule);
    if (agg !== null) examScores.push(agg);
  }
  if (examScores.length === 0) {
    return { score: null, assessment_count: 0, missing_data: true };
  }
  const avg = Number((examScores.reduce((a, b) => a + b, 0) / examScores.length).toFixed(2));
  return { score: avg, assessment_count: examScores.length, missing_data: false };
}

export function calculatePracticalTechnicalScore(assignSubs = []) {
  const evaluated = (assignSubs || []).filter(
    (s) => s.marks_obtained !== null && s.marks_obtained !== undefined && s.status !== "CANCELLED",
  );
  if (evaluated.length === 0) {
    return { score: null, assignment_count: 0, missing_data: true };
  }
  const scores = evaluated.map((s) => Math.min(100, Math.max(0, Number(s.marks_obtained))));
  const avg = Number((scores.reduce((a, b) => a + b, 0) / scores.length).toFixed(2));
  return { score: avg, assignment_count: scores.length, missing_data: false };
}

export function calculateTechnicalInterviewScore(interviewFeedbacks = []) {
  const scores = (interviewFeedbacks || [])
    .map((f) => {
      if (f.technical_score !== undefined && f.technical_score !== null) return Number(f.technical_score);
      if (f.technical_rating !== undefined && f.technical_rating !== null) return Number(f.technical_rating) * 20;
      return null;
    })
    .filter((v) => v !== null && Number.isFinite(v))
    .map((v) => Math.min(100, Math.max(0, v)));

  if (scores.length === 0) {
    return { score: null, interview_count: 0, missing_data: true };
  }
  const avg = Number((scores.reduce((a, b) => a + b, 0) / scores.length).toFixed(2));
  return { score: avg, interview_count: scores.length, missing_data: false };
}

export async function evaluateTechnicalSkills(studentId, options = {}) {
  const sId = toObjectId(studentId, "student_id");
  const [student, codingSubs, papers, prepAttempts, assignSubs, interviewFeedbacks, studentSkills] =
    await Promise.all([
      options.student
        ? options.student
        : isModelActive(tbl_student, "findById")
          ? resolveQuery(tbl_student.findById(sId))
          : null,
      options.codingSubs
        ? options.codingSubs
        : isModelActive(tbl_coding_practice_submission, "find")
          ? resolveQuery(tbl_coding_practice_submission.find({ student_id: sId }).sort({ createdAt: 1 }))
          : [],
      options.papers
        ? options.papers
        : isModelActive(tbl_paper, "find")
          ? resolveQuery(tbl_paper.find({ student_id: sId, evaluation_status: "evaluated" }).sort({ createdAt: 1 }))
          : [],
      options.prepAttempts
        ? options.prepAttempts
        : isModelActive(tbl_prep_testattempt, "find")
          ? resolveQuery(tbl_prep_testattempt.find({ student_id: sId }).sort({ createdAt: 1 }))
          : [],
      options.assignSubs
        ? options.assignSubs
        : isModelActive(tbl_assignment_submission, "find")
          ? resolveQuery(tbl_assignment_submission.find({ student_id: sId, marks_obtained: { $ne: null } }))
          : [],
      options.interviewFeedbacks
        ? options.interviewFeedbacks
        : isModelActive(tbl_interview_feedback, "find")
          ? resolveQuery(tbl_interview_feedback.find({ student_id: sId }).sort({ createdAt: 1 }))
          : [],
      options.studentSkills
        ? options.studentSkills
        : isModelActive(tbl_student_skill, "find")
          ? resolveQuery(tbl_student_skill.find({ student_id: sId, is_deleted: false }).populate("skill_id", "skill_name name"))
          : [],
    ]);

  let problemsById = options.problemsById || {};
  if (Object.keys(problemsById).length === 0 && (codingSubs || []).length > 0 && isModelActive(tbl_coding_problem, "find")) {
    const pids = [...new Set(codingSubs.map((s) => s.problem_id).filter(Boolean))];
    if (pids.length > 0) {
      const probs = await resolveQuery(tbl_coding_problem.find({ _id: { $in: pids } }).select("difficulty tags title"));
      problemsById = Object.fromEntries((probs || []).map((p) => [String(p._id), p]));
    }
  }

  const codingSummary = calculateCodingTechnicalPerformance(codingSubs, problemsById, {
    attemptRule: options.attemptRule || "BEST",
    difficultyWeights: options.difficultyWeights || DEFAULT_DIFFICULTY_WEIGHTS,
  });
  const langProf = calculateLanguageProficiency(codingSubs, studentSkills);
  const assessmentSummary = calculateTechnicalAssessmentScore(papers, prepAttempts, options.attemptRule || "BEST");
  const practicalSummary = calculatePracticalTechnicalScore(assignSubs);
  const interviewSummary = calculateTechnicalInterviewScore(interviewFeedbacks);

  const weights = options.weights || DEFAULT_TECHNICAL_SUBCOMPONENT_WEIGHTS;
  const subcomponents = [
    { key: "TECH_CODING", name: "Coding & Problem Solving", weight: Number(weights.TECH_CODING ?? 35), score: codingSummary.score, missing_data: codingSummary.missing_data },
    { key: "TECH_ASSESSMENT", name: "Technical Assessments", weight: Number(weights.TECH_ASSESSMENT ?? 25), score: assessmentSummary.score, missing_data: assessmentSummary.missing_data },
    { key: "TECH_PRACTICAL", name: "Practical Assignments", weight: Number(weights.TECH_PRACTICAL ?? 20), score: practicalSummary.score, missing_data: practicalSummary.missing_data },
    { key: "TECH_INTERVIEW", name: "Technical Interviews", weight: Number(weights.TECH_INTERVIEW ?? 20), score: interviewSummary.score, missing_data: interviewSummary.missing_data },
  ];

  const available = subcomponents.filter((s) => s.score !== null && !s.missing_data && s.weight > 0);
  const totalW = available.reduce((sum, s) => sum + s.weight, 0);
  const overallTechnicalScore =
    totalW > 0
      ? Number((available.reduce((sum, s) => sum + s.score * s.weight, 0) / totalW).toFixed(2))
      : null;

  const coveragePct = Number(((available.length / subcomponents.length) * 100).toFixed(2));

  return {
    student_id: sId,
    institute_id: student?.institute_id || student?.college_id || options.instituteId || null,
    overall_technical_score: overallTechnicalScore,
    evidence_coverage_percentage: coveragePct,
    subcomponent_breakdown: subcomponents,
    coding_summary: codingSummary,
    language_proficiency: langProf.verified_languages,
    self_declared_skills: langProf.self_declared_skills,
    assessment_summary: assessmentSummary,
    practical_summary: practicalSummary,
    interview_summary: interviewSummary,
    last_calculated_at: new Date(),
  };
}

export async function getTechnicalReadinessProfile(studentId, actor = {}) {
  if (!actor || !actor.role) throw httpError(401, "Authentication required");
  const targetId = actor.role === "Student" ? actor.userId : studentId;
  if (actor.role === "Student" && studentId && String(studentId) !== String(actor.userId)) {
    throw httpError(403, "Students can only view their own technical readiness score");
  }
  if (actor.role !== "Student" && !VIEWER_ROLES.has(actor.role)) {
    throw httpError(403, "Unauthorized technical readiness access");
  }
  return evaluateTechnicalSkills(targetId, { instituteId: actor.instituteId || actor.collegeId || null });
}
