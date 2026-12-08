import mongoose from "mongoose";
import tbl_exam from "./exam.model.js";
import tbl_paper from "./paper.model.js";
import PlacementDrive from "../placementDrive/placementDrive.model.js";
import tbl_application from "../application/application.model.js";
import tbl_application_status_history from "../application/applicationStatusHistory.model.js";
import tbl_audit_log from "../audit/auditLog.model.js";
import {
  dispatchApplicationNotification,
  dispatchDriveNotification,
} from "../notifications/notification.service.js";
import {
  APTITUDE_LIFECYCLE_STATUS,
  APTITUDE_RESULT_VISIBILITY,
  APTITUDE_SUBMISSION_REASONS,
  EXAM_STATUS,
} from "../../utils/constants.js";
import {
  BadRequestError,
  ConflictError,
  NotFoundError,
  UnauthorizedError,
} from "../../errors/customErrors.js";

const MANAGER_ROLES = new Set(["Admin", "TPO", "College", "Company", "Recruiter"]);
const VALID_VISIBILITY = new Set(Object.values(APTITUDE_RESULT_VISIBILITY));

export function toObjectId(id, label = "ID") {
  if (!id || !mongoose.Types.ObjectId.isValid(String(id))) {
    throw new BadRequestError(`Invalid ${label}`);
  }
  return new mongoose.Types.ObjectId(String(id));
}

function getActorInstituteId(actor = {}) {
  return actor.instituteId || actor.collegeId || actor.college_id || actor.institute_id || null;
}

export function validateAptitudeConfigPayload(payload = {}, { partial = false } = {}) {
  const out = {};

  if (!partial || payload.title !== undefined) {
    const title = typeof payload.title === "string" ? payload.title.trim() : "";
    if (!title || title.length > 200) {
      throw new BadRequestError("Test title must be between 1 and 200 characters");
    }
    out.title = title;
  }

  if (!partial || payload.subject !== undefined) {
    out.subject = typeof payload.subject === "string" && payload.subject.trim()
      ? payload.subject.trim()
      : "Aptitude";
  }

  if (!partial || payload.instructions !== undefined) {
    out.instructions = typeof payload.instructions === "string" ? payload.instructions.trim() : "";
  }

  if (payload.description !== undefined) {
    out.description = typeof payload.description === "string" ? payload.description.trim() : "";
  }

  if (payload.assessment_kind !== undefined) {
    const kind = String(payload.assessment_kind).toUpperCase();
    if (!["APTITUDE", "MCQ", "CODING", "GROUP_DISCUSSION", "TECHNICAL_INTERVIEW", "HR_INTERVIEW"].includes(kind)) {
      throw new BadRequestError("assessment_kind must be 'APTITUDE', 'MCQ', 'CODING', 'GROUP_DISCUSSION', 'TECHNICAL_INTERVIEW', or 'HR_INTERVIEW'");
    }
    out.assessment_kind = kind;
  }

  const rawDuration = payload.duration_minutes ?? payload.timeLimit;
  if (!partial || rawDuration !== undefined) {
    const duration = Number(rawDuration ?? 60);
    if (!Number.isFinite(duration) || duration <= 0 || duration > 360) {
      throw new BadRequestError("Duration must be between 1 and 360 minutes");
    }
    out.timeLimit = Math.round(duration);
  }

  if (!partial || payload.total_marks !== undefined) {
    const totalMarks = Number(payload.total_marks ?? 0);
    if (!Number.isFinite(totalMarks) || totalMarks < 0) {
      throw new BadRequestError("total_marks cannot be negative");
    }
    out.total_marks = totalMarks;
  }

  if (!partial || payload.passing_marks !== undefined || payload.passingScore !== undefined) {
    const passingMarks = Number(payload.passing_marks ?? payload.passingScore ?? 0);
    if (!Number.isFinite(passingMarks) || passingMarks < 0) {
      throw new BadRequestError("passing_marks cannot be negative");
    }
    out.passing_marks = passingMarks;
    out.passingScore = passingMarks;
  }

  if (!partial || payload.passing_percentage !== undefined) {
    const pct = Number(payload.passing_percentage ?? 0);
    if (!Number.isFinite(pct) || pct < 0 || pct > 100) {
      throw new BadRequestError("passing_percentage must be between 0 and 100");
    }
    out.passing_percentage = pct;
  }

  if (
    out.total_marks !== undefined &&
    out.total_marks > 0 &&
    out.passing_marks !== undefined &&
    out.passing_marks > out.total_marks
  ) {
    throw new BadRequestError("passing_marks cannot exceed total_marks");
  }

  if (!partial || payload.negative_marking_enabled !== undefined) {
    out.negative_marking_enabled = Boolean(payload.negative_marking_enabled);
  }

  if (!partial || payload.default_negative_marks !== undefined) {
    const neg = Number(payload.default_negative_marks ?? 0);
    if (!Number.isFinite(neg) || neg < 0) {
      throw new BadRequestError("default_negative_marks cannot be negative");
    }
    out.default_negative_marks = neg;
  }

  if (!partial || payload.randomize_questions !== undefined) {
    out.randomize_questions = Boolean(payload.randomize_questions);
  }
  if (!partial || payload.randomize_options !== undefined) {
    out.randomize_options = Boolean(payload.randomize_options);
  }

  if (!partial || payload.max_attempts !== undefined) {
    const maxAttempts = Number(payload.max_attempts ?? 1);
    if (!Number.isInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 10) {
      throw new BadRequestError("max_attempts must be an integer between 1 and 10");
    }
    out.max_attempts = maxAttempts;
  }

  if (!partial || payload.auto_submit_on_timeout !== undefined) {
    out.auto_submit_on_timeout =
      payload.auto_submit_on_timeout !== undefined ? Boolean(payload.auto_submit_on_timeout) : true;
  }

  if (!partial || payload.result_visibility !== undefined) {
    const vis = String(payload.result_visibility || APTITUDE_RESULT_VISIBILITY.PUBLISHED_ONLY).toLowerCase();
    if (!VALID_VISIBILITY.has(vis)) {
      throw new BadRequestError(`Invalid result_visibility '${vis}'`);
    }
    out.result_visibility = vis;
  }

  if (payload.window_start_at !== undefined) {
    out.window_start_at = payload.window_start_at ? new Date(payload.window_start_at) : null;
    if (out.window_start_at && Number.isNaN(out.window_start_at.getTime())) {
      throw new BadRequestError("Invalid window_start_at date");
    }
  }

  if (payload.window_end_at !== undefined) {
    out.window_end_at = payload.window_end_at ? new Date(payload.window_end_at) : null;
    if (out.window_end_at && Number.isNaN(out.window_end_at.getTime())) {
      throw new BadRequestError("Invalid window_end_at date");
    }
  }

  if (out.window_start_at && out.window_end_at && out.window_end_at <= out.window_start_at) {
    throw new BadRequestError("window_end_at must be later than window_start_at");
  }

  return out;
}

