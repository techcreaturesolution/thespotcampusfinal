import mongoose from "mongoose";
import tbl_exam from "./exam.model.js";
import tbl_paper from "./paper.model.js";
import PlacementDrive from "../placementDrive/placementDrive.model.js";
import tbl_application from "../application/application.model.js";
import tbl_application_status_history from "../application/applicationStatusHistory.model.js";
import tbl_student from "../student/student.model.js";
import tbl_coding_problem, {
  tbl_coding_practice_submission,
  tbl_coding_problem_test_case,
} from "../codingProblem/codingProblem.model.js";
import { dispatchApplicationNotification } from "../notifications/notification.service.js";
import {
  APTITUDE_LIFECYCLE_STATUS,
  APTITUDE_RESULT_VISIBILITY,
  APTITUDE_SUBMISSION_REASONS,
  CODING_VERDICTS,
  EXAM_STATUS,
} from "../../utils/constants.js";
import {
  BadRequestError,
  ConflictError,
  NotFoundError,
  UnauthorizedError,
} from "../../errors/customErrors.js";
import {
  authorizeAptitudeManager,
  toObjectId,
  validateAptitudeConfigPayload,
  verifyStudentEligibilityForExam,
  writeAptitudeAudit,
} from "./aptitude.service.js";
import {
  executeAndEvaluateTestCases,
  validateCodingLanguage,
  validateSourceCode,
} from "./codeExecution.service.js";

function validateCodingExtraConfig(payload = {}) {
  const allowedLanguages = Array.isArray(payload.allowed_languages) && payload.allowed_languages.length > 0
    ? payload.allowed_languages.map((l) => validateCodingLanguage(l))
    : ["python", "javascript", "cpp", "java", "c"];

  const perProblemLimit = Number(payload.submission_limit_per_problem ?? 10);
  if (!Number.isInteger(perProblemLimit) || perProblemLimit < 1 || perProblemLimit > 100) {
    throw new BadRequestError("submission_limit_per_problem must be between 1 and 100");
  }

  const globalLimit = Number(payload.global_submission_limit ?? 50);
  if (!Number.isInteger(globalLimit) || globalLimit < 1 || globalLimit > 500) {
    throw new BadRequestError("global_submission_limit must be between 1 and 500");
  }

  return {
    allowed_languages: [...new Set(allowedLanguages)],
    submission_limit_per_problem: perProblemLimit,
    global_submission_limit: globalLimit,
  };
}

function validateProblemPayload(input = {}, allowedRoundLanguages = []) {
  const title = typeof input.title === "string" ? input.title.trim() : "";
  if (!title || title.length > 200) {
    throw new BadRequestError("Problem title must be between 1 and 200 characters");
  }
  const statement = typeof input.statement === "string" ? input.statement.trim() : "";
  if (!statement) {
    throw new BadRequestError("Problem statement is required");
  }
  const marks = Number(input.marks ?? 10);
  if (!Number.isFinite(marks) || marks <= 0) {
    throw new BadRequestError("Problem marks must be greater than 0");
  }
  const timeLimitMs = Number(input.time_limit_ms ?? 2000);
  if (!Number.isFinite(timeLimitMs) || timeLimitMs < 100 || timeLimitMs > 15000) {
    throw new BadRequestError("time_limit_ms must be between 100 and 15000");
  }
  const memoryLimitKb = Number(input.memory_limit_kb ?? 262144);
  if (!Number.isFinite(memoryLimitKb) || memoryLimitKb < 16384 || memoryLimitKb > 1048576) {
    throw new BadRequestError("memory_limit_kb must be between 16384 and 1048576");
  }

  const supportedLanguages = Array.isArray(input.supported_languages) && input.supported_languages.length > 0
    ? input.supported_languages.map((l) => validateCodingLanguage(l, allowedRoundLanguages))
    : allowedRoundLanguages;

  const testCases = (Array.isArray(input.test_cases) ? input.test_cases : []).map((tc) => {
    if (tc?.expected_output === undefined || tc?.expected_output === null || String(tc.expected_output) === "") {
      throw new BadRequestError("Each test case must include expected_output");
    }
    const weight = Number(tc.weight ?? 1);
    if (!Number.isFinite(weight) || weight < 0) {
      throw new BadRequestError("Test case weight cannot be negative");
    }
    return {
      input: String(tc.input || ""),
      expected_output: String(tc.expected_output),
      is_sample: Boolean(tc.is_sample),
      weight,
      is_active: tc.is_active !== undefined ? Boolean(tc.is_active) : true,
    };
  });

  return {
    title,
    statement,
    input_format: typeof input.input_format === "string" ? input.input_format.trim() : "",
    output_format: typeof input.output_format === "string" ? input.output_format.trim() : "",
    constraints: typeof input.constraints === "string" ? input.constraints.trim() : "",
    examples: Array.isArray(input.examples) ? input.examples : [],
    difficulty: ["easy", "medium", "hard"].includes(String(input.difficulty || "medium").toLowerCase())
      ? String(input.difficulty || "medium").toLowerCase()
      : "medium",
    marks,
    time_limit_ms: Math.round(timeLimitMs),
    memory_limit_kb: Math.round(memoryLimitKb),
    supported_languages: supportedLanguages,
    tags: Array.isArray(input.tags) ? input.tags.map(String) : [],
    is_active: input.is_active !== undefined ? Boolean(input.is_active) : true,
    test_cases: testCases,
  };
}

function recalculateCodingTotals(exam) {
  const activeProblems = (exam.problems || []).filter((p) => p.is_active !== false);
  const totalMarks = activeProblems.reduce((sum, p) => sum + Number(p.marks ?? 10), 0);
  exam.noOfQuestion = activeProblems.length;
  exam.total_marks = Math.round(totalMarks * 100) / 100;
  if (exam.passing_marks > exam.total_marks && exam.total_marks > 0) {
    throw new BadRequestError("passing_marks cannot exceed total problem marks");
  }
}

export async function createOrConfigureCodingRound(payload = {}, actor) {
  const baseConfig = validateAptitudeConfigPayload(
    { ...payload, subject: payload.subject || "Coding", assessment_kind: "CODING" },
    { partial: false },
  );
  const codingConfig = validateCodingExtraConfig(payload);

  let resolvedInstituteId = actor.instituteId ? toObjectId(actor.instituteId, "instituteId") : null;
  let companyId = payload.company_id ? toObjectId(payload.company_id, "companyId") : null;
  let drive = null;

  if (payload.placement_drive_id) {
    const driveId = toObjectId(payload.placement_drive_id, "placement_drive_id");
    drive = await PlacementDrive.findOne({ _id: driveId, is_deleted: { $ne: true } }).lean();
    if (!drive) throw new NotFoundError("Placement drive not found");
    authorizeAptitudeManager(drive, actor);
    resolvedInstituteId = drive.institute_id || resolvedInstituteId;
    companyId = drive.company_id || companyId;
  } else {
    authorizeAptitudeManager({ institute_id: resolvedInstituteId, company_id: companyId }, actor);
  }

  const exam = await tbl_exam.create({
    institute_id: resolvedInstituteId,
    company_id: companyId,
    job_id: payload.job_id ? toObjectId(payload.job_id, "job_id") : null,
    placement_drive_id: drive ? drive._id : null,
    stage_id: payload.stage_id ? toObjectId(payload.stage_id, "stage_id") : null,
    round_id: payload.round_id ? toObjectId(payload.round_id, "round_id") : null,
    is_aptitude_round: false,
    assessment_kind: "CODING",
    created_by: actor.userId ? toObjectId(actor.userId, "actorId") : null,
    ...baseConfig,
    ...codingConfig,
    noOfQuestion: 0,
    problems: [],
    status: EXAM_STATUS.DRAFT,
    lifecycle_status: APTITUDE_LIFECYCLE_STATUS.CONFIGURED,
  });

  await writeAptitudeAudit({
    actor,
    targetId: exam._id,
    instituteId: resolvedInstituteId,
    companyId,
    action: "CODING_ROUND_CREATED",
    changedFields: ["title", "allowed_languages", "submission_limit_per_problem"],
  });

  return exam;
}

