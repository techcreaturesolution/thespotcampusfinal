import mongoose from "mongoose";
import tbl_exam from "../exam/exam.model.js";
import tbl_paper from "../exam/paper.model.js";
import tbl_prep_question from "../preparation/question/question.model.js";
import tbl_notification from "../notifications/notification.model.js";
import tbl_audit_log from "../audit/auditLog.model.js";
import {
  tbl_trainer_profile,
  tbl_training_batch,
  tbl_training_enrollment,
  tbl_training_program,
} from "./training.model.js";
import { toObjectId } from "../exam/aptitude.service.js";
import { APTITUDE_LIFECYCLE_STATUS, EXAM_STATUS } from "../../utils/constants.js";
import {
  cancelPendingTrainingRemindersByEntity,
  dispatchTrainingNotification,
} from "./trainingNotification.service.js";
import { enqueueReadinessRecalculation } from "../readiness/readiness.service.js";

const MANAGER_ROLES = new Set(["Admin", "TPO", "College", "Faculty"]);
const ACTIVE_ENROLLMENT_STATUSES = ["ENROLLED", "CONFIRMED", "ACTIVE", "IN_PROGRESS", "COMPLETED"];
const AUTO_GRADABLE_TYPES = new Set(["single", "multiple", "true_false", "fill_blank"]);
const MANUAL_TYPES = new Set(["short_answer", "descriptive", "practical"]);

function httpError(statusCode, message, code = null) {
  const err = new Error(message);
  err.statusCode = statusCode;
  if (code) err.code = code;
  return err;
}

function isModelActive(model, method = "findOne") {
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
  if (!MANAGER_ROLES.has(actor.role)) {
    throw httpError(403, "Only Admin, TPO, College, or Faculty can manage training assessments");
  }
  const inst = payload.institute_id || payload.instituteId || actor.instituteId || actor.collegeId || null;
  if (actor.role !== "Admin" && !inst) {
    throw httpError(403, "Institute scope is not configured");
  }
  if (actor.role !== "Admin" && actor.instituteId && payload.institute_id && String(payload.institute_id) !== String(actor.instituteId)) {
    throw httpError(403, "Cross-institute training assessment access denied");
  }
  return inst ? toObjectId(inst, "institute_id") : null;
}

async function sendNotificationSafe({ userId, title, message, meta = {} }) {
  if (!userId || !isModelActive(tbl_notification, "create")) return;
  try {
    await tbl_notification.create({
      user_id: userId,
      title,
      message,
      type: "INFO",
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
      entity_type: "TRAINING_ASSESSMENT",
      entity_id: targetId ? String(targetId) : null,
      details,
    });
  } catch {
    // Non-blocking
  }
}

async function assertBatchAndTrainerAccess({ trainingProgramId = null, trainingBatchId = null, actor = {}, instituteId = null }) {
  if (trainingProgramId && isModelActive(tbl_training_program, "findById")) {
    const program = await resolveQuery(tbl_training_program.findById(trainingProgramId));
    if (!program || program.is_deleted) throw httpError(404, "Training program not found");
    if (actor.role !== "Admin" && instituteId && program.institute_id && String(program.institute_id) !== String(instituteId)) {
      throw httpError(403, "Cross-institute training program access denied");
    }
  }
  if (trainingBatchId && isModelActive(tbl_training_batch, "findById")) {
    const batch = await resolveQuery(tbl_training_batch.findById(trainingBatchId));
    if (!batch || batch.is_deleted) throw httpError(404, "Training batch not found");
    if (actor.role !== "Admin" && instituteId && batch.institute_id && String(batch.institute_id) !== String(instituteId)) {
      throw httpError(403, "Cross-institute training batch access denied");
    }
    if (trainingProgramId && String(batch.program_id) !== String(trainingProgramId)) {
      throw httpError(400, "Selected batch does not belong to the chosen training program");
    }
    if (actor.role === "Faculty") {
      const uid = String(actor.userId || "");
      const trainerProfiles = isModelActive(tbl_trainer_profile, "find")
        ? await resolveQuery(tbl_trainer_profile.find({ user_id: actor.userId }))
        : [];
      const trainerIds = new Set([uid, ...trainerProfiles.map((p) => String(p._id))]);
      const assignedIds = new Set([
        ...(batch.assigned_trainer_id ? [String(batch.assigned_trainer_id)] : []),
        ...(batch.assigned_trainer_ids || []).map((id) => String(id)),
      ]);
      const isAssigned = [...trainerIds].some((id) => assignedIds.has(id));
      if (!isAssigned) {
        throw httpError(403, "Trainer is not authorized for this training batch");
      }
    }
    return batch;
  }
  return null;
}