export function validateQuestionPayload(input = {}) {
  const questionText = typeof input.questionText === "string" ? input.questionText.trim() : "";
  if (!questionText) {
    throw new BadRequestError("questionText is required");
  }

  const questionType = String(input.questionType || "single").toLowerCase();
  if (questionType !== "single" && questionType !== "multiple") {
    throw new BadRequestError("questionType must be 'single' or 'multiple'");
  }

  const rawOptions = Array.isArray(input.options) ? input.options : [];
  if (rawOptions.length < 2) {
    throw new BadRequestError("At least 2 options are required per question");
  }

  const seenOptions = new Set();
  const options = rawOptions.map((opt) => {
    const optionText = typeof opt?.optionText === "string" ? opt.optionText.trim() : "";
    if (!optionText) {
      throw new BadRequestError("Each option must have non-empty optionText");
    }
    const lower = optionText.toLowerCase();
    if (seenOptions.has(lower)) {
      throw new BadRequestError(`Duplicate option '${optionText}' is not allowed`);
    }
    seenOptions.add(lower);
    return {
      _id: opt._id && mongoose.Types.ObjectId.isValid(String(opt._id))
        ? new mongoose.Types.ObjectId(String(opt._id))
        : new mongoose.Types.ObjectId(),
      optionText,
      isCorrect: Boolean(opt?.isCorrect),
    };
  });

  const correctCount = options.filter((o) => o.isCorrect).length;
  if (questionType === "single" && correctCount !== 1) {
    throw new BadRequestError("Single-choice question must have exactly 1 correct option");
  }
  if (questionType === "multiple" && correctCount < 1) {
    throw new BadRequestError("Multiple-choice question must have at least 1 correct option");
  }

  const marks = Number(input.marks ?? 1);
  if (!Number.isFinite(marks) || marks <= 0) {
    throw new BadRequestError("Question marks must be greater than 0");
  }

  const negativeMarks = Number(input.negative_marks ?? 0);
  if (!Number.isFinite(negativeMarks) || negativeMarks < 0) {
    throw new BadRequestError("Question negative_marks cannot be negative");
  }

  const difficulty = ["easy", "medium", "hard"].includes(String(input.difficulty || "medium").toLowerCase())
    ? String(input.difficulty || "medium").toLowerCase()
    : "medium";

  return {
    questionText,
    options,
    questionType,
    difficulty,
    marks,
    negative_marks: negativeMarks,
    explanation: typeof input.explanation === "string" ? input.explanation.trim() : "",
    is_active: input.is_active !== undefined ? Boolean(input.is_active) : true,
  };
}

export function calculateAttemptEvaluation(exam, submittedAnswers = []) {
  const activeQuestions = (Array.isArray(exam?.questions) ? exam.questions : []).filter(
    (q) => q.is_active !== false,
  );
  const answerMap = new Map();
  for (const ans of Array.isArray(submittedAnswers) ? submittedAnswers : []) {
    if (!ans?.question_id) continue;
    const selected = Array.isArray(ans.selectedOption)
      ? [...new Set(ans.selectedOption.map((s) => String(s).trim()).filter(Boolean))]
      : [];
    answerMap.set(String(ans.question_id), selected);
  }

  let correctCount = 0;
  let incorrectCount = 0;
  let unansweredCount = 0;
  let positiveMarks = 0;
  let negativeMarks = 0;
  let maxScore = 0;

  for (const q of activeQuestions) {
    const qId = String(q._id);
    const qMarks = Number(q.marks ?? 1);
    maxScore += qMarks;

    const selected = answerMap.get(qId) || [];
    if (selected.length === 0) {
      unansweredCount += 1;
      continue;
    }

    const correctOptions = (q.options || [])
      .filter((o) => o.isCorrect)
      .map((o) => String(o._id || o.optionText));
    const correctTexts = (q.options || [])
      .filter((o) => o.isCorrect)
      .map((o) => String(o.optionText));

    const isExactMatch =
      selected.length === correctOptions.length &&
      selected.every((sel) => correctOptions.includes(sel) || correctTexts.includes(sel));

    if (isExactMatch) {
      correctCount += 1;
      positiveMarks += qMarks;
    } else {
      incorrectCount += 1;
      if (exam?.negative_marking_enabled) {
        const penalty =
          Number(q.negative_marks) > 0
            ? Number(q.negative_marks)
            : Number(exam.default_negative_marks || 0);
        negativeMarks += penalty;
      }
    }
  }

  const finalScore = Math.max(0, Math.round((positiveMarks - negativeMarks) * 100) / 100);
  maxScore = Math.round(maxScore * 100) / 100;
  const percentage = maxScore > 0 ? Math.round((finalScore / maxScore) * 10000) / 100 : 0;

  const passingMarks = Number(exam?.passing_marks ?? exam?.passingScore ?? 0);
  const passingPct = Number(exam?.passing_percentage ?? 0);
  const passed = finalScore >= passingMarks && percentage >= passingPct;

  return {
    correct_count: correctCount,
    incorrect_count: incorrectCount,
    unanswered_count: unansweredCount,
    positive_marks: Math.round(positiveMarks * 100) / 100,
    negative_marks: Math.round(negativeMarks * 100) / 100,
    final_score: finalScore,
    score: finalScore,
    max_score: maxScore,
    percentage,
    passed,
  };
}

export function authorizeAptitudeManager(entity, actor = {}) {
  if (!actor || !actor.role || !MANAGER_ROLES.has(actor.role)) {
    throw new UnauthorizedError("Not authorized to manage aptitude rounds");
  }
  if (actor.role === "Admin") return;

  const actorInst = getActorInstituteId(actor);
  if (entity?.institute_id && (!actorInst || String(entity.institute_id) !== String(actorInst))) {
    throw new UnauthorizedError("Cross-institute aptitude access is forbidden");
  }

  if (actor.role === "Company" || actor.role === "Recruiter") {
    const actorCompany = actor.companyId || actor.company_id || actor.userId;
    if (entity?.company_id && actorCompany && String(entity.company_id) !== String(actorCompany)) {
      throw new UnauthorizedError("Company/Recruiter can only manage their own aptitude rounds");
    }
  }
}