export async function addCodingProblem(examId, problemPayload = {}, actor) {
  const exam = await tbl_exam.findById(toObjectId(examId, "examId"));
  if (!exam) throw new NotFoundError("Coding test not found");
  authorizeAptitudeManager(exam, actor);

  if (
    [
      APTITUDE_LIFECYCLE_STATUS.OPEN,
      APTITUDE_LIFECYCLE_STATUS.IN_PROGRESS,
      APTITUDE_LIFECYCLE_STATUS.ENDED,
    ].includes(exam.lifecycle_status)
  ) {
    throw new ConflictError("Cannot modify coding problems after assessment has commenced");
  }

  const cleanProblem = validateProblemPayload(problemPayload, exam.allowed_languages || []);
  const nextOrder = (exam.problems?.length || 0) + 1;
  exam.problems.push({ ...cleanProblem, order: nextOrder });
  recalculateCodingTotals(exam);
  exam.exam_version = (exam.exam_version || 1) + 1;
  await exam.save();

  await writeAptitudeAudit({
    actor,
    targetId: exam._id,
    instituteId: exam.institute_id,
    companyId: exam.company_id,
    action: "CODING_PROBLEM_ADDED",
    changedFields: ["problems", "total_marks"],
    metadata: { title: cleanProblem.title },
  });

  return exam;
}

export async function addProblemTestCase(examId, problemId, testCasePayload = {}, actor) {
  const exam = await tbl_exam.findById(toObjectId(examId, "examId"));
  if (!exam) throw new NotFoundError("Coding test not found");
  authorizeAptitudeManager(exam, actor);

  const problem = (exam.problems || []).find((p) => String(p._id) === String(problemId));
  if (!problem) throw new NotFoundError("Coding problem not found");

  if (testCasePayload?.expected_output === undefined || String(testCasePayload.expected_output) === "") {
    throw new BadRequestError("expected_output is required");
  }
  problem.test_cases.push({
    input: String(testCasePayload.input || ""),
    expected_output: String(testCasePayload.expected_output),
    is_sample: Boolean(testCasePayload.is_sample),
    weight: Number(testCasePayload.weight ?? 1),
    is_active: testCasePayload.is_active !== undefined ? Boolean(testCasePayload.is_active) : true,
  });
  exam.exam_version = (exam.exam_version || 1) + 1;
  await exam.save();

  await writeAptitudeAudit({
    actor,
    targetId: exam._id,
    instituteId: exam.institute_id,
    companyId: exam.company_id,
    action: "CODING_TESTCASE_ADDED",
    changedFields: ["problems"],
    metadata: { problem_id: String(problemId), is_sample: Boolean(testCasePayload.is_sample) },
  });

  return exam;
}

export async function transitionCodingLifecycle(examId, { action, window_start_at, window_end_at } = {}, actor) {
  const exam = await tbl_exam.findById(toObjectId(examId, "examId"));
  if (!exam) throw new NotFoundError("Coding test not found");
  authorizeAptitudeManager(exam, actor);

  const activeProblems = (exam.problems || []).filter((p) => p.is_active !== false);
  const normalizedAction = String(action || "").toLowerCase();

  if (normalizedAction === "schedule") {
    if (activeProblems.length === 0) throw new BadRequestError("Cannot schedule coding round with zero problems");
    const start = window_start_at ? new Date(window_start_at) : exam.window_start_at;
    const end = window_end_at ? new Date(window_end_at) : exam.window_end_at;
    if (!start || !end || end <= start) throw new BadRequestError("Valid schedule window is required");
    exam.window_start_at = start;
    exam.window_end_at = end;
    exam.lifecycle_status = APTITUDE_LIFECYCLE_STATUS.SCHEDULED;
    exam.status = EXAM_STATUS.PUBLISHED;
  } else if (normalizedAction === "open") {
    if (activeProblems.length === 0) throw new BadRequestError("Cannot open coding round with zero problems");
    exam.lifecycle_status = APTITUDE_LIFECYCLE_STATUS.OPEN;
    exam.status = EXAM_STATUS.PUBLISHED;
    if (!exam.window_start_at) exam.window_start_at = new Date();
  } else if (normalizedAction === "close") {
    exam.lifecycle_status = APTITUDE_LIFECYCLE_STATUS.SUBMITTED;
    exam.status = EXAM_STATUS.CLOSED;
  } else if (normalizedAction === "cancel") {
    exam.lifecycle_status = APTITUDE_LIFECYCLE_STATUS.CANCELLED;
    exam.status = EXAM_STATUS.CLOSED;
  } else {
    throw new BadRequestError(`Unsupported lifecycle action '${action}'`);
  }

  exam.exam_version = (exam.exam_version || 1) + 1;
  await exam.save();

  await writeAptitudeAudit({
    actor,
    targetId: exam._id,
    instituteId: exam.institute_id,
    companyId: exam.company_id,
    action: `CODING_${normalizedAction.toUpperCase()}`,
    changedFields: ["lifecycle_status", "status"],
  });

  return exam;
}

function sanitizeProblemsForStudent(problems = []) {
  return problems
    .filter((p) => p.is_active !== false)
    .sort((a, b) => (a.order || 0) - (b.order || 0))
    .map((p) => ({
      _id: p._id,
      title: p.title,
      statement: p.statement,
      input_format: p.input_format,
      output_format: p.output_format,
      constraints: p.constraints,
      examples: p.examples || [],
      difficulty: p.difficulty,
      marks: p.marks,
      time_limit_ms: p.time_limit_ms,
      memory_limit_kb: p.memory_limit_kb,
      supported_languages: p.supported_languages,
      order: p.order,
      // Strictly ONLY sample test cases; hidden test cases NEVER exposed!
      sample_test_cases: (p.test_cases || [])
        .filter((tc) => tc.is_active !== false && tc.is_sample === true)
        .map((tc) => ({
          _id: tc._id,
          input: tc.input,
          expected_output: tc.expected_output,
        })),
    }));
}