export async function createTrainingAssessment(payload = {}, actor = {}) {
  const instituteId = resolveInstituteId(actor, payload);
  if (!payload.title || !String(payload.title).trim()) {
    throw httpError(400, "Assessment title is required");
  }
  const duration = Number(payload.duration_minutes ?? payload.timeLimit ?? 60);
  if (!Number.isFinite(duration) || duration <= 0 || duration > 360) {
    throw httpError(400, "Duration must be between 1 and 360 minutes");
  }
  const totalMarks = Number(payload.total_marks ?? 100);
  const passingMarks = Number(payload.passing_marks ?? 0);
  if (!Number.isFinite(totalMarks) || totalMarks < 1) {
    throw httpError(400, "total_marks must be >= 1");
  }
  if (!Number.isFinite(passingMarks) || passingMarks < 0 || passingMarks > totalMarks) {
    throw httpError(400, "passing_marks must be between 0 and total_marks");
  }

  const startAt = payload.window_start_at ? new Date(payload.window_start_at) : null;
  const endAt = payload.window_end_at ? new Date(payload.window_end_at) : null;
  if (startAt && Number.isNaN(startAt.getTime())) throw httpError(400, "Invalid window_start_at");
  if (endAt && Number.isNaN(endAt.getTime())) throw httpError(400, "Invalid window_end_at");
  if (startAt && endAt && endAt <= startAt) {
    throw httpError(400, "window_end_at must be later than window_start_at");
  }

  const trainingProgramId = payload.training_program_id
    ? toObjectId(payload.training_program_id, "training_program_id")
    : null;
  const trainingBatchId = payload.training_batch_id
    ? toObjectId(payload.training_batch_id, "training_batch_id")
    : null;

  await assertBatchAndTrainerAccess({ trainingProgramId, trainingBatchId, actor, instituteId });

  const questions = Array.isArray(payload.questions) ? payload.questions : [];
  const exam = await tbl_exam.create({
    institute_id: instituteId,
    module_scope: "TRAINING",
    training_program_id: trainingProgramId,
    training_batch_id: trainingBatchId,
    training_batch_ids: trainingBatchId ? [trainingBatchId] : [],
    training_category: payload.training_category || "KNOWLEDGE_ASSESSMENT",
    assessment_kind: payload.assessment_kind || "MCQ",
    evaluation_method: payload.evaluation_method || "AUTO",
    assigned_evaluator_id: payload.assigned_evaluator_id
      ? toObjectId(payload.assigned_evaluator_id, "assigned_evaluator_id")
      : null,
    delivery_mode: payload.delivery_mode || "ONLINE",
    location_or_link: payload.location_or_link || "",
    title: String(payload.title).trim(),
    subject: payload.subject || payload.training_category || "Training Assessment",
    description: payload.description || "",
    instructions: payload.instructions || "",
    noOfQuestion: questions.length || Number(payload.noOfQuestion || 1),
    questions,
    rubric_criteria: Array.isArray(payload.rubric_criteria) ? payload.rubric_criteria : [],
    timeLimit: Math.round(duration),
    total_marks: totalMarks,
    passing_marks: passingMarks,
    passingScore: passingMarks,
    negative_marking_enabled: Boolean(payload.negative_marking_enabled),
    default_negative_marks: Number(payload.default_negative_marks || 0),
    randomize_questions: Boolean(payload.randomize_questions),
    randomize_options: Boolean(payload.randomize_options),
    max_attempts: Math.max(1, Number(payload.max_attempts || 1)),
    window_start_at: startAt,
    window_end_at: endAt,
    result_visibility: payload.result_visibility || "PUBLISHED_ONLY",
    status: EXAM_STATUS.DRAFT,
    lifecycle_status: APTITUDE_LIFECYCLE_STATUS.CONFIGURED,
    created_by: actor.userId ? toObjectId(actor.userId, "userId") : null,
  });

  await writeAuditSafe({
    actor,
    action: "TRAINING_ASSESSMENT_CREATED",
    targetId: exam._id,
    details: { title: exam.title, training_batch_id: trainingBatchId },
  });

  return exam;
}

export async function listTrainingAssessments(query = {}, actor = {}) {
  const instituteId = resolveInstituteId(actor, query);
  const filter = { module_scope: "TRAINING" };
  if (instituteId) filter.institute_id = instituteId;
  if (query.training_program_id) {
    filter.training_program_id = toObjectId(query.training_program_id, "training_program_id");
  }
  if (query.training_batch_id) {
    const bId = toObjectId(query.training_batch_id, "training_batch_id");
    filter.$or = [{ training_batch_id: bId }, { training_batch_ids: bId }];
  }
  if (query.training_category) filter.training_category = query.training_category;
  if (query.lifecycle_status) filter.lifecycle_status = query.lifecycle_status;

  let exams = await resolveQuery(tbl_exam.find(filter).sort({ createdAt: -1 }));
  if (actor.role === "Faculty" && isModelActive(tbl_training_batch, "find")) {
    const uid = String(actor.userId || "");
    const trainerProfiles = isModelActive(tbl_trainer_profile, "find")
      ? await resolveQuery(tbl_trainer_profile.find({ user_id: actor.userId }))
      : [];
    const trainerIds = new Set([uid, ...trainerProfiles.map((p) => String(p._id))]);
    const batches = await resolveQuery(
      tbl_training_batch.find({
        is_deleted: { $ne: true },
        $or: [
          { assigned_trainer_id: { $in: [...trainerIds].filter((id) => mongoose.Types.ObjectId.isValid(id)) } },
          { assigned_trainer_ids: { $in: [...trainerIds].filter((id) => mongoose.Types.ObjectId.isValid(id)) } },
        ],
      }),
    );
    const allowedBatchIds = new Set(batches.map((b) => String(b._id)));
    exams = exams.filter(
      (e) =>
        String(e.created_by || "") === uid ||
        allowedBatchIds.has(String(e.training_batch_id || "")) ||
        (e.training_batch_ids || []).some((bid) => allowedBatchIds.has(String(bid))),
    );
  }
  return { assessments: exams };
}