export async function writeAptitudeAudit({ actor, targetId, targetModel = "tbl_exam", instituteId = null, companyId = null, action, changedFields = [], metadata = {} }) {
  try {
    if (!tbl_audit_log || typeof tbl_audit_log.create !== "function") return;
    await tbl_audit_log.create({
      actor_id: toObjectId(actor?.userId || targetId, "actorId"),
      actor_role: actor?.role || "System",
      target_user_id: toObjectId(actor?.userId || targetId, "targetUserId"),
      target_model: targetModel,
      target_id: toObjectId(targetId, "targetId"),
      company_id: companyId || null,
      institute_id: instituteId || null,
      action,
      event_category: "OTHER",
      related_entity_type: "AptitudeRound",
      related_entity_id: toObjectId(targetId, "relatedId"),
      changed_fields: changedFields,
      event_key: `S7_02_${action}`,
      metadata,
    });
  } catch {
    // Non-fatal audit logging
  }
}

function recalculateExamTotals(exam) {
  const activeQuestions = (exam.questions || []).filter((q) => q.is_active !== false);
  const totalMarks = activeQuestions.reduce((sum, q) => sum + Number(q.marks ?? 1), 0);
  exam.noOfQuestion = activeQuestions.length;
  if (totalMarks > 0) {
    exam.total_marks = Math.round(totalMarks * 100) / 100;
  }
  if (exam.passing_marks > exam.total_marks && exam.total_marks > 0) {
    throw new BadRequestError("passing_marks cannot exceed total question marks");
  }
}

export async function createOrConfigureAptitudeRound(payload = {}, actor) {
  if (!actor || !actor.role || !MANAGER_ROLES.has(actor.role)) {
    throw new UnauthorizedError("Not authorized to configure aptitude rounds");
  }

  const config = validateAptitudeConfigPayload(payload, { partial: false });
  const instituteId = getActorInstituteId(actor);
  let resolvedInstituteId = instituteId ? toObjectId(instituteId, "instituteId") : null;
  let companyId = payload.company_id ? toObjectId(payload.company_id, "companyId") : null;
  let drive = null;

  if (payload.placement_drive_id) {
    const driveId = toObjectId(payload.placement_drive_id, "placement_drive_id");
    drive = await PlacementDrive.findOne({ _id: driveId, is_deleted: { $ne: true } }).lean();
    if (!drive) throw new NotFoundError("Placement drive not found");
    authorizeAptitudeManager(drive, actor);
    resolvedInstituteId = drive.institute_id || resolvedInstituteId;
    companyId = drive.company_id || companyId;
  }

  if (actor.role !== "Admin" && !resolvedInstituteId) {
    throw new UnauthorizedError("Unable to resolve institute scope");
  }

  const exam = await tbl_exam.create({
    institute_id: resolvedInstituteId,
    company_id: companyId,
    job_id: payload.job_id ? toObjectId(payload.job_id, "job_id") : null,
    placement_drive_id: drive ? drive._id : null,
    stage_id: payload.stage_id ? toObjectId(payload.stage_id, "stage_id") : null,
    round_id: payload.round_id ? toObjectId(payload.round_id, "round_id") : null,
    is_aptitude_round: true,
    assessment_kind: config.assessment_kind || "APTITUDE",
    created_by: actor.userId ? toObjectId(actor.userId, "actorId") : null,
    ...config,
    noOfQuestion: 0,
    questions: [],
    status: EXAM_STATUS.DRAFT,
    lifecycle_status: APTITUDE_LIFECYCLE_STATUS.CONFIGURED,
  });

  // Link back to PlacementDrive stage if stage_id matches
  if (drive && payload.stage_id && typeof PlacementDrive.updateOne === "function") {
    await PlacementDrive.updateOne(
      { _id: drive._id, "recruitment_stages.stage_id": toObjectId(payload.stage_id, "stage_id") },
      {
        $set: {
          "recruitment_stages.$.aptitude_exam_id": exam._id,
          "recruitment_stages.$.passing_score": config.passing_marks,
          "recruitment_stages.$.max_score": config.total_marks,
          "recruitment_stages.$.negative_marking": config.negative_marking_enabled,
          "recruitment_stages.$.max_attempts": config.max_attempts,
          "recruitment_stages.$.result_visibility": config.result_visibility,
          "recruitment_stages.$.duration_minutes": config.timeLimit,
        },
      },
    );
  }

  await writeAptitudeAudit({
    actor,
    targetId: exam._id,
    instituteId: resolvedInstituteId,
    companyId,
    action: "APTITUDE_ROUND_CREATED",
    changedFields: Object.keys(config),
    metadata: { title: exam.title, placement_drive_id: drive?._id || null },
  });

  return exam;
}

export async function addAptitudeQuestion(examId, questionPayload = {}, actor) {
  const exam = await tbl_exam.findById(toObjectId(examId, "examId"));
  if (!exam) throw new NotFoundError("Aptitude test not found");
  authorizeAptitudeManager(exam, actor);

  const cleanQuestion = validateQuestionPayload(questionPayload);
  const nextOrder = (exam.questions?.length || 0) + 1;
  exam.questions.push({ ...cleanQuestion, order: nextOrder });
  recalculateExamTotals(exam);
  exam.exam_version = (exam.exam_version || 1) + 1;
  await exam.save();

  await writeAptitudeAudit({
    actor,
    targetId: exam._id,
    instituteId: exam.institute_id,
    companyId: exam.company_id,
    action: "APTITUDE_QUESTION_ADDED",
    changedFields: ["questions", "noOfQuestion", "total_marks"],
    metadata: { order: nextOrder, marks: cleanQuestion.marks },
  });

  return exam;
}

export async function updateAptitudeQuestion(examId, questionId, questionPayload = {}, actor) {
  const exam = await tbl_exam.findById(toObjectId(examId, "examId"));
  if (!exam) throw new NotFoundError("Aptitude test not found");
  authorizeAptitudeManager(exam, actor);

  const idx = (exam.questions || []).findIndex((q) => String(q._id) === String(questionId));
  if (idx === -1) throw new NotFoundError("Question not found");

  const existing = exam.questions[idx];
  const merged = validateQuestionPayload({
    questionText: questionPayload.questionText ?? existing.questionText,
    options: questionPayload.options ?? existing.options,
    questionType: questionPayload.questionType ?? existing.questionType,
    difficulty: questionPayload.difficulty ?? existing.difficulty,
    marks: questionPayload.marks ?? existing.marks,
    negative_marks: questionPayload.negative_marks ?? existing.negative_marks,
    explanation: questionPayload.explanation ?? existing.explanation,
    is_active: questionPayload.is_active ?? existing.is_active,
  });

  exam.questions[idx] = {
    ...existing.toObject?.() || existing,
    ...merged,
    order: questionPayload.order ? Number(questionPayload.order) : existing.order,
  };
  recalculateExamTotals(exam);
  exam.exam_version = (exam.exam_version || 1) + 1;
  await exam.save();

  await writeAptitudeAudit({
    actor,
    targetId: exam._id,
    instituteId: exam.institute_id,
    companyId: exam.company_id,
    action: "APTITUDE_QUESTION_UPDATED",
    changedFields: ["questions"],
    metadata: { question_id: String(questionId) },
  });

  return exam;
}