export async function getStudentCodingOverview(examId, { applicationId } = {}, actor) {
  const exam = await tbl_exam.findById(toObjectId(examId, "examId")).lean();
  if (!exam) throw new NotFoundError("Coding test not found");
  await verifyStudentEligibilityForExam(exam, actor.userId, applicationId, actor);

  const attempts = await tbl_paper
    .find({ exam_id: String(exam._id), student_id: toObjectId(actor.userId, "studentId") })
    .sort({ attempt_number: -1 })
    .lean();

  const canShowResult = (attempt) => {
    if (!attempt || attempt.evaluation_status !== "evaluated") return false;
    if (exam.result_visibility === APTITUDE_RESULT_VISIBILITY.IMMEDIATE) return true;
    if (exam.result_visibility === APTITUDE_RESULT_VISIBILITY.PUBLISHED_ONLY) {
      return Boolean(attempt.result_published || exam.lifecycle_status === APTITUDE_LIFECYCLE_STATUS.RESULT_PUBLISHED);
    }
    if (exam.result_visibility === APTITUDE_RESULT_VISIBILITY.AFTER_CLOSE) {
      return exam.window_end_at ? new Date() > new Date(exam.window_end_at) : false;
    }
    return false;
  };

  return {
    exam: {
      _id: exam._id,
      title: exam.title,
      instructions: exam.instructions,
      duration_minutes: exam.timeLimit,
      total_marks: exam.total_marks,
      allowed_languages: exam.allowed_languages,
      submission_limit_per_problem: exam.submission_limit_per_problem,
      global_submission_limit: exam.global_submission_limit,
      max_attempts: exam.max_attempts,
      window_start_at: exam.window_start_at,
      window_end_at: exam.window_end_at,
      lifecycle_status: exam.lifecycle_status,
      problems: sanitizeProblemsForStudent(exam.problems),
    },
    attempts: attempts.map((a) => ({
      _id: a._id,
      attempt_number: a.attempt_number,
      status: a.status,
      expires_at: a.expires_at,
      problems_attempted: a.problems_attempted || 0,
      problems_solved: a.problems_solved || 0,
      result: canShowResult(a)
        ? {
            score: a.final_score ?? a.score,
            max_score: a.max_score,
            percentage: a.percentage,
            passed: a.passed,
          }
        : null,
    })),
  };
}

export async function startCodingAttempt(examId, { applicationId } = {}, actor) {
  const exam = await tbl_exam.findById(toObjectId(examId, "examId")).lean();
  if (!exam) throw new NotFoundError("Coding test not found");
  await verifyStudentEligibilityForExam(exam, actor.userId, applicationId, actor);

  if (
    exam.lifecycle_status === APTITUDE_LIFECYCLE_STATUS.CANCELLED ||
    exam.lifecycle_status === APTITUDE_LIFECYCLE_STATUS.EXPIRED
  ) {
    throw new BadRequestError(`Coding round is ${exam.lifecycle_status.toLowerCase()} and cannot be started`);
  }
  if (
    exam.lifecycle_status !== APTITUDE_LIFECYCLE_STATUS.OPEN &&
    exam.lifecycle_status !== APTITUDE_LIFECYCLE_STATUS.IN_PROGRESS &&
    exam.lifecycle_status !== APTITUDE_LIFECYCLE_STATUS.SCHEDULED
  ) {
    throw new BadRequestError("Coding round is not open for attempts");
  }

  const now = new Date();
  if (exam.window_start_at && now < new Date(exam.window_start_at)) {
    throw new BadRequestError("Coding round has not opened yet");
  }
  if (exam.window_end_at && now > new Date(exam.window_end_at)) {
    throw new BadRequestError("Coding round window has expired");
  }

  const studentObjectId = toObjectId(actor.userId, "studentId");
  if (
    Array.isArray(exam.assigned_candidate_ids) &&
    exam.assigned_candidate_ids.length > 0 &&
    !exam.assigned_candidate_ids.some((id) => String(id) === String(studentObjectId))
  ) {
    throw new UnauthorizedError("You are not assigned to this recruitment coding round");
  }
  const existingAttempts = await tbl_paper
    .find({ exam_id: String(exam._id), student_id: studentObjectId })
    .sort({ attempt_number: -1 })
    .lean();

  if (existingAttempts.some((a) => a.status === "in_progress")) {
    throw new ConflictError("An active coding attempt is already in progress");
  }
  const maxAttempts = Number(exam.max_attempts || 1);
  if (existingAttempts.length >= maxAttempts) {
    throw new BadRequestError(`Maximum attempt limit (${maxAttempts}) reached`);
  }

  const safeProblems = sanitizeProblemsForStudent(exam.problems);
  if (safeProblems.length === 0) {
    throw new BadRequestError("No active problems configured for this coding round");
  }

  const durationMs = Number(exam.timeLimit || 60) * 60 * 1000;
  let expiresAt = new Date(now.getTime() + durationMs);
  if (exam.window_end_at && new Date(exam.window_end_at) < expiresAt) {
    expiresAt = new Date(exam.window_end_at);
  }

  const attempt = await tbl_paper.create({
    institute_id: exam.institute_id || null,
    exam_id: String(exam._id),
    student_id: studentObjectId,
    placement_drive_id: exam.placement_drive_id || null,
    application_id: applicationId ? toObjectId(applicationId, "application_id") : null,
    stage_id: exam.stage_id || null,
    round_id: exam.round_id || null,
    attempt_number: existingAttempts.length + 1,
    expires_at: expiresAt,
    status: "in_progress",
    evaluation_status: "pending",
    code_drafts: [],
    coding_submissions: [],
    proctoring: { startedAt: now },
  });

  await writeAptitudeAudit({
    actor,
    targetId: attempt._id,
    targetModel: "tbl_paper",
    instituteId: exam.institute_id,
    companyId: exam.company_id,
    action: "CODING_ATTEMPT_STARTED",
    metadata: { exam_id: String(exam._id), attempt_number: attempt.attempt_number },
  });

  return {
    attempt_id: String(attempt._id),
    attempt_number: attempt.attempt_number,
    started_at: now,
    expires_at: expiresAt,
    problems: safeProblems,
  };
}

export async function saveCodingDraft(attemptId, { problem_id, language, source_code } = {}, actor) {
  const attempt = await tbl_paper.findById(toObjectId(attemptId, "attemptId"));
  if (!attempt) throw new NotFoundError("Attempt not found");
  if (!actor || actor.role !== "Student" || String(attempt.student_id) !== String(actor.userId)) {
    throw new UnauthorizedError("Not authorized to modify this attempt");
  }
  if (attempt.status !== "in_progress") {
    throw new ConflictError("Submitted attempt cannot be modified");
  }
  if (attempt.expires_at && new Date() > new Date(attempt.expires_at)) {
    throw new BadRequestError("Attempt time has expired");
  }

  const exam = await tbl_exam.findById(attempt.exam_id).lean();
  if (!exam) throw new NotFoundError("Coding test not found");
  const problem = (exam.problems || []).find((p) => p.is_active !== false && String(p._id) === String(problem_id));
  if (!problem) throw new BadRequestError("Invalid problem_id for this coding round");

  const validLang = validateCodingLanguage(language, problem.supported_languages || exam.allowed_languages || []);
  const drafts = Array.isArray(attempt.code_drafts) ? [...attempt.code_drafts] : [];
  const idx = drafts.findIndex((d) => String(d.problem_id) === String(problem_id) && d.language === validLang);
  const entry = { problem_id: String(problem_id), language: validLang, source_code: String(source_code || ""), updated_at: new Date() };
  if (idx >= 0) drafts[idx] = entry;
  else drafts.push(entry);

  attempt.code_drafts = drafts;
  await attempt.save();
  return { saved: true, problem_id: String(problem_id), language: validLang };
}