export async function addOrImportQuestionsToTrainingAssessment(examId, payload = {}, actor = {}) {
  const instituteId = resolveInstituteId(actor, payload);
  const exam = await tbl_exam.findById(toObjectId(examId, "examId"));
  if (!exam || exam.module_scope !== "TRAINING") throw httpError(404, "Training assessment not found");
  if (actor.role !== "Admin" && instituteId && exam.institute_id && String(exam.institute_id) !== String(instituteId)) {
    throw httpError(403, "Cross-institute assessment access denied");
  }
  if (exam.training_batch_id) {
    await assertBatchAndTrainerAccess({ trainingBatchId: exam.training_batch_id, actor, instituteId });
  }

  let addedCount = 0;
  // Option A: Import from Question Bank (tbl_prep_question)
  if (payload.from_question_bank && isModelActive(tbl_prep_question, "find")) {
    const qbFilter = {};
    if (Array.isArray(payload.question_ids) && payload.question_ids.length > 0) {
      qbFilter._id = { $in: payload.question_ids.map((id) => toObjectId(id, "question_id")) };
    }
    if (payload.subject_id) qbFilter.subject_id = toObjectId(payload.subject_id, "subject_id");
    if (payload.category) qbFilter.category = payload.category;
    if (payload.difficulty) qbFilter.difficulty = payload.difficulty;

    const qbQuestions = await resolveQuery(tbl_prep_question.find(qbFilter));
    const existingSourceIds = new Set(
      (exam.questions || []).map((q) => String(q.source_prep_question_id || "")),
    );
    for (const q of qbQuestions) {
      if (existingSourceIds.has(String(q._id))) continue;
      exam.questions.push({
        questionText: q.question_text,
        options: (q.options || []).map((o, idx) => ({
          optionText: o.text,
          isCorrect: o.is_correct === true || idx === q.correct_option_index,
        })),
        questionType: "single",
        difficulty: q.difficulty || "medium",
        marks: Number(payload.marks_per_question || 1),
        negative_marks: Number(payload.negative_marks || 0),
        explanation: q.explanation || "",
        order: exam.questions.length + 1,
        is_active: true,
        source_prep_question_id: q._id,
      });
      if (!exam.source_question_bank_ids.map(String).includes(String(q._id))) {
        exam.source_question_bank_ids.push(q._id);
      }
      addedCount += 1;
    }
  }

  // Option B: Direct questions
  if (Array.isArray(payload.questions) && payload.questions.length > 0) {
    for (const q of payload.questions) {
      if (!q.questionText || !String(q.questionText).trim()) {
        throw httpError(400, "questionText is required for every question");
      }
      exam.questions.push({
        questionText: String(q.questionText).trim(),
        options: Array.isArray(q.options) ? q.options : [],
        questionType: q.questionType || "single",
        accepted_answers: Array.isArray(q.accepted_answers) ? q.accepted_answers : [],
        difficulty: q.difficulty || "medium",
        marks: Number(q.marks ?? 1),
        negative_marks: Number(q.negative_marks ?? 0),
        explanation: q.explanation || "",
        order: exam.questions.length + 1,
        is_active: true,
      });
      addedCount += 1;
    }
  }

  exam.noOfQuestion = exam.questions.filter((q) => q.is_active !== false).length;
  if (typeof exam.save === "function") await exam.save();
  return { exam, addedCount };
}

export async function assignTrainingAssessment(examId, payload = {}, actor = {}) {
  const instituteId = resolveInstituteId(actor, payload);
  const exam = await tbl_exam.findById(toObjectId(examId, "examId"));
  if (!exam || exam.module_scope !== "TRAINING") throw httpError(404, "Training assessment not found");
  if (actor.role !== "Admin" && instituteId && exam.institute_id && String(exam.institute_id) !== String(instituteId)) {
    throw httpError(403, "Cross-institute assessment access denied");
  }

  const rawBatchIds = Array.isArray(payload.batch_ids)
    ? payload.batch_ids
    : payload.batch_id
      ? [payload.batch_id]
      : exam.training_batch_id
        ? [exam.training_batch_id]
        : [];
  if (rawBatchIds.length === 0) throw httpError(400, "At least one batch_id is required");

  const batchIds = rawBatchIds.map((id) => toObjectId(id, "batch_id"));
  for (const bId of batchIds) {
    await assertBatchAndTrainerAccess({
      trainingProgramId: exam.training_program_id,
      trainingBatchId: bId,
      actor,
      instituteId,
    });
  }

  const enrollments = isModelActive(tbl_training_enrollment, "find")
    ? await resolveQuery(
        tbl_training_enrollment.find({
          batch_id: { $in: batchIds },
          status: { $in: ACTIVE_ENROLLMENT_STATUSES },
        }),
      )
    : [];
  const activeStudentSet = new Set(enrollments.map((e) => String(e.student_id?._id || e.student_id)));

  let targetIds = [];
  if (Array.isArray(payload.student_ids) && payload.student_ids.length > 0) {
    for (const rawId of payload.student_ids) {
      const sid = String(toObjectId(rawId, "student_id"));
      if (!activeStudentSet.has(sid)) {
        throw httpError(400, `Student ${sid} is not actively assigned to the target batch`);
      }
      targetIds.push(sid);
    }
  } else {
    targetIds = [...activeStudentSet];
  }

  const existingSet = new Set((exam.assigned_candidate_ids || []).map(String));
  let assignedCount = 0;
  let skippedDuplicate = 0;
  for (const sid of targetIds) {
    if (existingSet.has(sid)) {
      skippedDuplicate += 1;
      continue;
    }
    existingSet.add(sid);
    exam.assigned_candidate_ids.push(toObjectId(sid, "student_id"));
    assignedCount += 1;

    await sendNotificationSafe({
      userId: sid,
      title: "New Training Assessment Assigned",
      message: `You have been assigned training assessment "${exam.title}".`,
      meta: { exam_id: String(exam._id) },
    });
  }

  const batchSet = new Set([...(exam.training_batch_ids || []).map(String), ...batchIds.map(String)]);
  exam.training_batch_ids = [...batchSet];
  if (!exam.training_batch_id) exam.training_batch_id = batchIds[0];
  if (typeof exam.save === "function") await exam.save();

  return { assignedCount, skippedDuplicate, totalAssigned: exam.assigned_candidate_ids.length };
}