export async function deleteAptitudeQuestion(examId, questionId, actor) {
  const exam = await tbl_exam.findById(toObjectId(examId, "examId"));
  if (!exam) throw new NotFoundError("Aptitude test not found");
  authorizeAptitudeManager(exam, actor);

  const before = exam.questions.length;
  exam.questions = exam.questions
    .filter((q) => String(q._id) !== String(questionId))
    .map((q, idx) => ({ ...(q.toObject?.() || q), order: idx + 1 }));
  if (exam.questions.length === before) {
    throw new NotFoundError("Question not found");
  }

  recalculateExamTotals(exam);
  exam.exam_version = (exam.exam_version || 1) + 1;
  await exam.save();

  await writeAptitudeAudit({
    actor,
    targetId: exam._id,
    instituteId: exam.institute_id,
    companyId: exam.company_id,
    action: "APTITUDE_QUESTION_DELETED",
    changedFields: ["questions"],
    metadata: { question_id: String(questionId) },
  });

  return exam;
}

export async function transitionAptitudeLifecycle(examId, { action, window_start_at, window_end_at } = {}, actor) {
  const exam = await tbl_exam.findById(toObjectId(examId, "examId"));
  if (!exam) throw new NotFoundError("Aptitude test not found");
  authorizeAptitudeManager(exam, actor);

  const normalizedAction = String(action || "").toLowerCase();
  const activeQuestions = (exam.questions || []).filter((q) => q.is_active !== false);

  if (normalizedAction === "schedule") {
    if (activeQuestions.length === 0) {
      throw new BadRequestError("Cannot schedule an aptitude test with zero active questions");
    }
    const start = window_start_at ? new Date(window_start_at) : exam.window_start_at;
    const end = window_end_at ? new Date(window_end_at) : exam.window_end_at;
    if (!start || !end || Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) {
      throw new BadRequestError("Valid window_start_at and window_end_at (end > start) are required to schedule");
    }
    exam.window_start_at = start;
    exam.window_end_at = end;
    exam.lifecycle_status = APTITUDE_LIFECYCLE_STATUS.SCHEDULED;
    exam.status = EXAM_STATUS.PUBLISHED;
  } else if (normalizedAction === "open") {
    if (activeQuestions.length === 0) {
      throw new BadRequestError("Cannot open an aptitude test with zero active questions");
    }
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
    action: `APTITUDE_${normalizedAction.toUpperCase()}`,
    changedFields: ["lifecycle_status", "status"],
    metadata: { lifecycle_status: exam.lifecycle_status },
  });

  return exam;
}

export async function verifyStudentEligibilityForExam(exam, studentId, applicationId, actor) {
  if (!actor || actor.role !== "Student") {
    throw new UnauthorizedError("Only students can take aptitude tests");
  }
  if (String(actor.userId) !== String(studentId)) {
    throw new UnauthorizedError("Cross-student access is forbidden");
  }

  const actorInst = getActorInstituteId(actor);
  if (exam.institute_id && actorInst && String(exam.institute_id) !== String(actorInst)) {
    throw new UnauthorizedError("Cross-institute aptitude access is forbidden");
  }

  let application = null;
  if (applicationId) {
    application = await tbl_application.findById(toObjectId(applicationId, "application_id")).lean();
    if (!application) throw new NotFoundError("Application not found");
    if (String(application.student_id) !== String(studentId)) {
      throw new UnauthorizedError("Application does not belong to this student");
    }
    if (exam.job_id && application.job_id && String(application.job_id) !== String(exam.job_id)) {
      throw new BadRequestError("Application does not belong to this job");
    }
    if (
      exam.placement_drive_id &&
      application.placement_drive_id &&
      String(application.placement_drive_id) !== String(exam.placement_drive_id)
    ) {
      throw new BadRequestError("Application does not belong to this placement drive");
    }
    const blockedStatuses = new Set(["Withdrawn", "Rejected", "WITHDRAWN", "REJECTED"]);
    if (
      blockedStatuses.has(application.application_status) ||
      blockedStatuses.has(application.canonical_status) ||
      application.eligibility_status === "ineligible"
    ) {
      throw new UnauthorizedError("Student is not eligible to take this aptitude test");
    }
  } else if (exam.placement_drive_id) {
    const drive = await PlacementDrive.findOne({
      _id: exam.placement_drive_id,
      is_deleted: { $ne: true },
    }).lean();
    if (!drive) throw new NotFoundError("Placement drive not found");
    const reg = (drive.registrations || []).find((r) => String(r.student_id) === String(studentId));
    if (!reg || reg.status === "CANCELLED" || reg.status === "WITHDRAWN") {
      throw new UnauthorizedError("Student is not eligible/registered for this placement drive");
    }
  }

  return application;
}

function sanitizeQuestionsForStudent(questions = [], { randomizeQuestions = false, randomizeOptions = false } = {}) {
  let list = questions
    .filter((q) => q.is_active !== false)
    .map((q) => ({
      _id: q._id,
      questionText: q.questionText,
      questionType: q.questionType || "single",
      marks: q.marks ?? 1,
      negative_marks: q.negative_marks ?? 0,
      order: q.order,
      options: (q.options || []).map((o) => ({
        _id: o._id,
        optionText: o.optionText,
      })),
    }));

  if (randomizeOptions) {
    list = list.map((q) => ({
      ...q,
      options: [...q.options].sort(() => Math.random() - 0.5),
    }));
  }
  if (randomizeQuestions) {
    list = [...list].sort(() => Math.random() - 0.5);
  }
  return list;
}

export async function getStudentAptitudeOverview(examId, { applicationId } = {}, actor) {
  const exam = await tbl_exam.findById(toObjectId(examId, "examId")).lean();
  if (!exam) throw new NotFoundError("Aptitude test not found");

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
      subject: exam.subject,
      instructions: exam.instructions,
      duration_minutes: exam.timeLimit,
      noOfQuestion: exam.noOfQuestion,
      total_marks: exam.total_marks,
      passing_marks: exam.passing_marks,
      passing_percentage: exam.passing_percentage,
      negative_marking_enabled: exam.negative_marking_enabled,
      default_negative_marks: exam.default_negative_marks,
      max_attempts: exam.max_attempts,
      window_start_at: exam.window_start_at,
      window_end_at: exam.window_end_at,
      lifecycle_status: exam.lifecycle_status,
      result_visibility: exam.result_visibility,
    },
    attempts: attempts.map((a) => ({
      _id: a._id,
      attempt_number: a.attempt_number,
      status: a.status,
      started_at: a.proctoring?.startedAt || a.createdAt,
      submitted_at: a.proctoring?.submittedAt || null,
      expires_at: a.expires_at,
      submission_reason: a.submission_reason || null,
      result: canShowResult(a)
        ? {
            score: a.final_score ?? a.score,
            max_score: a.max_score,
            percentage: a.percentage,
            passed: a.passed,
            correct_count: a.correct_count,
            incorrect_count: a.incorrect_count,
            unanswered_count: a.unanswered_count,
          }
        : null,
    })),
  };
}