export async function runSampleTests(attemptId, { problem_id, language, source_code } = {}, actor) {
  const attempt = await tbl_paper.findById(toObjectId(attemptId, "attemptId")).lean();
  if (!attempt) throw new NotFoundError("Attempt not found");
  if (!actor || actor.role !== "Student" || String(attempt.student_id) !== String(actor.userId)) {
    throw new UnauthorizedError("Not authorized");
  }
  if (attempt.status !== "in_progress") throw new ConflictError("Attempt is not active");
  if (attempt.expires_at && new Date() > new Date(attempt.expires_at)) {
    throw new BadRequestError("Attempt time has expired");
  }

  const exam = await tbl_exam.findById(attempt.exam_id).lean();
  if (!exam) throw new NotFoundError("Coding test not found");
  const problem = (exam.problems || []).find((p) => p.is_active !== false && String(p._id) === String(problem_id));
  if (!problem) throw new BadRequestError("Invalid problem_id");

  const sampleCases = (problem.test_cases || []).filter((tc) => tc.is_active !== false && tc.is_sample === true);
  return executeAndEvaluateTestCases({
    language,
    sourceCode: source_code,
    problem: { ...problem, supported_languages: problem.supported_languages?.length ? problem.supported_languages : exam.allowed_languages },
    testCases: sampleCases,
    includeSampleDetails: true,
  });
}

export async function submitCodingSolution(attemptId, { problem_id, language, source_code } = {}, actor) {
  const attempt = await tbl_paper.findById(toObjectId(attemptId, "attemptId"));
  if (!attempt) throw new NotFoundError("Attempt not found");
  if (!actor || actor.role !== "Student" || String(attempt.student_id) !== String(actor.userId)) {
    throw new UnauthorizedError("Not authorized to submit to this attempt");
  }
  if (attempt.status !== "in_progress") {
    throw new ConflictError("Submitted attempt cannot accept new code submissions");
  }
  if (attempt.expires_at && new Date() > new Date(attempt.expires_at)) {
    await finalizeCodingAttempt(attemptId, { submission_reason: APTITUDE_SUBMISSION_REASONS.TIMEOUT }, actor);
    throw new BadRequestError("Attempt time has expired");
  }

  const exam = await tbl_exam.findById(attempt.exam_id).lean();
  if (!exam) throw new NotFoundError("Coding test not found");
  const problem = (exam.problems || []).find((p) => p.is_active !== false && String(p._id) === String(problem_id));
  if (!problem) throw new BadRequestError("Invalid problem_id for this coding test");

  const existingSubs = Array.isArray(attempt.coding_submissions) ? attempt.coding_submissions : [];
  const globalLimit = Number(exam.global_submission_limit || 50);
  if (existingSubs.length >= globalLimit) {
    throw new BadRequestError(`Global submission limit (${globalLimit}) reached`);
  }
  const perProblemCount = existingSubs.filter((s) => String(s.problem_id) === String(problem_id)).length;
  const problemLimit = Number(exam.submission_limit_per_problem || 10);
  if (perProblemCount >= problemLimit) {
    throw new BadRequestError(`Submission limit (${problemLimit}) reached for this problem`);
  }

  const validLang = validateCodingLanguage(language, problem.supported_languages?.length ? problem.supported_languages : exam.allowed_languages);
  validateSourceCode(source_code);

  const evalRes = await executeAndEvaluateTestCases({
    language: validLang,
    sourceCode: source_code,
    problem: { ...problem, supported_languages: problem.supported_languages?.length ? problem.supported_languages : exam.allowed_languages },
    testCases: problem.test_cases || [],
    includeSampleDetails: false,
  });

  const submissionEntry = {
    submission_number: existingSubs.length + 1,
    problem_id: String(problem_id),
    language: validLang,
    source_code,
    submitted_at: new Date(),
    ...evalRes,
  };

  attempt.coding_submissions.push(submissionEntry);
  await attempt.save();

  // S11-12 non-blocking sync into unified coding submission table (RECRUITMENT_ROUND context)
  try {
    if (typeof tbl_coding_practice_submission?.create === "function") {
      await tbl_coding_practice_submission.create({
        submission_code: `REC-${String(attempt._id).slice(-4).toUpperCase()}-${existingSubs.length + 1}`,
        problem_id: problem.source_library_problem_id || toObjectId(problem_id, "problem_id"),
        problem_version: problem.problem_version || 1,
        student_id: attempt.student_id,
        institute_id: exam.institute_id || null,
        language: validLang,
        source_code,
        mode: "SUBMIT",
        submission_type: exam.placement_drive_id ? "RECRUITMENT_ROUND" : "ASSESSMENT",
        exam_id: exam._id,
        attempt_id: attempt._id,
        placement_drive_id: exam.placement_drive_id || null,
        attempt_number: existingSubs.length + 1,
        submission_status: "COMPLETED",
        evaluated_at: new Date(),
        verdict: evalRes.verdict,
        passed_test_cases: evalRes.passed_test_cases,
        total_test_cases: evalRes.total_test_cases,
        score: evalRes.score,
        max_score: evalRes.max_score,
        runtime_ms: evalRes.runtime_ms,
        memory_kb: evalRes.memory_kb,
        compile_output: evalRes.compile_output,
        public_test_summary: evalRes.public_results || [],
        hidden_summary: evalRes.hidden_summary || { total: 0, passed: 0, failed: 0 },
      });
    }
  } catch {
    // Non-blocking sync
  }

  await writeAptitudeAudit({
    actor,
    targetId: attempt._id,
    targetModel: "tbl_paper",
    instituteId: exam.institute_id,
    companyId: exam.company_id,
    action: "CODING_SOLUTION_SUBMITTED",
    metadata: {
      problem_id: String(problem_id),
      verdict: evalRes.verdict,
      score: evalRes.score,
    },
  });

  // Never expose hidden test inputs/expected outputs
  return {
    submission_number: submissionEntry.submission_number,
    problem_id: submissionEntry.problem_id,
    verdict: submissionEntry.verdict,
    execution_status: submissionEntry.execution_status,
    evaluation_status: submissionEntry.evaluation_status,
    score: submissionEntry.score,
    max_score: submissionEntry.max_score,
    passed_test_cases: submissionEntry.passed_test_cases,
    total_test_cases: submissionEntry.total_test_cases,
    compile_output: submissionEntry.compile_output,
  };
}