export async function scheduleTrainingAssessment(examId, payload = {}, actor = {}) {
  const instituteId = resolveInstituteId(actor, payload);
  const exam = await tbl_exam.findById(toObjectId(examId, "examId"));
  if (!exam || exam.module_scope !== "TRAINING") throw httpError(404, "Training assessment not found");
  if (actor.role !== "Admin" && instituteId && exam.institute_id && String(exam.institute_id) !== String(instituteId)) {
    throw httpError(403, "Cross-institute assessment access denied");
  }

  const startAt = new Date(payload.window_start_at);
  const endAt = new Date(payload.window_end_at);
  if (Number.isNaN(startAt.getTime()) || Number.isNaN(endAt.getTime()) || endAt <= startAt) {
    throw httpError(400, "Valid window_start_at and window_end_at (end > start) are required");
  }

  // Batch scheduling conflict detection
  const batchId = exam.training_batch_id;
  if (batchId && isModelActive(tbl_exam, "find")) {
    const conflicts = await resolveQuery(
      tbl_exam.find({
        _id: { $ne: exam._id },
        module_scope: "TRAINING",
        training_batch_id: batchId,
        lifecycle_status: { $ne: "CANCELLED" },
        window_start_at: { $lt: endAt },
        window_end_at: { $gt: startAt },
      }),
    );
    if (conflicts.length > 0) {
      throw httpError(409, `Scheduling conflict with assessment "${conflicts[0].title}" for this batch`, "SCHEDULE_CONFLICT");
    }
  }

  const isReschedule = Boolean(exam.window_start_at || exam.window_end_at);
  exam.window_start_at = startAt;
  exam.window_end_at = endAt;
  if (payload.delivery_mode) exam.delivery_mode = payload.delivery_mode;
  if (payload.location_or_link !== undefined) exam.location_or_link = payload.location_or_link;
  if (payload.assigned_evaluator_id) {
    exam.assigned_evaluator_id = toObjectId(payload.assigned_evaluator_id, "assigned_evaluator_id");
  }
  exam.schedule_history = exam.schedule_history || [];
  exam.schedule_history.push({
    window_start_at: startAt,
    window_end_at: endAt,
    reason: payload.reason || (isReschedule ? "Rescheduled" : "Initial schedule"),
    changed_by: actor.userId ? toObjectId(actor.userId, "userId") : null,
    changed_at: new Date(),
  });
  if (typeof exam.save === "function") await exam.save();

  if (isReschedule) {
    await cancelPendingTrainingRemindersByEntity({
      relatedEntityId: exam._id,
      eventType: "TRAINING_SESSION_REMINDER",
    }).catch(() => {});
    for (const sid of exam.assigned_candidate_ids || []) {
      await sendNotificationSafe({
        userId: sid,
        title: "Training Assessment Rescheduled",
        message: `"${exam.title}" has been rescheduled to ${startAt.toLocaleString()}.`,
        meta: { exam_id: String(exam._id) },
      });
    }
  }

  const assignedRecips = (exam.assigned_candidate_ids || []).map((sid) => ({
    recipientId: String(sid),
    role: "Student",
  }));
  if (exam.institute_id && assignedRecips.length > 0 && startAt > new Date()) {
    const remindAt = new Date(startAt.getTime() - 60 * 60000);
    if (remindAt > new Date()) {
      await dispatchTrainingNotification({
        instituteId: exam.institute_id,
        eventType: "TRAINING_SESSION_REMINDER",
        category: "TRAINING_ASSESSMENT",
        priority: "HIGH",
        recipients: assignedRecips,
        title: `Assessment Reminder: ${exam.title}`,
        message: `"${exam.title}" starts at ${startAt.toLocaleString()}.`,
        deepLink: "/student/training",
        relatedEntityType: "ASSESSMENT",
        relatedEntityId: exam._id,
        idempotencyPrefix: `TRG_EXAM_REM_${exam._id}_${startAt.getTime()}`,
        scheduledFor: remindAt,
      }).catch(() => {});
    }
  }

  return exam;
}

export async function publishTrainingAssessment(examId, actor = {}) {
  const instituteId = resolveInstituteId(actor, {});
  const exam = await tbl_exam.findById(toObjectId(examId, "examId"));
  if (!exam || exam.module_scope !== "TRAINING") throw httpError(404, "Training assessment not found");
  if (actor.role !== "Admin" && instituteId && exam.institute_id && String(exam.institute_id) !== String(instituteId)) {
    throw httpError(403, "Cross-institute assessment access denied");
  }

  const hasQuestions = (exam.questions || []).some((q) => q.is_active !== false);
  const hasRubric = exam.evaluation_method === "RUBRIC" && (exam.rubric_criteria || []).length > 0;
  if (!hasQuestions && !hasRubric) {
    throw httpError(400, "Cannot publish assessment without active questions or rubric criteria");
  }

  exam.status = EXAM_STATUS.PUBLISHED;
  exam.lifecycle_status = APTITUDE_LIFECYCLE_STATUS.PUBLISHED;
  if (typeof exam.save === "function") await exam.save();

  await cancelPendingTrainingRemindersByEntity({
    relatedEntityId: exam._id,
    eventType: "TRAINING_SESSION_REMINDER",
  }).catch(() => {});

  for (const sid of exam.assigned_candidate_ids || []) {
    await sendNotificationSafe({
      userId: sid,
      title: "Training Assessment Published",
      message: `"${exam.title}" is now published and ready for your scheduled window.`,
      meta: { exam_id: String(exam._id) },
    });
  }
  return exam;
}

export async function cancelTrainingAssessment(examId, reason = "", actor = {}) {
  const instituteId = resolveInstituteId(actor, {});
  const exam = await tbl_exam.findById(toObjectId(examId, "examId"));
  if (!exam || exam.module_scope !== "TRAINING") throw httpError(404, "Training assessment not found");
  if (actor.role !== "Admin" && instituteId && exam.institute_id && String(exam.institute_id) !== String(instituteId)) {
    throw httpError(403, "Cross-institute assessment access denied");
  }

  exam.lifecycle_status = "CANCELLED";
  exam.status = EXAM_STATUS.DRAFT;
  if (typeof exam.save === "function") await exam.save();

  await cancelPendingTrainingRemindersByEntity({
    relatedEntityId: exam._id,
    eventType: "TRAINING_SESSION_REMINDER",
  }).catch(() => {});

  for (const sid of exam.assigned_candidate_ids || []) {
    await sendNotificationSafe({
      userId: sid,
      title: "Training Assessment Cancelled",
      message: `"${exam.title}" has been cancelled.${reason ? ` Reason: ${reason}` : ""}`,
      meta: { exam_id: String(exam._id) },
    });
  }
  return exam;
}