export async function startAptitudeAttempt(examId, { applicationId } = {}, actor) {
  const exam = await tbl_exam.findById(toObjectId(examId, "examId")).lean();
  if (!exam) throw new NotFoundError("Aptitude test not found");

  await verifyStudentEligibilityForExam(exam, actor.userId, applicationId, actor);

  if (
    exam.lifecycle_status === APTITUDE_LIFECYCLE_STATUS.CANCELLED ||
    exam.lifecycle_status === APTITUDE_LIFECYCLE_STATUS.EXPIRED
  ) {
    throw new BadRequestError(`Aptitude round is ${exam.lifecycle_status.toLowerCase()} and cannot be started`);
  }
  if (
    exam.lifecycle_status !== APTITUDE_LIFECYCLE_STATUS.OPEN &&
    exam.lifecycle_status !== APTITUDE_LIFECYCLE_STATUS.IN_PROGRESS &&
    exam.lifecycle_status !== APTITUDE_LIFECYCLE_STATUS.SCHEDULED
  ) {
    throw new BadRequestError("Aptitude round is not open for attempts");
  }

  const now = new Date();
  if (exam.window_start_at && now < new Date(exam.window_start_at)) {
    throw new BadRequestError("Aptitude test has not opened yet");
  }
  if (exam.window_end_at && now > new Date(exam.window_end_at)) {
    throw new BadRequestError("Aptitude test window has expired");
  }

  const studentObjectId = toObjectId(actor.userId, "studentId");
  const existingAttempts = await tbl_paper
    .find({ exam_id: String(exam._id), student_id: studentObjectId })
    .sort({ attempt_number: -1 })
    .lean();

  const activeAttempt = existingAttempts.find((a) => a.status === "in_progress");
  if (activeAttempt) {
    throw new ConflictError("An active attempt is already in progress");
  }

  const maxAttempts = Number(exam.max_attempts || 1);
  if (existingAttempts.length >= maxAttempts) {
    throw new BadRequestError(`Maximum attempt limit (${maxAttempts}) reached`);
  }

  const sanitizedQuestions = sanitizeQuestionsForStudent(exam.questions, {
    randomizeQuestions: exam.randomize_questions,
    randomizeOptions: exam.randomize_options,
  });
  if (sanitizedQuestions.length === 0) {
    throw new BadRequestError("No active questions configured for this aptitude test");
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
    question_order: sanitizedQuestions.map((q) => String(q._id)),
    answers: [],
    status: "in_progress",
    evaluation_status: "pending",
    proctoring: { startedAt: now },
  });

  if (applicationId && typeof tbl_application.updateOne === "function") {
    await tbl_application.updateOne(
      { _id: toObjectId(applicationId, "application_id"), student_id: studentObjectId },
      { $set: { round_status: "in_progress" } },
    );
  }

  await writeAptitudeAudit({
    actor,
    targetId: attempt._id,
    targetModel: "tbl_paper",
    instituteId: exam.institute_id,
    companyId: exam.company_id,
    action: "APTITUDE_ATTEMPT_STARTED",
    metadata: { exam_id: String(exam._id), attempt_number: attempt.attempt_number },
  });

  return {
    attempt_id: String(attempt._id),
    attempt_number: attempt.attempt_number,
    started_at: now,
    expires_at: expiresAt,
    questions: sanitizedQuestions,
  };
}

function validateAndNormalizeAttemptAnswers(exam, rawAnswers = []) {
  const activeQuestions = (exam?.questions || []).filter((q) => q.is_active !== false);
  const questionMap = new Map(activeQuestions.map((q) => [String(q._id), q]));

  return (Array.isArray(rawAnswers) ? rawAnswers : [])
    .filter((a) => a && a.question_id)
    .map((a) => {
      const qId = String(a.question_id);
      const question = questionMap.get(qId);
      if (!question) {
        throw new BadRequestError(`Question '${qId}' does not belong to this active test`);
      }

      const rawSelected = Array.isArray(a.selectedOption)
        ? a.selectedOption.map((s) => String(s).trim()).filter(Boolean)
        : [];
      const uniqueSelected = [...new Set(rawSelected)];

      if ((question.questionType || "single") === "single" && uniqueSelected.length > 1) {
        throw new BadRequestError("Single-answer MCQ allows only one selected option");
      }

      const validOptionIds = new Set((question.options || []).map((o) => String(o._id)));
      const validOptionTexts = new Set((question.options || []).map((o) => String(o.optionText)));
      for (const sel of uniqueSelected) {
        if (!validOptionIds.has(sel) && !validOptionTexts.has(sel)) {
          throw new BadRequestError(`Option '${sel}' does not belong to question '${qId}'`);
        }
      }

      return {
        question_id: qId,
        selectedOption: uniqueSelected,
      };
    });
}

export async function updateAptitudeRoundConfig(examId, payload = {}, actor) {
  const exam = await tbl_exam.findById(toObjectId(examId, "examId"));
  if (!exam) throw new NotFoundError("Assessment test not found");
  authorizeAptitudeManager(exam, actor);

  const updates = validateAptitudeConfigPayload(payload, { partial: true });
  Object.assign(exam, updates);
  if (exam.passing_marks > exam.total_marks && exam.total_marks > 0) {
    throw new BadRequestError("passing_marks cannot exceed total_marks");
  }
  exam.exam_version = (exam.exam_version || 1) + 1;
  await exam.save();

  await writeAptitudeAudit({
    actor,
    targetId: exam._id,
    instituteId: exam.institute_id,
    companyId: exam.company_id,
    action: `${exam.assessment_kind || "APTITUDE"}_CONFIG_UPDATED`,
    changedFields: Object.keys(updates),
  });
  return exam;
}