export async function finalizeCodingAttempt(attemptId, { submission_reason } = {}, actor) {
  const attempt = await tbl_paper.findById(toObjectId(attemptId, "attemptId"));
  if (!attempt) throw new NotFoundError("Attempt not found");
  if (!actor || actor.role !== "Student" || String(attempt.student_id) !== String(actor.userId)) {
    throw new UnauthorizedError("Not authorized to finalize this attempt");
  }
  if (attempt.status !== "in_progress") {
    throw new ConflictError("Attempt has already been submitted");
  }

  const exam = await tbl_exam.findById(attempt.exam_id).lean();
  if (!exam) throw new NotFoundError("Coding test not found");

  const activeProblems = (exam.problems || []).filter((p) => p.is_active !== false);
  const subs = Array.isArray(attempt.coding_submissions) ? attempt.coding_submissions : [];

  let totalScore = 0;
  let maxScore = 0;
  let problemsAttempted = 0;
  let problemsSolved = 0;

  for (const p of activeProblems) {
    const pId = String(p._id);
    maxScore += Number(p.marks || 10);
    const pSubs = subs.filter((s) => String(s.problem_id) === pId);
    if (pSubs.length > 0) {
      problemsAttempted += 1;
      const bestScore = Math.max(...pSubs.map((s) => Number(s.score || 0)));
      totalScore += bestScore;
      if (pSubs.some((s) => s.verdict === CODING_VERDICTS.ACCEPTED)) {
        problemsSolved += 1;
      }
    }
  }

  totalScore = Math.round(totalScore * 100) / 100;
  maxScore = Math.round(maxScore * 100) / 100;
  const percentage = maxScore > 0 ? Math.round((totalScore / maxScore) * 10000) / 100 : 0;
  const passed = totalScore >= Number(exam.passing_marks || 0) && percentage >= Number(exam.passing_percentage || 0);

  const now = new Date();
  const isTimedOut = attempt.expires_at && now > new Date(attempt.expires_at);
  const reason = isTimedOut ? APTITUDE_SUBMISSION_REASONS.TIMEOUT : submission_reason || APTITUDE_SUBMISSION_REASONS.MANUAL;

  attempt.status = "evaluated";
  attempt.submission_reason = reason;
  attempt.score = totalScore;
  attempt.final_score = totalScore;
  attempt.max_score = maxScore;
  attempt.percentage = percentage;
  attempt.passed = passed;
  attempt.problems_attempted = problemsAttempted;
  attempt.problems_solved = problemsSolved;
  attempt.evaluation_status = "evaluated";
  attempt.evaluated_at = now;
  attempt.result_published = exam.result_visibility === APTITUDE_RESULT_VISIBILITY.IMMEDIATE;
  if (attempt.result_published) attempt.result_published_at = now;
  attempt.proctoring = { ...(attempt.proctoring || {}), submittedAt: now, autoSubmitted: isTimedOut };
  await attempt.save();

  // Sync application + S7-01/S5-10 dynamic next stage progression
  try {
    if (attempt.application_id && typeof tbl_application.findByIdAndUpdate === "function") {
      const existingApp =
        typeof tbl_application.findById === "function"
          ? await tbl_application.findById(attempt.application_id).lean()
          : null;
      const prevStatus = existingApp?.application_status || existingApp?.status || "Applied";

      const updatedApp = await tbl_application.findByIdAndUpdate(
        attempt.application_id,
        {
          $set: {
            round_status: passed ? "in_progress" : "eliminated",
            application_status: passed ? "Interview" : "Rejected",
            final_result: passed ? "pending" : "rejected",
          },
        },
        { new: true },
      );
      if (updatedApp && typeof tbl_application_status_history.create === "function") {
        await tbl_application_status_history.create({
          application_id: updatedApp._id,
          student_id: attempt.student_id,
          institute_id: exam.institute_id || null,
          previous_status: prevStatus,
          new_status: passed ? "CODING_COMPLETED" : "CODING_FAILED",
          changed_by: toObjectId(actor.userId, "actorId"),
          changed_by_role: actor.role,
          reason: `Coding evaluation: ${totalScore}/${maxScore} (${percentage}%)`,
        });
      }
      if (typeof dispatchApplicationNotification === "function") {
        await dispatchApplicationNotification({
          eventType: "APPLICATION_STAGE_CHANGED",
          studentId: attempt.student_id,
          applicationId: attempt.application_id,
          driveId: exam.placement_drive_id || null,
          instituteId: exam.institute_id || null,
          title: `Coding Round Submitted: ${exam.title}`,
          message: "Your coding round submission has been finalized.",
        });
      }
    }

    if (exam.placement_drive_id && exam.stage_id && typeof PlacementDrive.updateOne === "function") {
      const driveDoc =
        typeof PlacementDrive.findById === "function"
          ? await PlacementDrive.findById(exam.placement_drive_id)
              .select("recruitment_stages registrations")
              .lean()
          : null;
      const regEntry = (driveDoc?.registrations || []).find(
        (r) => String(r.student_id) === String(attempt.student_id)
      );
      const alreadyRecorded = (regEntry?.stage_history || []).some(
        (h) => String(h.stage_id) === String(exam.stage_id)
      );

      if (!alreadyRecorded) {
        const setPayload = { "registrations.$.outcome": passed ? "PENDING" : "REJECTED" };
        if (passed && driveDoc) {
          const activeStages = (driveDoc.recruitment_stages || [])
            .filter((s) => s.active !== false && !s.is_archived)
            .sort((a, b) => (a.order || 0) - (b.order || 0));
          const idx = activeStages.findIndex((s) => String(s.stage_id) === String(exam.stage_id));
          if (idx !== -1 && idx + 1 < activeStages.length) {
            setPayload["registrations.$.current_stage_id"] = activeStages[idx + 1].stage_id;
            setPayload["registrations.$.current_stage"] = activeStages[idx + 1].name;
          }
        }
        await PlacementDrive.updateOne(
          { _id: exam.placement_drive_id, "registrations.student_id": attempt.student_id },
          {
            $set: setPayload,
            $push: {
              "registrations.$.stage_history": {
                stage_id: exam.stage_id,
                stage_name: exam.title,
                status: passed ? "PASSED" : "FAILED",
                updated_at: now,
                notes: `Coding score ${totalScore}/${maxScore} (${percentage}%)`,
              },
            },
          },
        );
      }
    }
  } catch (syncErr) {
    attempt.proctoring = {
      ...(attempt.proctoring || {}),
      reconciliation_status: "SYNC_FAILED",
      sync_error: syncErr?.message || "Recruitment synchronization failed",
      sync_failed_at: new Date(),
    };
    if (typeof attempt.save === "function") {
      await attempt.save().catch(() => {});
    }
    await writeAptitudeAudit({
      actor,
      targetId: attempt._id,
      targetModel: "tbl_paper",
      instituteId: exam.institute_id,
      companyId: exam.company_id,
      action: "CODING_SYNC_FAILED",
      metadata: { error: syncErr?.message || "Sync failed" },
    });
  }

  await writeAptitudeAudit({
    actor,
    targetId: attempt._id,
    targetModel: "tbl_paper",
    instituteId: exam.institute_id,
    companyId: exam.company_id,
    action: "CODING_ATTEMPT_FINALIZED",
    metadata: { totalScore, maxScore, percentage, passed },
  });

  return {
    attempt_id: String(attempt._id),
    status: attempt.status,
    submission_reason: reason,
    result_visible: Boolean(attempt.result_published),
    result: attempt.result_published ? { totalScore, maxScore, percentage, passed, problemsAttempted, problemsSolved } : null,
  };
}