function sanitizeQuestionsForStudent(questions = []) {
  return questions
    .filter((q) => q.is_active !== false)
    .map((q) => ({
      _id: q._id,
      questionText: q.questionText,
      questionType: q.questionType,
      difficulty: q.difficulty,
      marks: q.marks,
      order: q.order,
      options: (q.options || []).map((o) => ({
        _id: o._id,
        optionText: o.optionText,
      })),
    }));
}

export async function getStudentTrainingAssessments(actor = {}, now = new Date()) {
  if (!actor || !actor.userId) throw httpError(401, "Authentication required");
  const studentId = toObjectId(actor.userId, "student_id");

  const exams = isModelActive(tbl_exam, "find")
    ? await resolveQuery(
        tbl_exam.find({
          module_scope: "TRAINING",
          lifecycle_status: { $in: [APTITUDE_LIFECYCLE_STATUS.PUBLISHED, APTITUDE_LIFECYCLE_STATUS.COMPLETED] },
          assigned_candidate_ids: studentId,
        }),
      )
    : [];

  const attempts = isModelActive(tbl_paper, "find")
    ? await resolveQuery(tbl_paper.find({ student_id: studentId }))
    : [];

  const nowMs = now.getTime();
  const assessments = exams.map((e) => {
    const myAttempts = attempts.filter((a) => String(a.exam_id) === String(e._id));
    const latest = myAttempts.sort((a, b) => (b.attempt_number || 1) - (a.attempt_number || 1))[0] || null;
    const isUpcoming = e.window_start_at && nowMs < new Date(e.window_start_at).getTime();
    const isMissed =
      e.window_end_at && nowMs > new Date(e.window_end_at).getTime() && myAttempts.length === 0;

    return {
      _id: e._id,
      title: e.title,
      training_category: e.training_category,
      training_program_id: e.training_program_id,
      training_batch_id: e.training_batch_id,
      instructions: e.instructions,
      timeLimit: e.timeLimit,
      total_marks: e.total_marks,
      passing_marks: e.passing_marks,
      max_attempts: e.max_attempts || 1,
      window_start_at: e.window_start_at,
      window_end_at: e.window_end_at,
      delivery_mode: e.delivery_mode,
      location_or_link: e.location_or_link,
      questions: sanitizeQuestionsForStudent(e.questions || []),
      attempts_used: myAttempts.length,
      latest_attempt: latest
        ? {
            _id: latest._id,
            status: latest.status,
            evaluation_status: latest.evaluation_status,
            result_published: latest.result_published,
            final_score: latest.result_published ? latest.final_score : null,
            percentage: latest.result_published ? latest.percentage : null,
            passed: latest.result_published ? latest.passed : null,
            trainer_feedback: latest.result_published ? latest.trainer_feedback || "" : null,
          }
        : null,
      participation_state: latest
        ? latest.status
        : isMissed
          ? "ABSENT"
          : isUpcoming
            ? "UPCOMING"
            : "NOT_STARTED",
    };
  });

  return { assessments };
}

export async function startTrainingAssessmentAttempt(examId, actor = {}, now = new Date()) {
  if (!actor || !actor.userId) throw httpError(401, "Authentication required");
  const studentId = toObjectId(actor.userId, "student_id");
  const exam = await resolveQuery(tbl_exam.findById(toObjectId(examId, "examId")));
  if (!exam || exam.module_scope !== "TRAINING") throw httpError(404, "Training assessment not found");
  if (exam.lifecycle_status !== APTITUDE_LIFECYCLE_STATUS.PUBLISHED) {
    throw httpError(403, "Assessment is not open for attempts");
  }
  const isAssigned = (exam.assigned_candidate_ids || []).map(String).includes(String(studentId));
  if (!isAssigned) {
    throw httpError(403, "You are not assigned to this training assessment");
  }
  if (exam.window_start_at && now < new Date(exam.window_start_at)) {
    throw httpError(403, "Assessment window has not started yet");
  }
  if (exam.window_end_at && now > new Date(exam.window_end_at)) {
    throw httpError(403, "Assessment window has closed");
  }

  const existingAttempts = isModelActive(tbl_paper, "find")
    ? await resolveQuery(tbl_paper.find({ exam_id: String(exam._id), student_id: studentId }))
    : [];
  const activeAttempt = existingAttempts.find((a) => a.status === "in_progress");
  if (activeAttempt) {
    throw httpError(409, "An active attempt is already in progress", "ACTIVE_ATTEMPT_EXISTS");
  }
  const nextAttemptNumber = existingAttempts.length + 1;
  if (nextAttemptNumber > (exam.max_attempts || 1)) {
    throw httpError(403, "Maximum attempt limit reached", "MAX_ATTEMPTS_REACHED");
  }

  let qList = (exam.questions || []).filter((q) => q.is_active !== false);
  if (exam.randomize_questions) {
    qList = [...qList].sort(() => Math.random() - 0.5);
  }
  const expiresAt = new Date(now.getTime() + (exam.timeLimit || 60) * 60000);

  const attempt = await tbl_paper.create({
    institute_id: exam.institute_id,
    exam_id: String(exam._id),
    training_batch_id: exam.training_batch_id || null,
    student_id: studentId,
    attempt_number: nextAttemptNumber,
    startTime: now,
    expires_at: expiresAt,
    status: "in_progress",
    question_order: qList.map((q) => String(q._id)),
    max_score: exam.total_marks || qList.reduce((s, q) => s + Number(q.marks || 1), 0),
    answers: [],
  });

  return {
    attempt,
    questions: sanitizeQuestionsForStudent(qList),
  };
}