export async function reorderAptitudeQuestions(examId, orderedQuestionIds = [], actor) {
  const exam = await tbl_exam.findById(toObjectId(examId, "examId"));
  if (!exam) throw new NotFoundError("Assessment test not found");
  authorizeAptitudeManager(exam, actor);

  if (!Array.isArray(orderedQuestionIds) || orderedQuestionIds.length !== (exam.questions || []).length) {
    throw new BadRequestError("ordered_question_ids must include all questions in the test");
  }
  const byId = new Map(exam.questions.map((q) => [String(q._id), q]));
  const reordered = [];
  const seen = new Set();
  for (let i = 0; i < orderedQuestionIds.length; i += 1) {
    const idStr = String(orderedQuestionIds[i]);
    if (seen.has(idStr) || !byId.has(idStr)) {
      throw new BadRequestError(`Invalid or duplicate question ID '${idStr}'`);
    }
    seen.add(idStr);
    const q = byId.get(idStr);
    q.order = i + 1;
    reordered.push(q);
  }
  exam.questions = reordered;
  exam.exam_version = (exam.exam_version || 1) + 1;
  await exam.save();

  await writeAptitudeAudit({
    actor,
    targetId: exam._id,
    instituteId: exam.institute_id,
    companyId: exam.company_id,
    action: `${exam.assessment_kind || "APTITUDE"}_QUESTIONS_REORDERED`,
    changedFields: ["questions"],
  });
  return exam;
}

export async function toggleAptitudeQuestionActive(examId, questionId, isActive, actor) {
  return updateAptitudeQuestion(examId, questionId, { is_active: Boolean(isActive) }, actor);
}

export async function importQuestionsFromExistingTest(targetExamId, sourceExamId, questionIds = [], actor) {
  const targetExam = await tbl_exam.findById(toObjectId(targetExamId, "targetExamId"));
  if (!targetExam) throw new NotFoundError("Target test not found");
  authorizeAptitudeManager(targetExam, actor);

  const sourceExam = await tbl_exam.findById(toObjectId(sourceExamId, "sourceExamId")).lean();
  if (!sourceExam) throw new NotFoundError("Source question bank test not found");
  authorizeAptitudeManager(sourceExam, actor);

  if (
    targetExam.institute_id &&
    sourceExam.institute_id &&
    String(targetExam.institute_id) !== String(sourceExam.institute_id)
  ) {
    throw new UnauthorizedError("Cannot import questions from another institute");
  }

  const wantedSet = Array.isArray(questionIds) && questionIds.length > 0
    ? new Set(questionIds.map(String))
    : null;

  const imported = (sourceExam.questions || [])
    .filter((q) => q.is_active !== false && (!wantedSet || wantedSet.has(String(q._id))))
    .map((q, idx) => ({
      questionText: q.questionText,
      questionType: q.questionType || "single",
      difficulty: q.difficulty || "medium",
      marks: q.marks ?? 1,
      negative_marks: q.negative_marks ?? 0,
      explanation: q.explanation || "",
      is_active: true,
      order: (targetExam.questions?.length || 0) + idx + 1,
      options: (q.options || []).map((o) => ({
        _id: new mongoose.Types.ObjectId(),
        optionText: o.optionText,
        isCorrect: Boolean(o.isCorrect),
      })),
    }));

  if (imported.length === 0) {
    throw new BadRequestError("No matching active questions found to import");
  }

  targetExam.questions.push(...imported);
  if (!Array.isArray(targetExam.source_question_bank_ids)) {
    targetExam.source_question_bank_ids = [];
  }
  targetExam.source_question_bank_ids.push(sourceExam._id);
  recalculateExamTotals(targetExam);
  targetExam.exam_version = (targetExam.exam_version || 1) + 1;
  await targetExam.save();

  await writeAptitudeAudit({
    actor,
    targetId: targetExam._id,
    instituteId: targetExam.institute_id,
    companyId: targetExam.company_id,
    action: `${targetExam.assessment_kind || "APTITUDE"}_QUESTIONS_IMPORTED`,
    changedFields: ["questions", "noOfQuestion", "total_marks"],
    metadata: { source_exam_id: String(sourceExam._id), imported_count: imported.length },
  });

  return targetExam;
}

export async function saveAptitudeAnswers(attemptId, answers = [], actor) {
  const attempt = await tbl_paper.findById(toObjectId(attemptId, "attemptId"));
  if (!attempt) throw new NotFoundError("Attempt not found");

  if (!actor || actor.role !== "Student" || String(attempt.student_id) !== String(actor.userId)) {
    throw new UnauthorizedError("Not authorized to modify this attempt");
  }
  if (attempt.status !== "in_progress") {
    throw new ConflictError("Submitted attempt cannot be modified");
  }
  if (attempt.expires_at && new Date() > new Date(attempt.expires_at)) {
    // Auto-submit on expiry when configured
    const exam = await tbl_exam.findById(attempt.exam_id).lean();
    if (exam?.auto_submit_on_timeout !== false) {
      await submitAptitudeAttempt(attemptId, { submission_reason: APTITUDE_SUBMISSION_REASONS.TIMEOUT }, actor);
    }
    throw new BadRequestError("Attempt time has expired");
  }

  const exam = await tbl_exam.findById(attempt.exam_id).lean();
  if (!exam) throw new NotFoundError("Assessment test not found");

  const sanitizedAnswers = validateAndNormalizeAttemptAnswers(exam, answers);

  attempt.answers = sanitizedAnswers;
  await attempt.save();

  return { attempt_id: String(attempt._id), saved_count: sanitizedAnswers.length };
}