export async function getCodingDashboardStats(examId, actor) {
  const exam = await tbl_exam.findById(toObjectId(examId, "examId")).lean();
  if (!exam) throw new NotFoundError("Coding test not found");
  authorizeAptitudeManager(exam, actor);

  const attempts = await tbl_paper
    .find({ exam_id: String(exam._id) })
    .populate("student_id", "student_name email")
    .sort({ createdAt: -1 })
    .lean();

  const evaluated = attempts.filter((a) => a.evaluation_status === "evaluated");
  const passed = evaluated.filter((a) => a.passed === true);
  const failed = evaluated.filter((a) => a.passed === false);
  const scores = evaluated.map((a) => Number(a.final_score ?? a.score ?? 0));
  const totalSubmissions = attempts.reduce((sum, a) => sum + (a.coding_submissions?.length || 0), 0);

  const problemAnalytics = (exam.problems || []).map((p) => {
    const pId = String(p._id);
    const pSubs = attempts.flatMap((a) => (a.coding_submissions || []).filter((s) => String(s.problem_id) === pId));
    const accepted = pSubs.filter((s) => s.verdict === CODING_VERDICTS.ACCEPTED).length;
    return {
      problem_id: pId,
      title: p.title,
      submissions: pSubs.length,
      accepted,
      rejected: pSubs.length - accepted,
      acceptanceRate: pSubs.length > 0 ? Math.round((accepted / pSubs.length) * 10000) / 100 : 0,
    };
  });

  return {
    exam,
    stats: {
      totalStarted: attempts.length,
      totalSubmitted: attempts.filter((a) => a.status !== "in_progress").length,
      inProgress: attempts.filter((a) => a.status === "in_progress").length,
      evaluated: evaluated.length,
      passed: passed.length,
      failed: failed.length,
      averageScore: scores.length > 0 ? Math.round((scores.reduce((s, n) => s + n, 0) / scores.length) * 100) / 100 : 0,
      highestScore: scores.length > 0 ? Math.max(...scores) : 0,
      lowestScore: scores.length > 0 ? Math.min(...scores) : 0,
      averageProblemsSolved:
        evaluated.length > 0
          ? Math.round((evaluated.reduce((s, a) => s + Number(a.problems_solved || 0), 0) / evaluated.length) * 100) / 100
          : 0,
      submissionCount: totalSubmissions,
    },
    problemAnalytics,
    attempts,
  };
}

// ---------- S11-12 RECRUITMENT CODING ASSESSMENT INTEGRATION ----------

function assertRoundEditable(exam) {
  if (
    [
      APTITUDE_LIFECYCLE_STATUS.OPEN,
      APTITUDE_LIFECYCLE_STATUS.IN_PROGRESS,
      APTITUDE_LIFECYCLE_STATUS.ENDED,
    ].includes(exam.lifecycle_status)
  ) {
    throw new ConflictError("Cannot modify coding round configuration or candidates after assessment has started");
  }
}

export async function assignLibraryProblemsToCodingRound(
  examId,
  { problem_ids = [], marks_by_id = {}, randomize_order = false } = {},
  actor
) {
  const exam = await tbl_exam.findById(toObjectId(examId, "examId"));
  if (!exam) throw new NotFoundError("Coding test not found");
  authorizeAptitudeManager(exam, actor);
  assertRoundEditable(exam);

  if (!Array.isArray(problem_ids) || problem_ids.length === 0) {
    throw new BadRequestError("problem_ids array is required");
  }

  const objectIds = problem_ids.map((id) => toObjectId(id, "problem_id"));
  const libProblems = await tbl_coding_problem
    .find({
      _id: { $in: objectIds },
      status: "PUBLISHED",
      is_deleted: { $ne: true },
    })
    .lean();

  if (libProblems.length === 0) {
    throw new NotFoundError("No published library problems found for the provided IDs");
  }

  const ordered = randomize_order
    ? [...libProblems].sort(() => Math.random() - 0.5)
    : libProblems;

  const existingLibIds = new Set(
    (exam.problems || [])
      .map((p) => (p.source_library_problem_id ? String(p.source_library_problem_id) : null))
      .filter(Boolean)
  );

  for (const lp of ordered) {
    if (existingLibIds.has(String(lp._id))) continue;
    const cases = await tbl_coding_problem_test_case
      .find({ problem_id: lp._id, is_active: true, is_deleted: { $ne: true } })
      .sort({ order: 1 })
      .lean();

    const mappedCases = (cases || []).map((tc) => ({
      input: tc.input || "",
      expected_output: tc.expected_output || "",
      is_sample: tc.type === "SAMPLE" || tc.is_sample === true,
      weight: Number(tc.weight ?? 1),
      is_active: true,
    }));

    const diff = String(lp.difficulty || "medium").toLowerCase();
    const mappedDifficulty = ["easy", "medium", "hard"].includes(diff) ? diff : "medium";
    const marks = Number(marks_by_id[String(lp._id)] ?? lp.max_score ?? 20);

    exam.problems.push({
      title: lp.title,
      source_library_problem_id: lp._id,
      problem_version: lp.current_version || 1,
      statement: lp.statement || lp.description || lp.title,
      input_format: lp.input_format || "",
      output_format: lp.output_format || "",
      constraints: lp.constraints || "",
      difficulty: mappedDifficulty,
      marks: marks > 0 ? marks : 20,
      time_limit_ms: Number(lp.time_limit_ms || 2000),
      memory_limit_kb: Number(lp.memory_limit_mb || 256) * 1024,
      supported_languages:
        Array.isArray(lp.supported_languages) && lp.supported_languages.length > 0
          ? lp.supported_languages
          : exam.allowed_languages,
      tags: Array.isArray(lp.tags) ? lp.tags : [],
      order: (exam.problems?.length || 0) + 1,
      is_active: true,
      test_cases: mappedCases,
    });
  }

  recalculateCodingTotals(exam);
  exam.exam_version = (exam.exam_version || 1) + 1;
  await exam.save();

  await writeAptitudeAudit({
    actor,
    targetId: exam._id,
    instituteId: exam.institute_id,
    companyId: exam.company_id,
    action: "CODING_LIBRARY_PROBLEMS_ASSIGNED",
    changedFields: ["problems", "total_marks"],
    metadata: { count: ordered.length },
  });

  return exam;
}

export async function getEligibleCandidatesForCodingRound(examId, actor) {
  const exam = await tbl_exam.findById(toObjectId(examId, "examId")).lean();
  if (!exam) throw new NotFoundError("Coding test not found");
  authorizeAptitudeManager(exam, actor);

  const assignedSet = new Set((exam.assigned_candidate_ids || []).map(String));
  const candidateMap = new Map();

  if (exam.placement_drive_id && typeof PlacementDrive.findById === "function") {
    const drive = await PlacementDrive.findById(exam.placement_drive_id).lean();
    for (const reg of drive?.registrations || []) {
      if (reg.outcome === "REJECTED" || reg.outcome === "WITHDRAWN") continue;
      if (
        exam.stage_id &&
        reg.current_stage_id &&
        String(reg.current_stage_id) !== String(exam.stage_id)
      ) {
        continue;
      }
      const sid = String(reg.student_id);
      candidateMap.set(sid, {
        student_id: sid,
        drive_outcome: reg.outcome || "PENDING",
        current_stage: reg.current_stage || null,
        application_id: reg.application_id ? String(reg.application_id) : null,
        application_status: null,
        already_assigned: assignedSet.has(sid),
      });
    }
  }

  if (exam.job_id && typeof tbl_application.find === "function") {
    const apps =
      (await tbl_application
        .find({
          job_id: exam.job_id,
          application_status: { $nin: ["Rejected", "Withdrawn"] },
        })
        .lean()) || [];
    for (const app of apps) {
      const sid = String(app.student_id);
      const prev = candidateMap.get(sid) || {
        student_id: sid,
        drive_outcome: "PENDING",
        current_stage: null,
        already_assigned: assignedSet.has(sid),
      };
      candidateMap.set(sid, {
        ...prev,
        application_id: String(app._id),
        application_status: app.application_status || app.round_status || "Applied",
      });
    }
  }

  const ids = Array.from(candidateMap.keys());
  if (ids.length > 0 && typeof tbl_student?.find === "function") {
    const studentFilter = { _id: { $in: ids } };
    if (exam.institute_id) studentFilter.institute_id = exam.institute_id;
    const students =
      (await tbl_student
        .find(studentFilter)
        .select("student_name student_email academic_batch branch_id institute_id")
        .lean()) || [];
    const stMap = new Map(students.map((s) => [String(s._id), s]));
    for (const sid of ids) {
      const st = stMap.get(sid);
      if (exam.institute_id && !st) {
        candidateMap.delete(sid);
        continue;
      }
      if (st) {
        const entry = candidateMap.get(sid);
        entry.student_name = st.student_name || null;
        entry.student_email = st.student_email || null;
        entry.academic_batch = st.academic_batch || null;
        entry.branch_id = st.branch_id || null;
      }
    }
  }

  return {
    exam_id: String(exam._id),
    eligible_candidates: Array.from(candidateMap.values()),
  };
}