export async function saveTrainingAssessmentAnswers(attemptId, answers = [], actor = {}) {
  if (!actor || !actor.userId) throw httpError(401, "Authentication required");
  const attempt = await tbl_paper.findById(toObjectId(attemptId, "attemptId"));
  if (!attempt) throw httpError(404, "Attempt not found");
  if (String(attempt.student_id) !== String(actor.userId)) {
    throw httpError(403, "Students can only update their own attempt");
  }
  if (attempt.status !== "in_progress") {
    throw httpError(403, "Submitted attempt cannot be modified");
  }
  attempt.answers = Array.isArray(answers) ? answers : [];
  if (typeof attempt.save === "function") await attempt.save();
  return attempt;
}

export async function submitTrainingAssessmentAttempt(attemptId, payload = {}, actor = {}, now = new Date()) {
  if (!actor || !actor.userId) throw httpError(401, "Authentication required");
  const attempt = await tbl_paper.findById(toObjectId(attemptId, "attemptId"));
  if (!attempt) throw httpError(404, "Attempt not found");
  if (String(attempt.student_id) !== String(actor.userId)) {
    throw httpError(403, "Students can only submit their own attempt");
  }
  if (attempt.status !== "in_progress") {
    throw httpError(409, "Attempt has already been submitted");
  }

  const exam = await resolveQuery(tbl_exam.findById(toObjectId(attempt.exam_id, "exam_id")));
  if (!exam) throw httpError(404, "Assessment not found");

  if (Array.isArray(payload.answers)) attempt.answers = payload.answers;

  const ansMap = new Map((attempt.answers || []).map((a) => [String(a.question_id), a]));
  let positiveMarks = 0;
  let negativeMarks = 0;
  let correctCount = 0;
  let incorrectCount = 0;
  let unansweredCount = 0;
  let hasManualQuestions = exam.evaluation_method === "MANUAL" || exam.evaluation_method === "RUBRIC";

  for (const q of (exam.questions || []).filter((item) => item.is_active !== false)) {
    const ans = ansMap.get(String(q._id));
    if (MANUAL_TYPES.has(q.questionType)) {
      hasManualQuestions = true;
      continue;
    }
    if (!AUTO_GRADABLE_TYPES.has(q.questionType)) continue;

    if (q.questionType === "fill_blank") {
      const txt = String(ans?.text_answer || ans?.selectedOption?.[0] || "").trim().toLowerCase();
      if (!txt) {
        unansweredCount += 1;
        continue;
      }
      const accepted = (q.accepted_answers || []).map((x) => String(x).trim().toLowerCase());
      if (accepted.includes(txt)) {
        positiveMarks += Number(q.marks || 1);
        correctCount += 1;
      } else {
        incorrectCount += 1;
        if (exam.negative_marking_enabled) {
          negativeMarks += Number(q.negative_marks || exam.default_negative_marks || 0);
        }
      }
      continue;
    }

    const selected = [...(ans?.selectedOption || [])].map(String).sort();
    if (selected.length === 0) {
      unansweredCount += 1;
      continue;
    }
    const correctTexts = (q.options || [])
      .filter((o) => o.isCorrect)
      .map((o) => String(o.optionText))
      .sort();
    const isRight = selected.length === correctTexts.length && selected.every((v, idx) => v === correctTexts[idx]);
    if (isRight) {
      positiveMarks += Number(q.marks || 1);
      correctCount += 1;
    } else {
      incorrectCount += 1;
      if (exam.negative_marking_enabled) {
        negativeMarks += Number(q.negative_marks || exam.default_negative_marks || 0);
      }
    }
  }

  const finalScore = Math.max(0, Number((positiveMarks - negativeMarks).toFixed(2)));
  const maxScore = exam.total_marks || attempt.max_score || 1;
  const percentage = maxScore > 0 ? Number(((finalScore / maxScore) * 100).toFixed(2)) : 0;
  const isTimedOut = attempt.expires_at && now > new Date(attempt.expires_at);

  attempt.endTime = now;
  attempt.status = isTimedOut ? "auto_submitted" : "submitted";
  attempt.submission_reason = isTimedOut ? "timeout" : payload.submission_reason || "manual";
  attempt.positive_marks = positiveMarks;
  attempt.negative_marks = negativeMarks;
  attempt.final_score = finalScore;
  attempt.score = finalScore;
  attempt.max_score = maxScore;
  attempt.percentage = percentage;
  attempt.correct_count = correctCount;
  attempt.incorrect_count = incorrectCount;
  attempt.unanswered_count = unansweredCount;
  attempt.evaluation_status = hasManualQuestions ? "pending" : "evaluated";
  attempt.evaluated_at = hasManualQuestions ? null : now;
  attempt.passed = hasManualQuestions ? null : finalScore >= (exam.passing_marks || 0);
  if (!hasManualQuestions && exam.result_visibility === "IMMEDIATE") {
    attempt.result_published = true;
    attempt.result_published_at = now;
  }
  if (typeof attempt.save === "function") await attempt.save();

  await sendNotificationSafe({
    userId: attempt.student_id,
    title: "Training Assessment Submitted",
    message: `Your attempt for "${exam.title}" has been ${isTimedOut ? "auto-submitted" : "submitted"}.`,
    meta: { exam_id: String(exam._id), attempt_id: String(attempt._id) },
  });

  if (!hasManualQuestions) {
    enqueueReadinessRecalculation({
      studentId: attempt.student_id,
      instituteId: exam.institute_id || null,
      triggerSource: "TRAINING_ASSESSMENT_SUBMITTED",
      idempotencyKey: `assessment_submit:${String(attempt._id)}`,
    }).catch(() => {});
  }

  return attempt;
}