async function syncPipelineAndApplicationOnEvaluation(exam, attempt, evalResult, actor) {
  try {
    if (attempt.application_id && typeof tbl_application.findByIdAndUpdate === "function") {
      const nextRoundStatus = evalResult.passed ? "in_progress" : "eliminated";
      const nextAppStatus = evalResult.passed ? "Interview" : "Rejected";
      const updatedApp = await tbl_application.findByIdAndUpdate(
        attempt.application_id,
        {
          $set: {
            round_status: nextRoundStatus,
            application_status: nextAppStatus,
            final_result: evalResult.passed ? "pending" : "rejected",
          },
        },
        { new: true },
      );

      if (updatedApp && tbl_application_status_history && typeof tbl_application_status_history.create === "function") {
        const prefix = exam.assessment_kind === "MCQ" ? "MCQ" : "APTITUDE";
        await tbl_application_status_history.create({
          application_id: updatedApp._id,
          student_id: attempt.student_id,
          institute_id: exam.institute_id || null,
          previous_status: "Applied",
          new_status: evalResult.passed ? `${prefix}_COMPLETED` : `${prefix}_FAILED`,
          changed_by: actor?.userId ? toObjectId(actor.userId, "actorId") : attempt.student_id,
          changed_by_role: actor?.role || "System",
          reason: `${prefix} evaluation: ${evalResult.final_score}/${evalResult.max_score} (${evalResult.percentage}%)`,
        });
      }
    }

    if (exam.placement_drive_id && exam.stage_id && typeof PlacementDrive.updateOne === "function") {
      const setPayload = {
        "registrations.$.outcome": evalResult.passed ? "PENDING" : "REJECTED",
      };

      // Resolve next configured active stage dynamically from S5-10 / S7-01 sequence when passed
      if (evalResult.passed && typeof PlacementDrive.findById === "function") {
        const driveDoc = await PlacementDrive.findById(exam.placement_drive_id).select("recruitment_stages").lean();
        const activeStages = (driveDoc?.recruitment_stages || [])
          .filter((s) => s.active !== false && !s.is_archived)
          .sort((a, b) => (a.order || 0) - (b.order || 0));
        const currentIdx = activeStages.findIndex((s) => String(s.stage_id) === String(exam.stage_id));
        if (currentIdx !== -1 && currentIdx + 1 < activeStages.length) {
          const nextStage = activeStages[currentIdx + 1];
          setPayload["registrations.$.current_stage_id"] = nextStage.stage_id;
          setPayload["registrations.$.current_stage"] = nextStage.name;
        }
      }

      await PlacementDrive.updateOne(
        {
          _id: exam.placement_drive_id,
          "registrations.student_id": attempt.student_id,
        },
        {
          $set: setPayload,
          $push: {
            "registrations.$.stage_history": {
              stage_id: exam.stage_id,
              stage_name: exam.title,
              status: evalResult.passed ? "PASSED" : "FAILED",
              updated_at: new Date(),
              notes: `Score ${evalResult.final_score}/${evalResult.max_score} (${evalResult.percentage}%)`,
            },
          },
        },
      );
    }
  } catch {
    // Non-fatal pipeline sync
  }
}

export async function submitAptitudeAttempt(attemptId, { answers, submission_reason } = {}, actor) {
  const attempt = await tbl_paper.findById(toObjectId(attemptId, "attemptId"));
  if (!attempt) throw new NotFoundError("Attempt not found");

  if (!actor || actor.role !== "Student" || String(attempt.student_id) !== String(actor.userId)) {
    throw new UnauthorizedError("Not authorized to submit this attempt");
  }
  if (attempt.status !== "in_progress") {
    throw new ConflictError("Attempt has already been submitted");
  }

  const exam = await tbl_exam.findById(attempt.exam_id).lean();
  if (!exam) throw new NotFoundError("Aptitude test not found");

  if (Array.isArray(answers)) {
    attempt.answers = validateAndNormalizeAttemptAnswers(exam, answers);
  }

  const now = new Date();
  const isTimedOut = attempt.expires_at && now > new Date(attempt.expires_at);
  const reason = isTimedOut
    ? APTITUDE_SUBMISSION_REASONS.TIMEOUT
    : submission_reason || APTITUDE_SUBMISSION_REASONS.MANUAL;

  const evalResult = calculateAttemptEvaluation(exam, attempt.answers);

  attempt.status = "evaluated";
  attempt.submission_reason = reason;
  attempt.score = evalResult.final_score;
  attempt.final_score = evalResult.final_score;
  attempt.positive_marks = evalResult.positive_marks;
  attempt.negative_marks = evalResult.negative_marks;
  attempt.max_score = evalResult.max_score;
  attempt.percentage = evalResult.percentage;
  attempt.correct_count = evalResult.correct_count;
  attempt.incorrect_count = evalResult.incorrect_count;
  attempt.unanswered_count = evalResult.unanswered_count;
  attempt.passed = evalResult.passed;
  attempt.evaluation_status = "evaluated";
  attempt.evaluated_at = now;
  attempt.result_published = exam.result_visibility === APTITUDE_RESULT_VISIBILITY.IMMEDIATE;
  if (attempt.result_published) attempt.result_published_at = now;
  attempt.proctoring = {
    ...(attempt.proctoring || {}),
    submittedAt: now,
    autoSubmitted: isTimedOut,
    autoSubmitReason: isTimedOut ? "timeout" : undefined,
  };
  await attempt.save();

  await syncPipelineAndApplicationOnEvaluation(exam, attempt, evalResult, actor);

  try {
    if (attempt.application_id && typeof dispatchApplicationNotification === "function") {
      await dispatchApplicationNotification({
        eventType: "APPLICATION_STAGE_CHANGED",
        studentId: attempt.student_id,
        applicationId: attempt.application_id,
        driveId: exam.placement_drive_id || null,
        instituteId: exam.institute_id || null,
        title: `Aptitude Submitted: ${exam.title}`,
        message: "Your aptitude round attempt has been submitted successfully.",
      });
    }
  } catch {
    // Non-fatal notification
  }

  await writeAptitudeAudit({
    actor,
    targetId: attempt._id,
    targetModel: "tbl_paper",
    instituteId: exam.institute_id,
    companyId: exam.company_id,
    action: "APTITUDE_ATTEMPT_SUBMITTED",
    metadata: {
      exam_id: String(exam._id),
      submission_reason: reason,
      final_score: evalResult.final_score,
      passed: evalResult.passed,
    },
  });

  import("../readiness/readiness.service.js")
    .then(({ enqueueReadinessRecalculation }) =>
      enqueueReadinessRecalculation({
        studentId: attempt.student_id,
        instituteId: exam.institute_id || null,
        triggerSource: "APTITUDE_ATTEMPT_SUBMITTED",
        idempotencyKey: `aptitude_submit:${String(attempt._id)}`,
      }),
    )
    .catch(() => {});

  return {
    attempt_id: String(attempt._id),
    status: attempt.status,
    submission_reason: reason,
    submitted_at: now,
    result_visible: Boolean(attempt.result_published),
    result: attempt.result_published ? evalResult : null,
  };
}