export async function assignCandidatesToCodingRound(examId, { student_ids = [] } = {}, actor) {
  const exam = await tbl_exam.findById(toObjectId(examId, "examId"));
  if (!exam) throw new NotFoundError("Coding test not found");
  authorizeAptitudeManager(exam, actor);

  if (!Array.isArray(student_ids) || student_ids.length === 0) {
    throw new BadRequestError("student_ids array is required");
  }

  const candidateIds = student_ids.map((id) => toObjectId(id, "student_id"));

  // Strict institute validation via tbl_student when available
  if (exam.institute_id && typeof tbl_student?.find === "function") {
    const validStudents =
      (await tbl_student
        .find({ _id: { $in: candidateIds }, institute_id: exam.institute_id })
        .select("_id")
        .lean()) || [];
    if (validStudents.length > 0 || (await tbl_student.find({ _id: { $in: candidateIds } }).select("_id").lean())?.length > 0) {
      const validSet = new Set(validStudents.map((s) => String(s._id)));
      for (const cid of candidateIds) {
        if (!validSet.has(String(cid))) {
          throw new BadRequestError(`Candidate ${cid} does not belong to this institution`);
        }
      }
    }
  }

  // Strict PlacementDrive registration + stage validation (never skip when registrations is empty)
  if (exam.placement_drive_id && typeof PlacementDrive.findById === "function") {
    const drive = await PlacementDrive.findById(exam.placement_drive_id).lean();
    if (!drive) {
      throw new NotFoundError("Linked placement drive not found");
    }
    const regMap = new Map(
      (drive.registrations || []).map((r) => [String(r.student_id), r])
    );
    for (const cid of candidateIds) {
      const reg = regMap.get(String(cid));
      if (!reg) {
        throw new BadRequestError(`Candidate ${cid} is not registered for this placement drive`);
      }
      if (reg.outcome === "REJECTED" || reg.outcome === "WITHDRAWN") {
        throw new BadRequestError(`Candidate ${cid} is not in an eligible drive status`);
      }
      if (
        exam.stage_id &&
        reg.current_stage_id &&
        String(reg.current_stage_id) !== String(exam.stage_id)
      ) {
        throw new BadRequestError(`Candidate ${cid} is not in the active recruitment stage for this round`);
      }
    }
  }

  // Strict Application validation when job_id is linked
  if (exam.job_id && typeof tbl_application?.find === "function") {
    const apps =
      (await tbl_application
        .find({ job_id: exam.job_id, student_id: { $in: candidateIds } })
        .lean()) || [];
    const appMap = new Map(apps.map((a) => [String(a.student_id), a]));
    for (const cid of candidateIds) {
      const app = appMap.get(String(cid));
      if (!app) {
        throw new BadRequestError(`Candidate ${cid} does not have an application for this job`);
      }
      if (["Rejected", "Withdrawn"].includes(app.application_status)) {
        throw new BadRequestError(`Candidate ${cid} application status (${app.application_status}) is ineligible`);
      }
    }
  }

  const currentSet = new Set((exam.assigned_candidate_ids || []).map(String));
  const newlyAssigned = [];
  for (const cid of candidateIds) {
    if (!currentSet.has(String(cid))) {
      currentSet.add(String(cid));
      exam.assigned_candidate_ids.push(cid);
      newlyAssigned.push(cid);
    }
  }
  await exam.save();

  for (const cid of newlyAssigned) {
    try {
      await dispatchApplicationNotification({
        recipientId: cid,
        recipientRole: "Student",
        eventType: "CODING_ROUND_ASSIGNED",
        examId: exam._id,
        driveId: exam.placement_drive_id || null,
        instituteId: exam.institute_id || null,
        title: `Coding Round Assigned: ${exam.title}`,
        message: `You have been assigned to the coding assessment "${exam.title}".`,
      });
    } catch {
      // Non-blocking notification
    }
  }

  await writeAptitudeAudit({
    actor,
    targetId: exam._id,
    instituteId: exam.institute_id,
    companyId: exam.company_id,
    action: "CODING_CANDIDATES_ASSIGNED",
    metadata: { newly_assigned: newlyAssigned.length, total_assigned: exam.assigned_candidate_ids.length },
  });

  return {
    exam_id: String(exam._id),
    newly_assigned_count: newlyAssigned.length,
    total_assigned_count: exam.assigned_candidate_ids.length,
    assigned_candidate_ids: exam.assigned_candidate_ids.map(String),
  };
}

export async function removeCandidateFromCodingRound(examId, studentId, actor) {
  const exam = await tbl_exam.findById(toObjectId(examId, "examId"));
  if (!exam) throw new NotFoundError("Coding test not found");
  authorizeAptitudeManager(exam, actor);
  assertRoundEditable(exam);

  const sid = String(toObjectId(studentId, "studentId"));
  const existingAttempt = await tbl_paper.findOne({ exam_id: String(exam._id), student_id: sid }).lean();
  if (existingAttempt) {
    throw new ConflictError("Cannot remove candidate after they have started an attempt");
  }

  exam.assigned_candidate_ids = (exam.assigned_candidate_ids || []).filter((id) => String(id) !== sid);
  await exam.save();

  return {
    exam_id: String(exam._id),
    removed_student_id: sid,
    total_assigned_count: exam.assigned_candidate_ids.length,
  };
}