export async function evaluateTrainingAssessmentAttempt(attemptId, payload = {}, actor = {}) {
  const instituteId = resolveInstituteId(actor, payload);
  const attempt = await tbl_paper.findById(toObjectId(attemptId, "attemptId"));
  if (!attempt) throw httpError(404, "Attempt not found");

  const exam = await resolveQuery(tbl_exam.findById(toObjectId(attempt.exam_id, "exam_id")));
  if (!exam || exam.module_scope !== "TRAINING") throw httpError(404, "Training assessment not found");
  if (actor.role !== "Admin" && instituteId && exam.institute_id && String(exam.institute_id) !== String(instituteId)) {
    throw httpError(403, "Cross-institute evaluation access denied");
  }
  if (exam.training_batch_id) {
    await assertBatchAndTrainerAccess({ trainingBatchId: exam.training_batch_id, actor, instituteId });
  }

  let manualScore = Number(payload.manual_marks ?? 0);
  if (Array.isArray(payload.manual_evaluations) && payload.manual_evaluations.length > 0) {
    manualScore = 0;
    for (const item of payload.manual_evaluations) {
      const awarded = Number(item.marks_awarded || 0);
      const maxM = Number(item.max_marks || exam.total_marks || 0);
      if (awarded < 0 || awarded > maxM) {
        throw httpError(400, `Awarded marks (${awarded}) must be between 0 and ${maxM}`);
      }
      manualScore += awarded;
    }
    attempt.manual_evaluations = payload.manual_evaluations.map((item) => ({
      ...item,
      evaluator_id: actor.userId ? toObjectId(actor.userId, "userId") : null,
      evaluated_at: new Date(),
    }));
  }

  if (Array.isArray(payload.rubric_scores) && payload.rubric_scores.length > 0) {
    manualScore = 0;
    for (const r of payload.rubric_scores) {
      const awarded = Number(r.marks_awarded || 0);
      const maxM = Number(r.max_marks || exam.total_marks || 0);
      if (awarded < 0 || awarded > maxM) {
        throw httpError(400, `Rubric marks (${awarded}) must be between 0 and ${maxM}`);
      }
      manualScore += awarded;
    }
    attempt.rubric_scores = payload.rubric_scores;
  }

  const totalScore =
    payload.final_score !== undefined
      ? Number(payload.final_score)
      : Number(((attempt.positive_marks || 0) - (attempt.negative_marks || 0) + manualScore).toFixed(2));
  const maxScore = exam.total_marks || attempt.max_score || 100;
  if (totalScore < 0 || totalScore > maxScore) {
    throw httpError(400, `Total score (${totalScore}) must be between 0 and ${maxScore}`);
  }

  const isDraft = Boolean(payload.is_draft);
  attempt.final_score = totalScore;
  attempt.score = totalScore;
  attempt.max_score = maxScore;
  attempt.percentage = maxScore > 0 ? Number(((totalScore / maxScore) * 100).toFixed(2)) : 0;
  attempt.passed = totalScore >= (exam.passing_marks || 0);
  attempt.trainer_feedback = payload.trainer_feedback ?? attempt.trainer_feedback ?? "";
  attempt.evaluation_status = isDraft ? "pending" : "evaluated";
  attempt.evaluated_at = isDraft ? null : new Date();
  attempt.evaluation_history = attempt.evaluation_history || [];
  attempt.evaluation_history.push({
    evaluator_id: actor.userId ? toObjectId(actor.userId, "userId") : null,
    final_score: totalScore,
    is_draft: isDraft,
    remarks: payload.trainer_feedback || "",
    evaluated_at: new Date(),
  });

  if (!isDraft && payload.publish_results) {
    attempt.result_published = true;
    attempt.result_published_at = new Date();
  }
  if (typeof attempt.save === "function") await attempt.save();

  if (!isDraft) {
    await sendNotificationSafe({
      userId: attempt.student_id,
      title: payload.publish_results ? "Training Assessment Result Published" : "Training Assessment Evaluated",
      message: payload.publish_results
        ? `Your result (${totalScore}/${maxScore}) for "${exam.title}" is published.`
        : `Your assessment "${exam.title}" has been evaluated.`,
      meta: { exam_id: String(exam._id), attempt_id: String(attempt._id) },
    });
    enqueueReadinessRecalculation({
      studentId: attempt.student_id,
      instituteId: exam.institute_id || null,
      triggerSource: "TRAINING_ASSESSMENT_EVALUATED",
      idempotencyKey: `assessment_eval:${String(attempt._id)}:${attempt.evaluation_history?.length || 1}`,
    }).catch(() => {});
  }

  return attempt;
}

export async function publishTrainingAssessmentResults(examId, payload = {}, actor = {}) {
  const instituteId = resolveInstituteId(actor, payload);
  const exam = await tbl_exam.findById(toObjectId(examId, "examId"));
  if (!exam || exam.module_scope !== "TRAINING") throw httpError(404, "Training assessment not found");
  if (actor.role !== "Admin" && instituteId && exam.institute_id && String(exam.institute_id) !== String(instituteId)) {
    throw httpError(403, "Cross-institute assessment access denied");
  }

  const attempts = isModelActive(tbl_paper, "find")
    ? await resolveQuery(tbl_paper.find({ exam_id: String(exam._id) }))
    : [];
  const pendingManual = attempts.filter((a) => a.evaluation_status === "pending");
  if (pendingManual.length > 0 && !payload.force) {
    throw httpError(400, "Cannot publish results while manual evaluations are pending");
  }

  const now = new Date();
  if (isModelActive(tbl_paper, "updateMany")) {
    await tbl_paper.updateMany(
      { exam_id: String(exam._id), evaluation_status: "evaluated" },
      { $set: { result_published: true, result_published_at: now } },
    );
  }
  exam.results_published_at = now;
  exam.results_published_by = actor.userId ? toObjectId(actor.userId, "userId") : null;
  if (typeof exam.save === "function") await exam.save();

  for (const a of attempts.filter((item) => item.evaluation_status === "evaluated")) {
    await sendNotificationSafe({
      userId: a.student_id,
      title: "Training Assessment Result Published",
      message: `Your result for "${exam.title}" is now available.`,
      meta: { exam_id: String(exam._id), attempt_id: String(a._id) },
    });
  }

  return { publishedCount: attempts.filter((item) => item.evaluation_status === "evaluated").length };
}