export async function evaluateAptitudeAttempt(attemptId, actor) {
  const attempt = await tbl_paper.findById(toObjectId(attemptId, "attemptId"));
  if (!attempt) throw new NotFoundError("Attempt not found");

  const exam = await tbl_exam.findById(attempt.exam_id).lean();
  if (!exam) throw new NotFoundError("Aptitude test not found");
  authorizeAptitudeManager(exam, actor);

  // Idempotent guard
  if (attempt.evaluation_status === "evaluated") {
    return {
      already_evaluated: true,
      attempt_id: String(attempt._id),
      final_score: attempt.final_score,
      percentage: attempt.percentage,
      passed: attempt.passed,
    };
  }

  const evalResult = calculateAttemptEvaluation(exam, attempt.answers);
  attempt.status = "evaluated";
  attempt.score = evalResult.final_score;
  attempt.final_score = evalResult.final_score;
  attempt.positive_marks = evalResult.positive_marks;
  attempt.negative_marks = evalResult.negative_marks;
  attempt.max_score = evalResult.max_score;
  attempt.percentage = evalResult.percentage;
  attempt.correct_count = evalResult.correct_count;
  attempt.incorrect_count = evalResult.incorrect_count;
  attempt.unanswered_count = evalResult.unanswered_count;
  attempt.passed = evalResult.passed;
  attempt.evaluation_status = "evaluated";
  attempt.evaluated_at = new Date();
  await attempt.save();

  await syncPipelineAndApplicationOnEvaluation(exam, attempt, evalResult, actor);

  await writeAptitudeAudit({
    actor,
    targetId: attempt._id,
    targetModel: "tbl_paper",
    instituteId: exam.institute_id,
    companyId: exam.company_id,
    action: "APTITUDE_ATTEMPT_EVALUATED",
    metadata: { final_score: evalResult.final_score, passed: evalResult.passed },
  });

  import("../readiness/readiness.service.js")
    .then(({ enqueueReadinessRecalculation }) =>
      enqueueReadinessRecalculation({
        studentId: attempt.student_id,
        instituteId: exam.institute_id || null,
        triggerSource: "APTITUDE_ATTEMPT_EVALUATED",
        idempotencyKey: `aptitude_eval:${String(attempt._id)}`,
      }),
    )
    .catch(() => {});

  return { already_evaluated: false, attempt_id: String(attempt._id), ...evalResult };
}

export async function publishAptitudeResults(examId, actor) {
  const exam = await tbl_exam.findById(toObjectId(examId, "examId"));
  if (!exam) throw new NotFoundError("Aptitude test not found");
  authorizeAptitudeManager(exam, actor);

  if (exam.lifecycle_status === APTITUDE_LIFECYCLE_STATUS.RESULT_PUBLISHED) {
    throw new ConflictError("Aptitude results have already been published");
  }

  const now = new Date();
  exam.lifecycle_status = APTITUDE_LIFECYCLE_STATUS.RESULT_PUBLISHED;
  exam.results_published_at = now;
  exam.results_published_by = actor.userId ? toObjectId(actor.userId, "actorId") : null;
  exam.exam_version = (exam.exam_version || 1) + 1;
  await exam.save();

  await tbl_paper.updateMany(
    { exam_id: String(exam._id), evaluation_status: "evaluated" },
    { $set: { result_published: true, result_published_at: now } },
  );

  try {
    if (exam.placement_drive_id && typeof dispatchDriveNotification === "function") {
      await dispatchDriveNotification({
        eventType: "DRIVE_STAGE_UPDATED",
        driveId: exam.placement_drive_id,
        instituteId: exam.institute_id || null,
        title: `Aptitude Results Published: ${exam.title}`,
        message: "Your aptitude round results are now available.",
      });
    }
  } catch {
    // Non-fatal notification
  }

  await writeAptitudeAudit({
    actor,
    targetId: exam._id,
    instituteId: exam.institute_id,
    companyId: exam.company_id,
    action: "APTITUDE_RESULTS_PUBLISHED",
    changedFields: ["lifecycle_status", "results_published_at"],
  });

  return { published: true, published_at: now, exam_id: String(exam._id) };
}

export async function getAptitudeDashboardStats(examId, actor) {
  const exam = await tbl_exam.findById(toObjectId(examId, "examId")).lean();
  if (!exam) throw new NotFoundError("Aptitude test not found");
  authorizeAptitudeManager(exam, actor);

  const attempts = await tbl_paper
    .find({ exam_id: String(exam._id) })
    .populate("student_id", "student_name email")
    .sort({ createdAt: -1 })
    .lean();

  const submitted = attempts.filter((a) => a.status !== "in_progress");
  const evaluated = attempts.filter((a) => a.evaluation_status === "evaluated");
  const passed = evaluated.filter((a) => a.passed === true);
  const failed = evaluated.filter((a) => a.passed === false);
  const scores = evaluated.map((a) => Number(a.final_score ?? a.score ?? 0));

  const averageScore =
    scores.length > 0 ? Math.round((scores.reduce((s, n) => s + n, 0) / scores.length) * 100) / 100 : 0;
  const highestScore = scores.length > 0 ? Math.max(...scores) : 0;
  const lowestScore = scores.length > 0 ? Math.min(...scores) : 0;
  const passPercentage = evaluated.length > 0 ? Math.round((passed.length / evaluated.length) * 10000) / 100 : 0;

  // Question-level analytics (without exposing individual student answers)
  const questionAnalytics = (exam.questions || []).map((q) => {
    const qId = String(q._id);
    const correctIds = new Set((q.options || []).filter((o) => o.isCorrect).map((o) => String(o._id)));
    const correctTexts = new Set((q.options || []).filter((o) => o.isCorrect).map((o) => String(o.optionText)));
    let correct = 0;
    let incorrect = 0;
    let unanswered = 0;
    let totalMarks = 0;

    for (const att of evaluated) {
      const ans = (att.answers || []).find((a) => String(a.question_id) === qId);
      const selected = ans?.selectedOption || [];
      if (selected.length === 0) {
        unanswered += 1;
      } else if (
        selected.length === correctIds.size &&
        selected.every((s) => correctIds.has(s) || correctTexts.has(s))
      ) {
        correct += 1;
        totalMarks += Number(q.marks ?? 1);
      } else {
        incorrect += 1;
        if (exam.negative_marking_enabled) {
          totalMarks -= Number(q.negative_marks) > 0 ? Number(q.negative_marks) : Number(exam.default_negative_marks || 0);
        }
      }
    }

    const totalAttempted = evaluated.length;
    return {
      question_id: qId,
      questionText: q.questionText,
      attempts: totalAttempted,
      correct,
      incorrect,
      unanswered,
      accuracyPercentage: totalAttempted > 0 ? Math.round((correct / totalAttempted) * 10000) / 100 : 0,
      averageMarks: totalAttempted > 0 ? Math.round((totalMarks / totalAttempted) * 100) / 100 : 0,
    };
  });

  let totalEligible = attempts.length;
  if (exam.placement_drive_id) {
    const drive = await PlacementDrive.findById(exam.placement_drive_id).select("registrations").lean();
    if (drive?.registrations) {
      totalEligible = drive.registrations.filter((r) => r.status !== "CANCELLED" && r.status !== "WITHDRAWN").length;
    }
  }

  return {
    exam,
    stats: {
      totalEligible,
      totalStarted: attempts.length,
      totalSubmitted: submitted.length,
      pending: attempts.filter((a) => a.status === "in_progress").length,
      evaluated: evaluated.length,
      passed: passed.length,
      failed: failed.length,
      passPercentage,
      averageScore,
      highestScore,
      lowestScore,
    },
    questionAnalytics,
    attempts,
  };
}