export async function listCodingRoundCandidates(examId, actor) {
  const exam = await tbl_exam.findById(toObjectId(examId, "examId")).lean();
  if (!exam) throw new NotFoundError("Coding test not found");
  authorizeAptitudeManager(exam, actor);

  const attempts = await tbl_paper
    .find({ exam_id: String(exam._id) })
    .populate("student_id", "student_name student_email academic_batch branch_id")
    .lean();

  const attemptByStudent = new Map();
  for (const a of attempts) {
    const sid = String(a.student_id?._id || a.student_id);
    attemptByStudent.set(sid, a);
  }

  const assignedIds = (exam.assigned_candidate_ids || []).map(String);
  const allIds = Array.from(new Set([...assignedIds, ...attemptByStudent.keys()]));

  const candidates = allIds.map((sid) => {
    const a = attemptByStudent.get(sid);
    return {
      student_id: sid,
      student_name: a?.student_id?.student_name || null,
      student_email: a?.student_id?.student_email || null,
      assigned: assignedIds.length === 0 || assignedIds.includes(sid),
      attempt_id: a?._id ? String(a._id) : null,
      attempt_status: a?.status || "NOT_STARTED",
      evaluation_status: a?.evaluation_status || "PENDING",
      score: a ? Number(a.final_score ?? a.score ?? 0) : 0,
      max_score: a ? Number(a.max_score ?? exam.total_marks ?? 0) : Number(exam.total_marks ?? 0),
      percentage: a ? Number(a.percentage ?? 0) : 0,
      passed: a?.passed ?? null,
      problems_solved: a?.problems_solved ?? 0,
    };
  });

  return {
    exam_id: String(exam._id),
    assigned_count: assignedIds.length,
    candidates,
  };
}

export async function recalculateCodingRoundResults(examId, actor) {
  const exam = await tbl_exam.findById(toObjectId(examId, "examId")).lean();
  if (!exam) throw new NotFoundError("Coding test not found");
  authorizeAptitudeManager(exam, actor);

  const attempts = await tbl_paper.find({ exam_id: String(exam._id) });
  let updatedCount = 0;
  let pendingCount = 0;
  let infraErrorCount = 0;

  for (const attempt of attempts) {
    const subs = Array.isArray(attempt.coding_submissions) ? attempt.coding_submissions : [];
    const hasPending = subs.some((s) =>
      ["PENDING", "PROCESSING", "QUEUED"].includes(String(s.evaluation_status || "").toUpperCase())
    );
    const hasInfraError = subs.some(
      (s) =>
        ["FAILED", "ERROR", "EVALUATION_FAILED"].includes(String(s.evaluation_status || "").toUpperCase()) ||
        String(s.execution_status || "").toUpperCase() === "FAILED"
    );

    if (hasInfraError) {
      attempt.evaluation_status = "infrastructure_error";
      attempt.passed = null;
      await attempt.save();
      infraErrorCount += 1;
      continue;
    }

    if (hasPending) {
      attempt.evaluation_status = "pending_evaluation";
      attempt.passed = null;
      await attempt.save();
      pendingCount += 1;
      continue;
    }

    const bestByProb = new Map();
    for (const sub of subs) {
      const pid = String(sub.problem_id);
      const prev = bestByProb.get(pid);
      if (!prev || Number(sub.score || 0) >= Number(prev.score || 0)) {
        bestByProb.set(pid, sub);
      }
    }
    const totalScore = Array.from(bestByProb.values()).reduce((sum, s) => sum + Number(s.score || 0), 0);
    const maxScore = Number(exam.total_marks || 0);
    const pct = maxScore > 0 ? Math.round((totalScore / maxScore) * 10000) / 100 : 0;
    const passPct = Number(exam.passing_percentage ?? 40);
    attempt.score = Math.round(totalScore * 100) / 100;
    attempt.final_score = attempt.score;
    attempt.max_score = maxScore;
    attempt.percentage = pct;
    attempt.passed = pct >= passPct;
    attempt.evaluation_status = "evaluated";
    await attempt.save();
    updatedCount += 1;
  }

  return {
    exam_id: String(exam._id),
    recalculated_attempts: updatedCount,
    pending_evaluation_attempts: pendingCount,
    infrastructure_error_attempts: infraErrorCount,
  };
}

export async function overrideCandidateCodingOutcome(
  examId,
  studentId,
  { outcome, reason } = {},
  actor
) {
  const exam = await tbl_exam.findById(toObjectId(examId, "examId")).lean();
  if (!exam) throw new NotFoundError("Coding test not found");
  authorizeAptitudeManager(exam, actor);

  const normalizedOutcome = String(outcome || "").trim().toUpperCase();
  if (!["SHORTLISTED", "REJECTED", "HOLD", "PENDING", "PASSED"].includes(normalizedOutcome)) {
    throw new BadRequestError("Invalid override outcome");
  }
  const cleanReason = typeof reason === "string" ? reason.trim() : "";
  if (!cleanReason) {
    throw new BadRequestError("Override reason is required");
  }

  const sid = toObjectId(studentId, "studentId");
  const attempt = await tbl_paper.findOne({ exam_id: String(exam._id), student_id: sid });
  const prevPassed = attempt?.passed ?? null;
  if (attempt) {
    attempt.passed = ["SHORTLISTED", "PASSED"].includes(normalizedOutcome);
    await attempt.save();
  }

  if (exam.placement_drive_id && typeof PlacementDrive.updateOne === "function") {
    await PlacementDrive.updateOne(
      { _id: exam.placement_drive_id, "registrations.student_id": sid },
      {
        $set: {
          "registrations.$.outcome": normalizedOutcome === "PASSED" ? "SHORTLISTED" : normalizedOutcome,
        },
        $push: {
          "registrations.$.stage_history": {
            stage_id: exam.stage_id || null,
            stage_name: exam.title,
            status: normalizedOutcome,
            updated_at: new Date(),
            updated_by: actor.userId || null,
            notes: `Manual override: ${cleanReason}`,
          },
        },
      }
    );
  }

  await writeAptitudeAudit({
    actor,
    targetId: exam._id,
    instituteId: exam.institute_id,
    companyId: exam.company_id,
    action: "CODING_OUTCOME_OVERRIDDEN",
    metadata: {
      student_id: String(sid),
      previous_passed: prevPassed,
      new_outcome: normalizedOutcome,
      reason: cleanReason,
    },
  });

  return {
    exam_id: String(exam._id),
    student_id: String(sid),
    outcome: normalizedOutcome,
    reason: cleanReason,
  };
}

export async function exportCodingRoundReport(examId, { format = "json" } = {}, actor) {
  const { candidates } = await listCodingRoundCandidates(examId, actor);
  const exam = await tbl_exam.findById(toObjectId(examId, "examId")).lean();
  const rows = candidates.map((c) => ({
    exam_id: String(exam._id),
    exam_title: exam.title,
    placement_drive_id: exam.placement_drive_id ? String(exam.placement_drive_id) : "",
    student_id: c.student_id,
    student_name: c.student_name || "",
    attempt_status: c.attempt_status,
    evaluation_status: c.evaluation_status,
    score: c.score,
    max_score: c.max_score,
    percentage: c.percentage,
    qualification_status: c.passed === true ? "QUALIFIED" : c.passed === false ? "NOT_QUALIFIED" : "PENDING",
    problems_solved: c.problems_solved,
  }));

  if (String(format).toLowerCase() === "csv") {
    const headers = [
      "exam_id",
      "exam_title",
      "placement_drive_id",
      "student_id",
      "student_name",
      "attempt_status",
      "evaluation_status",
      "score",
      "max_score",
      "percentage",
      "qualification_status",
      "problems_solved",
    ];
    const lines = [
      headers.join(","),
      ...rows.map((r) => headers.map((h) => JSON.stringify(r[h] ?? "")).join(",")),
    ];
    return { format: "csv", total_rows: rows.length, csv: lines.join("\n") };
  }

  return { format: "json", total_rows: rows.length, rows };
}