export async function getTrainingAssessmentAnalytics(query = {}, actor = {}) {
  const instituteId = resolveInstituteId(actor, query);
  const filter = { module_scope: "TRAINING" };
  if (instituteId) filter.institute_id = instituteId;
  if (query.training_program_id) {
    filter.training_program_id = toObjectId(query.training_program_id, "training_program_id");
  }
  if (query.training_batch_id) {
    const bId = toObjectId(query.training_batch_id, "training_batch_id");
    filter.$or = [{ training_batch_id: bId }, { training_batch_ids: bId }];
  }

  const exams = await resolveQuery(tbl_exam.find(filter));
  const examIds = exams.map((e) => String(e._id));
  const [attempts, batches] = await Promise.all([
    examIds.length > 0 && isModelActive(tbl_paper, "find")
      ? resolveQuery(tbl_paper.find({ exam_id: { $in: examIds } }))
      : [],
    isModelActive(tbl_training_batch, "find")
      ? resolveQuery(tbl_training_batch.find({ is_deleted: { $ne: true }, ...(instituteId ? { institute_id: instituteId } : {}) }))
      : [],
  ]);

  const batchMap = new Map(batches.map((b) => [String(b._id), b]));

  // Deduplicate best/latest score per (exam_id, student_id) to avoid duplicate score counting
  const bestByExamStudent = new Map();
  for (const a of attempts) {
    if (a.status === "in_progress") continue;
    const key = `${String(a.exam_id)}:${String(a.student_id)}`;
    const prev = bestByExamStudent.get(key);
    if (!prev || Number(a.final_score || 0) >= Number(prev.final_score || 0)) {
      bestByExamStudent.set(key, a);
    }
  }
  const uniqueAttempts = [...bestByExamStudent.values()];
  const evaluated = uniqueAttempts.filter((a) => a.evaluation_status === "evaluated");
  const passed = evaluated.filter((a) => a.passed === true);
  const scores = evaluated.map((a) => Number(a.final_score || 0));

  const totalAssigned = exams.reduce((s, e) => s + (e.assigned_candidate_ids?.length || 0), 0);

  // Batch-wise analytics
  const batchStatsMap = new Map();
  for (const e of exams) {
    const bId = e.training_batch_id ? String(e.training_batch_id) : "UNASSIGNED";
    if (!batchStatsMap.has(bId)) {
      const b = batchMap.get(bId);
      batchStatsMap.set(bId, {
        batch_id: bId,
        batch_name: b?.batch_name || b?.batch_code || "Batch",
        eligible_students: 0,
        attempted_students: 0,
        pass_count: 0,
        fail_count: 0,
        pending_evaluations: 0,
        scores: [],
      });
    }
    const bs = batchStatsMap.get(bId);
    bs.eligible_students += e.assigned_candidate_ids?.length || 0;
    const eAttempts = uniqueAttempts.filter((a) => String(a.exam_id) === String(e._id));
    bs.attempted_students += eAttempts.length;
    for (const a of eAttempts) {
      if (a.evaluation_status === "pending") bs.pending_evaluations += 1;
      if (a.evaluation_status === "evaluated") {
        bs.scores.push(Number(a.final_score || 0));
        if (a.passed) bs.pass_count += 1;
        else bs.fail_count += 1;
      }
    }
  }

  const batch_analytics = [...batchStatsMap.values()].map((b) => ({
    batch_id: b.batch_id,
    batch_name: b.batch_name,
    eligible_students: b.eligible_students,
    attempted_students: b.attempted_students,
    not_attempted_students: Math.max(0, b.eligible_students - b.attempted_students),
    pass_count: b.pass_count,
    fail_count: b.fail_count,
    pending_evaluations: b.pending_evaluations,
    average_marks:
      b.scores.length > 0 ? Number((b.scores.reduce((s, v) => s + v, 0) / b.scores.length).toFixed(2)) : null,
  }));

  // Student-wise analytics
  const studentMap = new Map();
  for (const a of uniqueAttempts) {
    const sid = String(a.student_id);
    if (!studentMap.has(sid)) {
      studentMap.set(sid, {
        student_id: sid,
        assessments_attempted: 0,
        passed_count: 0,
        scores: [],
      });
    }
    const st = studentMap.get(sid);
    st.assessments_attempted += 1;
    if (a.evaluation_status === "evaluated") {
      st.scores.push(Number(a.final_score || 0));
      if (a.passed) st.passed_count += 1;
    }
  }

  const student_analytics = [...studentMap.values()].map((s) => ({
    student_id: s.student_id,
    assessments_attempted: s.assessments_attempted,
    passed_count: s.passed_count,
    average_marks:
      s.scores.length > 0 ? Number((s.scores.reduce((acc, v) => acc + v, 0) / s.scores.length).toFixed(2)) : null,
  }));

  return {
    overview: {
      total_assessments: exams.length,
      published_assessments: exams.filter((e) => e.lifecycle_status === APTITUDE_LIFECYCLE_STATUS.PUBLISHED).length,
      scheduled_assessments: exams.filter((e) => Boolean(e.window_start_at)).length,
      completed_assessments: exams.filter((e) => e.lifecycle_status === APTITUDE_LIFECYCLE_STATUS.COMPLETED).length,
      pending_evaluations: uniqueAttempts.filter((a) => a.evaluation_status === "pending").length,
      published_results: uniqueAttempts.filter((a) => a.result_published === true).length,
      total_assigned_students: totalAssigned,
      participation_percentage:
        totalAssigned > 0 ? Number(((uniqueAttempts.length / totalAssigned) * 100).toFixed(2)) : 0,
      pass_percentage:
        evaluated.length > 0 ? Number(((passed.length / evaluated.length) * 100).toFixed(2)) : 0,
      average_marks:
        scores.length > 0 ? Number((scores.reduce((s, v) => s + v, 0) / scores.length).toFixed(2)) : null,
    },
    batch_analytics,
    student_analytics,
  };
}
