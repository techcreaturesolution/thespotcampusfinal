import mongoose from "mongoose";
import fs from "fs";
import path from "path";
import tbl_assignment, {
  ALLOWED_ATTACHMENT_MIME_TYPES,
  ASSIGNMENT_STATUS,
  ASSIGNMENT_TYPE,
  MAX_ATTACHMENT_BYTES,
  MODULE_SCOPE,
  SUBMISSION_STATUS,
  tbl_assignment_allocation,
  tbl_assignment_attachment,
  tbl_assignment_evaluation,
  tbl_assignment_feedback,
  tbl_assignment_question,
  tbl_assignment_reminder,
  tbl_assignment_rubric,
  tbl_assignment_submission,
  tbl_assignment_submission_version,
} from "./assignment.model.js";
import tbl_student from "../student/student.model.js";
import tbl_tpo from "../tpo/tpo.model.js";
import tbl_notification from "../notifications/notification.model.js";
import {
  tbl_trainer_profile,
  tbl_training_batch,
  tbl_training_enrollment,
  tbl_training_program,
} from "../training/training.model.js";
import { executeAndEvaluateTestCases } from "../exam/codeExecution.service.js";
import { buildStudentEligibilityContextFromData } from "../eligibility/eligibilityContext.service.js";
import { evaluateEligibilityRuleSet } from "../eligibility/eligibilityRule.engine.js";
import { resolveCanonicalTpoInstituteId } from "../../utils/instituteScope.js";
import { toObjectId } from "../exam/aptitude.service.js";
import {
  cancelPendingTrainingRemindersByEntity,
  dispatchTrainingNotification,
} from "../training/trainingNotification.service.js";

const MANAGER_ROLES = new Set(["Admin", "TPO", "College", "Faculty"]);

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

async function resolveManagerInstitute(actor = {}, bodyOrQuery = {}) {
  if (!actor || !actor.role) throw httpError(401, "Authentication required");
  if (!MANAGER_ROLES.has(actor.role)) {
    throw httpError(403, "Only Admin, TPO, College, or Faculty can manage assignments");
  }
  if (actor.role === "Admin") {
    const inst = bodyOrQuery.institute_id || bodyOrQuery.instituteId || actor.instituteId || null;
    return inst ? toObjectId(inst, "institute_id") : null;
  }
  if (actor.role === "TPO") {
    const tpo = isModelActive(tbl_tpo, "findById")
      ? await tbl_tpo.findById(actor.userId).lean()
      : null;
    const tpoInst = tpo ? resolveCanonicalTpoInstituteId(tpo) : actor.instituteId || null;
    if (!tpoInst) throw httpError(403, "TPO institute scope is not configured");
    const reqInst = bodyOrQuery.institute_id || bodyOrQuery.instituteId;
    if (reqInst && String(reqInst) !== String(tpoInst)) {
      throw httpError(403, "Cross-institute assignment access denied");
    }
    return toObjectId(tpoInst, "institute_id");
  }
  const inst = actor.instituteId || actor.collegeId || actor.userId;
  if (!inst) throw httpError(403, "Institute scope is not configured");
  return toObjectId(inst, "institute_id");
}

function assertAssignmentOwnership(assignment, actor, instituteId) {
  if (!assignment || assignment.is_deleted) throw httpError(404, "Assignment not found");
  if (actor.role !== "Admin" && instituteId && assignment.institute_id) {
    if (String(assignment.institute_id) !== String(instituteId)) {
      throw httpError(403, "Cross-institute assignment access denied");
    }
  }
}

async function assertTrainingContextAccess({ trainingProgramId = null, trainingBatchId = null, actor = {}, instituteId = null }) {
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
      throw httpError(400, "Selected training batch does not belong to the chosen training program");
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

export function validateAttachmentMetadata(file = {}) {
  if (!file.file_name) throw httpError(400, "file_name is required");
  if (!ALLOWED_ATTACHMENT_MIME_TYPES.has(file.mime_type)) {
    throw httpError(400, `Unsupported file type: ${file.mime_type}`, "INVALID_FILE_TYPE");
  }
  if (Number(file.file_size_bytes || 0) <= 0 || Number(file.file_size_bytes) > MAX_ATTACHMENT_BYTES) {
    throw httpError(400, "File size must be between 1 byte and 10 MB", "INVALID_FILE_SIZE");
  }
  return true;
}

// ==================== CRUD, LIFECYCLE & RUBRICS ====================

export async function createAssignment(payload = {}, actor = {}) {
  const instituteId = await resolveManagerInstitute(actor, payload);
  if (!payload.title || !String(payload.title).trim()) throw httpError(400, "title is required");
  if (!payload.assignment_code || !String(payload.assignment_code).trim()) {
    throw httpError(400, "assignment_code is required");
  }
  const dueAt = new Date(payload.due_at);
  if (Number.isNaN(dueAt.getTime())) throw httpError(400, "Valid due_at is required");

  const code = String(payload.assignment_code).trim().toUpperCase();
  if (isModelActive(tbl_assignment, "findOne")) {
    const existing = await tbl_assignment.findOne({
      institute_id: instituteId,
      assignment_code: code,
      is_deleted: { $ne: true },
    });
    if (existing) {
      throw httpError(409, `Assignment code "${code}" already exists`, "DUPLICATE_ASSIGNMENT_CODE");
    }
  }

  const totalMarks = Number(payload.total_marks || 0);
  if (totalMarks < 1) throw httpError(400, "total_marks must be >= 1");
  const passingMarks = Number(payload.passing_marks ?? 0);
  if (passingMarks < 0 || passingMarks > totalMarks) {
    throw httpError(400, "passing_marks must be between 0 and total_marks");
  }

  const startAt = payload.start_at ? new Date(payload.start_at) : null;
  if (startAt && Number.isNaN(startAt.getTime())) throw httpError(400, "Invalid start_at");
  if (startAt && dueAt <= startAt) {
    throw httpError(400, "Submission deadline (due_at) must be later than start_at");
  }

  const lateDueAt = payload.late_due_at ? new Date(payload.late_due_at) : null;
  if (lateDueAt && Number.isNaN(lateDueAt.getTime())) throw httpError(400, "Invalid late_due_at");
  if (lateDueAt && lateDueAt <= dueAt) {
    throw httpError(400, "Late submission deadline must be later than due_at");
  }

  const trainingProgramId = payload.training_program_id
    ? toObjectId(payload.training_program_id, "training_program_id")
    : null;
  const trainingBatchId = payload.training_batch_id
    ? toObjectId(payload.training_batch_id, "training_batch_id")
    : null;
  const isTraining =
    payload.module_scope === MODULE_SCOPE.TRAINING || Boolean(trainingProgramId || trainingBatchId);

  if (isTraining) {
    await assertTrainingContextAccess({
      trainingProgramId,
      trainingBatchId,
      actor,
      instituteId,
    });
  }

  const assignment = await tbl_assignment.create({
    institute_id: instituteId,
    title: String(payload.title).trim(),
    assignment_code: code,
    description: payload.description || "",
    instructions: payload.instructions || "",
    category: payload.category || (isTraining ? "TRAINING" : "PRACTICE"),
    module_scope: isTraining ? MODULE_SCOPE.TRAINING : MODULE_SCOPE.ACADEMIC,
    training_program_id: trainingProgramId,
    training_batch_id: trainingBatchId,
    training_batch_ids: trainingBatchId ? [trainingBatchId] : [],
    subject_id: payload.subject_id ? toObjectId(payload.subject_id, "subject_id") : null,
    topic: payload.topic || "",
    difficulty_level: payload.difficulty_level || "medium",
    learning_objectives: Array.isArray(payload.learning_objectives) ? payload.learning_objectives : [],
    expected_output: payload.expected_output || "",
    evaluation_criteria: payload.evaluation_criteria || "",
    reference_links: Array.isArray(payload.reference_links) ? payload.reference_links : [],
    assignment_type: payload.assignment_type || ASSIGNMENT_TYPE.FILE_UPLOAD,
    total_marks: totalMarks,
    passing_marks: passingMarks,
    start_at: startAt,
    due_at: dueAt,
    late_due_at: lateDueAt,
    publish_at: payload.publish_at ? new Date(payload.publish_at) : null,
    allow_late_submission: Boolean(payload.allow_late_submission),
    late_penalty_percentage: Number(payload.late_penalty_percentage ?? 0),
    allow_resubmission: Boolean(payload.allow_resubmission),
    max_attempts: Number(payload.max_attempts || (payload.allow_resubmission ? 3 : 1)),
    allowed_submission_types: Array.isArray(payload.allowed_submission_types)
      ? payload.allowed_submission_types
      : [],
    allowed_file_formats: Array.isArray(payload.allowed_file_formats) ? payload.allowed_file_formats : [],
    max_file_size_mb: Number(payload.max_file_size_mb || 10),
    estimated_minutes: Number(payload.estimated_minutes || 30),
    visibility: payload.visibility || "TARGETED",
    status: ASSIGNMENT_STATUS.DRAFT,
    status_history: [
      {
        status: ASSIGNMENT_STATUS.DRAFT,
        changed_by: actor.userId ? toObjectId(actor.userId, "userId") : null,
        changed_at: new Date(),
      },
    ],
    coding_problem: payload.coding_problem || { supported_languages: [], test_cases: [] },
    reminder_intervals_minutes: Array.isArray(payload.reminder_intervals_minutes)
      ? payload.reminder_intervals_minutes
      : [1440, 60],
    created_by: actor.userId ? toObjectId(actor.userId, "userId") : null,
  });

  if (Array.isArray(payload.questions) && payload.questions.length > 0 && isModelActive(tbl_assignment_question, "create")) {
    for (let i = 0; i < payload.questions.length; i += 1) {
      const q = payload.questions[i];
      await tbl_assignment_question.create({
        assignment_id: assignment._id,
        question_id: q.question_id ? toObjectId(q.question_id, "question_id") : null,
        question_text: q.question_text,
        question_type: q.question_type || "MCQ",
        options: q.options || [],
        correct_option_indices: q.correct_option_indices || [],
        marks: Number(q.marks || 1),
        sequence: i + 1,
      });
    }
  }

  return assignment;
}

export async function updateAssignment(assignmentId, payload = {}, actor = {}) {
  const instituteId = await resolveManagerInstitute(actor, payload);
  const assignment = await tbl_assignment.findById(toObjectId(assignmentId, "assignmentId"));
  assertAssignmentOwnership(assignment, actor, instituteId);

  if (assignment.status === ASSIGNMENT_STATUS.ARCHIVED || assignment.status === ASSIGNMENT_STATUS.CANCELLED) {
    throw httpError(400, "Archived or cancelled assignment cannot be modified");
  }

  const prevDueAt = assignment.due_at ? new Date(assignment.due_at) : null;
  const mutable = [
    "title",
    "description",
    "instructions",
    "expected_output",
    "evaluation_criteria",
    "reference_links",
    "due_at",
    "late_due_at",
    "start_at",
    "allow_late_submission",
    "late_penalty_percentage",
    "allow_resubmission",
    "max_attempts",
    "allowed_submission_types",
    "allowed_file_formats",
    "max_file_size_mb",
    "passing_marks",
    "total_marks",
    "visibility",
  ];
  for (const field of mutable) {
    if (payload[field] !== undefined) assignment[field] = payload[field];
  }
  if (assignment.start_at && new Date(assignment.due_at) <= new Date(assignment.start_at)) {
    throw httpError(400, "Submission deadline (due_at) must be later than start_at");
  }
  if (
    payload.due_at !== undefined &&
    prevDueAt &&
    new Date(payload.due_at).getTime() !== prevDueAt.getTime()
  ) {
    assignment.deadline_history = assignment.deadline_history || [];
    assignment.deadline_history.push({
      previous_due_at: prevDueAt,
      new_due_at: new Date(payload.due_at),
      reason: payload.deadline_change_reason || "Deadline updated",
      changed_by: actor.userId ? toObjectId(actor.userId, "userId") : null,
      changed_at: new Date(),
    });
    if (
      assignment.status !== ASSIGNMENT_STATUS.DRAFT &&
      isModelActive(tbl_assignment_allocation, "find")
    ) {
      await cancelPendingTrainingRemindersByEntity({
        relatedEntityId: assignment._id,
        eventType: "TRAINING_ASSIGNMENT_DEADLINE",
      }).catch(() => {});
      const allocs = await resolveQuery(tbl_assignment_allocation.find({ assignment_id: assignment._id }));
      for (const a of allocs) {
        await sendNotificationSafe({
          userId: a.student_id,
          title: "Assignment Deadline Updated",
          message: `Deadline for "${assignment.title}" was updated to ${new Date(payload.due_at).toLocaleString()}.`,
          meta: { assignment_id: String(assignment._id) },
        });
      }
    }
  }
  if (typeof assignment.save === "function") await assignment.save();

  await cancelPendingTrainingRemindersByEntity({
    relatedEntityId: assignment._id,
    eventType: "TRAINING_ASSIGNMENT_DEADLINE",
  }).catch(() => {});
  return assignment;
}

export async function deleteDraftAssignment(assignmentId, actor = {}) {
  const instituteId = await resolveManagerInstitute(actor, {});
  const assignment = await tbl_assignment.findById(toObjectId(assignmentId, "assignmentId"));
  assertAssignmentOwnership(assignment, actor, instituteId);
  if (assignment.status !== ASSIGNMENT_STATUS.DRAFT) {
    throw httpError(400, "Only DRAFT assignments can be deleted");
  }
  assignment.is_deleted = true;
  if (typeof assignment.save === "function") await assignment.save();

  await cancelPendingTrainingRemindersByEntity({
    relatedEntityId: assignment._id,
    eventType: "TRAINING_ASSIGNMENT_DEADLINE",
  }).catch(() => {});
  return { deleted: true };
}

export async function publishAssignment(assignmentId, actor = {}, now = new Date()) {
  const instituteId = await resolveManagerInstitute(actor, {});
  const assignment = await tbl_assignment.findById(toObjectId(assignmentId, "assignmentId"));
  assertAssignmentOwnership(assignment, actor, instituteId);

  const isFutureSchedule = assignment.publish_at && new Date(assignment.publish_at) > now;
  assignment.status = isFutureSchedule ? ASSIGNMENT_STATUS.SCHEDULED : ASSIGNMENT_STATUS.PUBLISHED;
  if (typeof assignment.save === "function") await assignment.save();

  await cancelPendingTrainingRemindersByEntity({
    relatedEntityId: assignment._id,
    eventType: "TRAINING_ASSIGNMENT_DEADLINE",
  }).catch(() => {});
  return assignment;
}

export async function archiveAssignment(assignmentId, actor = {}) {
  const instituteId = await resolveManagerInstitute(actor, {});
  const assignment = await tbl_assignment.findById(toObjectId(assignmentId, "assignmentId"));
  assertAssignmentOwnership(assignment, actor, instituteId);
  assignment.status = ASSIGNMENT_STATUS.ARCHIVED;
  if (typeof assignment.save === "function") await assignment.save();

  await cancelPendingTrainingRemindersByEntity({
    relatedEntityId: assignment._id,
    eventType: "TRAINING_ASSIGNMENT_DEADLINE",
  }).catch(() => {});
  return assignment;
}

export async function duplicateAssignment(assignmentId, actor = {}) {
  const instituteId = await resolveManagerInstitute(actor, {});
  const source = await tbl_assignment.findById(toObjectId(assignmentId, "assignmentId"));
  assertAssignmentOwnership(source, actor, instituteId);

  const suffix = Math.random().toString(36).slice(2, 6).toUpperCase();
  return tbl_assignment.create({
    institute_id: source.institute_id,
    title: `${source.title} (Copy)`,
    assignment_code: `${source.assignment_code}_${suffix}`,
    description: source.description,
    instructions: source.instructions,
    category: source.category,
    topic: source.topic,
    difficulty_level: source.difficulty_level,
    assignment_type: source.assignment_type,
    total_marks: source.total_marks,
    passing_marks: source.passing_marks,
    due_at: source.due_at,
    allow_late_submission: source.allow_late_submission,
    late_penalty_percentage: source.late_penalty_percentage,
    max_attempts: source.max_attempts,
    status: ASSIGNMENT_STATUS.DRAFT,
    created_by: actor.userId ? toObjectId(actor.userId, "userId") : null,
  });
}

export async function listAssignments(query = {}, actor = {}) {
  const instituteId = await resolveManagerInstitute(actor, query);
  const filter = { is_deleted: { $ne: true } };
  if (instituteId) filter.institute_id = instituteId;
  if (query.status) filter.status = query.status;
  if (query.assignment_type) filter.assignment_type = query.assignment_type;
  if (query.module_scope) filter.module_scope = query.module_scope;
  if (query.training_program_id) {
    filter.training_program_id = toObjectId(query.training_program_id, "training_program_id");
  }
  if (query.training_batch_id) {
    const bId = toObjectId(query.training_batch_id, "training_batch_id");
    filter.$and = filter.$and || [];
    filter.$and.push({
      $or: [{ training_batch_id: bId }, { training_batch_ids: bId }],
    });
  }
  if (query.search) {
    filter.$or = [
      { title: { $regex: String(query.search).trim(), $options: "i" } },
      { assignment_code: { $regex: String(query.search).trim(), $options: "i" } },
    ];
  }
  let assignments = await resolveQuery(tbl_assignment.find(filter));
  if (actor.role === "Faculty" && query.module_scope === MODULE_SCOPE.TRAINING && isModelActive(tbl_training_batch, "find")) {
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
    assignments = assignments.filter(
      (a) =>
        String(a.created_by || "") === uid ||
        allowedBatchIds.has(String(a.training_batch_id || "")) ||
        (a.training_batch_ids || []).some((bid) => allowedBatchIds.has(String(bid))),
    );
  }
  return { assignments };
}

export async function configureAssignmentRubric(assignmentId, criteria = [], actor = {}) {
  const instituteId = await resolveManagerInstitute(actor, {});
  const assignment = await tbl_assignment.findById(toObjectId(assignmentId, "assignmentId"));
  assertAssignmentOwnership(assignment, actor, instituteId);

  if (!Array.isArray(criteria) || criteria.length === 0) {
    throw httpError(400, "At least one rubric criterion is required");
  }
  const sumMax = criteria.reduce((s, c) => s + Number(c.max_marks || 0), 0);
  if (sumMax !== assignment.total_marks) {
    throw httpError(
      400,
      `Rubric criteria max_marks sum (${sumMax}) must match assignment total_marks (${assignment.total_marks})`,
    );
  }

  return tbl_assignment_rubric.findOneAndUpdate(
    { assignment_id: assignment._id },
    { assignment_id: assignment._id, criteria },
    { upsert: true, new: true },
  );
}

// ==================== TARGETING & ALLOCATION ====================

export async function allocateStudentsToAssignment(assignmentId, payload = {}, actor = {}) {
  const instituteId = await resolveManagerInstitute(actor, payload);
  const assignment = await tbl_assignment.findById(toObjectId(assignmentId, "assignmentId"));
  assertAssignmentOwnership(assignment, actor, instituteId);

  let targetStudents = [];
  if (Array.isArray(payload.student_ids) && payload.student_ids.length > 0) {
    const ids = payload.student_ids.map((id) => toObjectId(id, "student_id"));
    targetStudents = isModelActive(tbl_student, "find")
      ? await resolveQuery(tbl_student.find({ _id: { $in: ids } }))
      : ids.map((_id) => ({ _id }));
  } else if (isModelActive(tbl_student, "find")) {
    const stuFilter = instituteId ? { institute_id: instituteId } : {};
    if (Array.isArray(payload.department_ids) && payload.department_ids.length > 0) {
      stuFilter.branch_id = { $in: payload.department_ids };
    }
    if (Array.isArray(payload.course_ids) && payload.course_ids.length > 0) {
      stuFilter.degree_id = { $in: payload.course_ids };
    }
    if (Array.isArray(payload.batches) && payload.batches.length > 0) {
      stuFilter.academic_batch = { $in: payload.batches };
    }
    targetStudents = await resolveQuery(tbl_student.find(stuFilter));
  }

  let allocatedCount = 0;
  let skippedIneligible = 0;
  for (const stu of targetStudents) {
    if (assignment.eligibility_rule_set) {
      const ctx = buildStudentEligibilityContextFromData({
        student: stu,
        studentSkills: stu.skills || [],
        studentCertifications: stu.certifications || [],
      });
      const evalRes = evaluateEligibilityRuleSet(assignment.eligibility_rule_set, ctx);
      if (!evalRes.eligible) {
        skippedIneligible += 1;
        continue;
      }
    }

    const existing = isModelActive(tbl_assignment_allocation, "findOne")
      ? await tbl_assignment_allocation.findOne({
          assignment_id: assignment._id,
          student_id: stu._id,
        })
      : null;
    if (existing) continue;

    await tbl_assignment_allocation.create({
      assignment_id: assignment._id,
      institute_id: assignment.institute_id,
      student_id: stu._id,
      deadline_override: payload.deadline_override ? new Date(payload.deadline_override) : null,
      assigned_by: actor.userId ? toObjectId(actor.userId, "userId") : null,
    });
    allocatedCount += 1;

    await sendNotificationSafe({
      userId: stu._id,
      title: "New Assignment Assigned",
      message: `You have been assigned "${assignment.title}".`,
      meta: { assignment_id: String(assignment._id) },
    });
  }

  return { allocatedCount, skippedIneligible };
}

export async function extendAssignmentDeadline(assignmentId, payload = {}, actor = {}) {
  const instituteId = await resolveManagerInstitute(actor, {});
  const assignment = await tbl_assignment.findById(toObjectId(assignmentId, "assignmentId"));
  assertAssignmentOwnership(assignment, actor, instituteId);

  const newDue = new Date(payload.due_at);
  if (Number.isNaN(newDue.getTime())) throw httpError(400, "Valid due_at is required");

  if (payload.student_id && isModelActive(tbl_assignment_allocation, "findOne")) {
    const alloc = await tbl_assignment_allocation.findOne({
      assignment_id: assignment._id,
      student_id: toObjectId(payload.student_id, "student_id"),
    });
    if (!alloc) throw httpError(404, "Student allocation not found");
    alloc.deadline_override = newDue;
    if (typeof alloc.save === "function") await alloc.save();
    await sendNotificationSafe({
      userId: payload.student_id,
      title: "Assignment Deadline Extended",
      message: `Deadline for "${assignment.title}" was extended.`,
      meta: { assignment_id: String(assignment._id) },
    });
    return alloc;
  }

  assignment.due_at = newDue;
  if (typeof assignment.save === "function") await assignment.save();

  await cancelPendingTrainingRemindersByEntity({
    relatedEntityId: assignment._id,
    eventType: "TRAINING_ASSIGNMENT_DEADLINE",
  }).catch(() => {});
  return assignment;
}

// ==================== STUDENT DASHBOARD & SUBMISSION ====================

export async function getStudentAssignmentDashboard(query = {}, actor = {}, now = new Date()) {
  if (!actor || !actor.userId) throw httpError(401, "Authentication required");
  const studentId = toObjectId(actor.userId, "student_id");

  const allocations = isModelActive(tbl_assignment_allocation, "find")
    ? await resolveQuery(tbl_assignment_allocation.find({ student_id: studentId }))
    : [];
  const allocMap = new Map(allocations.map((a) => [String(a.assignment_id), a]));
  const allocatedIds = allocations.map((a) => a.assignment_id);

  const filter = {
    is_deleted: { $ne: true },
    status: {
      $in: [
        ASSIGNMENT_STATUS.PUBLISHED,
        ASSIGNMENT_STATUS.ACTIVE,
        ASSIGNMENT_STATUS.UNDER_EVALUATION,
        ASSIGNMENT_STATUS.EVALUATED,
        ASSIGNMENT_STATUS.CLOSED,
      ],
    },
    $or: [{ _id: { $in: allocatedIds } }, { visibility: "ALL_INSTITUTE" }],
  };
  if (query.module_scope) filter.module_scope = query.module_scope;
  if (query.training_program_id) {
    filter.training_program_id = toObjectId(query.training_program_id, "training_program_id");
  }
  if (query.training_batch_id) {
    const bId = toObjectId(query.training_batch_id, "training_batch_id");
    filter.$and = [{ $or: [{ training_batch_id: bId }, { training_batch_ids: bId }] }];
  }
  if (query.assignment_type) filter.assignment_type = query.assignment_type;

  const [assignments, submissions, feedbacks] = await Promise.all([
    resolveQuery(tbl_assignment.find(filter)),
    isModelActive(tbl_assignment_submission, "find")
      ? resolveQuery(tbl_assignment_submission.find({ student_id: studentId }))
      : [],
    isModelActive(tbl_assignment_feedback, "find")
      ? resolveQuery(tbl_assignment_feedback.find({ student_id: studentId }))
      : [],
  ]);

  const subMap = new Map(submissions.map((s) => [String(s.assignment_id), s]));
  const fbMap = new Map();
  for (const fb of feedbacks || []) {
    fbMap.set(String(fb.assignment_id), fb);
  }
  const nowMs = now.getTime();

  const items = assignments.map((a) => {
    const alloc = allocMap.get(String(a._id)) || null;
    const sub = subMap.get(String(a._id)) || null;
    const fb = fbMap.get(String(a._id)) || null;
    const effectiveDue = new Date(alloc?.deadline_override || a.due_at);
    const remainingSeconds = Math.max(0, Math.ceil((effectiveDue.getTime() - nowMs) / 1000));
    const isOverdue = nowMs > effectiveDue.getTime() && (!sub || sub.status === SUBMISSION_STATUS.DRAFT);

    return {
      ...a,
      effective_due_at: effectiveDue,
      remaining_seconds: remainingSeconds,
      is_overdue: isOverdue,
      submission_id: sub?._id || null,
      submission_status: sub?.status || null,
      marks_obtained: sub?.results_published ? sub.marks_obtained : null,
      trainer_feedback: sub?.results_published ? fb?.detailed_feedback || fb?.comment || "" : null,
      attempts_used: sub?.attempt_number || 0,
    };
  });

  return {
    all: items,
    active: items.filter((i) => !i.is_overdue && !i.submission_status),
    pending: items.filter((i) => !i.submission_status || i.submission_status === SUBMISSION_STATUS.DRAFT),
    submitted: items.filter((i) =>
      [SUBMISSION_STATUS.SUBMITTED, SUBMISSION_STATUS.LATE_SUBMITTED].includes(i.submission_status),
    ),
    evaluated: items.filter((i) => i.submission_status === SUBMISSION_STATUS.EVALUATED),
    overdue: items.filter((i) => i.is_overdue),
  };
}

export async function getAssignmentDetailsForUser(assignmentId, actor = {}) {
  const assignment = await resolveQuery(
    tbl_assignment.findById(toObjectId(assignmentId, "assignmentId")),
  );
  if (!assignment || assignment.is_deleted) throw httpError(404, "Assignment not found");

  if (actor.role === "Student") {
    if (assignment.status === ASSIGNMENT_STATUS.DRAFT) {
      throw httpError(403, "Unpublished assignment is not accessible");
    }
    if (assignment.visibility !== "ALL_INSTITUTE" && isModelActive(tbl_assignment_allocation, "findOne")) {
      const alloc = await tbl_assignment_allocation.findOne({
        assignment_id: assignment._id,
        student_id: toObjectId(actor.userId, "student_id"),
      });
      if (!alloc) throw httpError(403, "Assignment is not allocated to this student");
    }
  }

  let questions = isModelActive(tbl_assignment_question, "find")
    ? await resolveQuery(tbl_assignment_question.find({ assignment_id: assignment._id }))
    : [];
  if (actor.role === "Student") {
    questions = questions.map((q) => {
      const copy = { ...q };
      delete copy.correct_option_indices;
      return copy;
    });
  }
  return { assignment, questions };
}

export async function submitAssignment(assignmentId, payload = {}, actor = {}, now = new Date()) {
  if (!actor || !actor.userId) throw httpError(401, "Authentication required");
  const studentId = toObjectId(actor.userId, "student_id");
  const assignment = await tbl_assignment.findById(toObjectId(assignmentId, "assignmentId"));
  if (!assignment || assignment.is_deleted) throw httpError(404, "Assignment not found");

  if (
    [
      ASSIGNMENT_STATUS.DRAFT,
      ASSIGNMENT_STATUS.CLOSED,
      ASSIGNMENT_STATUS.ARCHIVED,
      ASSIGNMENT_STATUS.CANCELLED,
    ].includes(assignment.status)
  ) {
    throw httpError(403, "Assignment is not open for submissions");
  }

  let alloc = null;
  if (isModelActive(tbl_assignment_allocation, "findOne")) {
    alloc = await tbl_assignment_allocation.findOne({
      assignment_id: assignment._id,
      student_id: studentId,
    });
    if (!alloc && assignment.visibility !== "ALL_INSTITUTE") {
      throw httpError(403, "You are not assigned to this assignment");
    }
  }

  const isDraft = Boolean(payload.is_draft);
  const effectiveDue = new Date(alloc?.deadline_override || assignment.due_at);
  const isLate = now.getTime() > effectiveDue.getTime();
  if (!isDraft && isLate && !assignment.allow_late_submission) {
    throw httpError(403, "Submission deadline has passed", "DEADLINE_PASSED");
  }
  if (!isDraft && isLate && assignment.allow_late_submission && assignment.late_due_at) {
    if (now.getTime() > new Date(assignment.late_due_at).getTime()) {
      throw httpError(403, "Late submission deadline has passed", "LATE_DEADLINE_PASSED");
    }
  }

  if (Array.isArray(payload.attachments)) {
    const maxBytes = (assignment.max_file_size_mb || 10) * 1024 * 1024;
    for (const file of payload.attachments) {
      validateAttachmentMetadata(file);
      if (Number(file.file_size_bytes || 0) > maxBytes) {
        throw httpError(400, `File exceeds assignment limit of ${assignment.max_file_size_mb || 10} MB`, "INVALID_FILE_SIZE");
      }
    }
  }

  const existing = isModelActive(tbl_assignment_submission, "findOne")
    ? await tbl_assignment_submission.findOne({ assignment_id: assignment._id, student_id: studentId })
    : null;

  if (existing && existing.is_locked && existing.status !== SUBMISSION_STATUS.RESUBMISSION_REQUESTED) {
    throw httpError(403, "Submission is locked and cannot be modified", "SUBMISSION_LOCKED");
  }

  const isResubmission = Boolean(
    existing &&
      existing.status !== SUBMISSION_STATUS.DRAFT &&
      (assignment.allow_resubmission ||
        existing.status === SUBMISSION_STATUS.RESUBMISSION_REQUESTED ||
        (assignment.max_attempts || 1) > existing.attempt_number),
  );

  if (!isDraft && existing && existing.status !== SUBMISSION_STATUS.DRAFT && !isResubmission) {
    throw httpError(403, "Resubmission is not allowed or maximum attempts reached", "MAX_ATTEMPTS_REACHED");
  }

  const nextAttempt = existing
    ? existing.status === SUBMISSION_STATUS.DRAFT
      ? existing.attempt_number
      : existing.attempt_number + 1
    : 1;

  if (!isDraft && nextAttempt > (assignment.max_attempts || 1) && existing?.status !== SUBMISSION_STATUS.RESUBMISSION_REQUESTED) {
    throw httpError(403, "Maximum submission attempts reached", "MAX_ATTEMPTS_REACHED");
  }

  // Coding assignment sandbox execution
  let codingResult = null;
  if (
    !isDraft &&
    [ASSIGNMENT_TYPE.CODING, ASSIGNMENT_TYPE.PROGRAMMING].includes(assignment.assignment_type) &&
    payload.coding_submission?.source_code
  ) {
    const exec = await executeAndEvaluateTestCases({
      language: payload.coding_submission.language,
      sourceCode: payload.coding_submission.source_code,
      problem: assignment.coding_problem || {},
      testCases: assignment.coding_problem?.test_cases || [],
    });
    codingResult = {
      language: payload.coding_submission.language,
      source_code: payload.coding_submission.source_code,
      passed_cases: exec.passed_test_cases ?? exec.passedCount ?? 0,
      total_cases: exec.total_test_cases ?? exec.totalCount ?? 0,
      coding_score: exec.score ?? 0,
    };
  }

  // Objective auto-grading for MCQ / MULTIPLE_SELECT
  let autoMarks = null;
  let finalStatus = isDraft
    ? SUBMISSION_STATUS.DRAFT
    : existing?.status === SUBMISSION_STATUS.RESUBMISSION_REQUESTED
      ? SUBMISSION_STATUS.RESUBMITTED
      : isLate
        ? SUBMISSION_STATUS.LATE_SUBMITTED
        : SUBMISSION_STATUS.SUBMITTED;

  if (
    !isDraft &&
    [ASSIGNMENT_TYPE.MCQ, ASSIGNMENT_TYPE.MULTIPLE_SELECT].includes(assignment.assignment_type) &&
    isModelActive(tbl_assignment_question, "find")
  ) {
    const qs = await resolveQuery(tbl_assignment_question.find({ assignment_id: assignment._id }));
    const ansMap = new Map((payload.answers || []).map((a) => [String(a.question_id), a.selected_indices || []]));
    let earned = 0;
    for (const q of qs) {
      const sel = [...(ansMap.get(String(q._id)) || [])].map(Number).sort().join(",");
      const corr = [...(q.correct_option_indices || [])].map(Number).sort().join(",");
      if (sel && sel === corr) earned += Number(q.marks || 1);
    }
    autoMarks = earned;
    finalStatus = SUBMISSION_STATUS.EVALUATED;
  }

  let submission;
  if (existing) {
    existing.attempt_number = nextAttempt;
    existing.status = finalStatus;
    existing.batch_id = alloc?.batch_id || assignment.training_batch_id || existing.batch_id || null;
    existing.answers = payload.answers || existing.answers;
    existing.text_response = payload.text_response ?? existing.text_response;
    existing.external_links = Array.isArray(payload.external_links)
      ? payload.external_links
      : existing.external_links || [];
    existing.remarks = payload.remarks ?? existing.remarks ?? "";
    existing.resubmission_reason = payload.resubmission_reason ?? existing.resubmission_reason ?? "";
    if (Array.isArray(payload.attachments)) existing.attachments = payload.attachments;
    existing.is_locked = false;
    existing.coding_submission = codingResult || existing.coding_submission;
    existing.is_late = isLate;
    existing.submitted_at = isDraft ? existing.submitted_at : now;
    if (autoMarks !== null) existing.marks_obtained = autoMarks;
    if (typeof existing.save === "function") await existing.save();
    submission = existing;
  } else {
    submission = await tbl_assignment_submission.create({
      assignment_id: assignment._id,
      institute_id: assignment.institute_id,
      batch_id: alloc?.batch_id || assignment.training_batch_id || null,
      student_id: studentId,
      attempt_number: nextAttempt,
      status: finalStatus,
      answers: payload.answers || [],
      text_response: payload.text_response || "",
      external_links: Array.isArray(payload.external_links) ? payload.external_links : [],
      remarks: payload.remarks || "",
      resubmission_reason: payload.resubmission_reason || "",
      attachments: Array.isArray(payload.attachments) ? payload.attachments : [],
      coding_submission: codingResult,
      is_late: isLate,
      submitted_at: isDraft ? null : now,
      marks_obtained: autoMarks,
      results_published: autoMarks !== null ? assignment.results_published : false,
    });
  }

  if (!isDraft && alloc && typeof alloc.save === "function") {
    alloc.status = "SUBMITTED";
    await alloc.save();
  }
  if (!isDraft) {
    await cancelPendingTrainingRemindersByEntity({
      relatedEntityId: assignment._id,
      eventType: "TRAINING_ASSIGNMENT_DEADLINE",
      recipientId: studentId,
    }).catch(() => {});
  }

  if (!isDraft && isModelActive(tbl_assignment_submission_version, "create")) {
    await tbl_assignment_submission_version.create({
      submission_id: submission._id,
      assignment_id: assignment._id,
      student_id: studentId,
      attempt_number: nextAttempt,
      resubmission_reason: payload.resubmission_reason || "",
      is_late: isLate,
      attachments: submission.attachments || [],
      snapshot: {
        answers: submission.answers,
        text_response: submission.text_response,
        external_links: submission.external_links || [],
        remarks: submission.remarks || "",
        coding_submission: submission.coding_submission,
      },
      submitted_at: now,
    });
  }

  if (!isDraft) {
    await sendNotificationSafe({
      userId: studentId,
      title: "Assignment Submission Received",
      message: `Your submission for "${assignment.title}" (Attempt #${nextAttempt}) was received.`,
      meta: { assignment_id: String(assignment._id) },
    });
  }

  return submission;
}

// ==================== EVALUATION, FEEDBACK & ANALYTICS ====================

export async function assignEvaluatorsToAssignment(assignmentId, evaluatorIds = [], actor = {}) {
  const instituteId = await resolveManagerInstitute(actor, {});
  const assignment = await tbl_assignment.findById(toObjectId(assignmentId, "assignmentId"));
  assertAssignmentOwnership(assignment, actor, instituteId);

  assignment.assigned_evaluator_ids = (evaluatorIds || []).map((id) =>
    toObjectId(id, "evaluator_id"),
  );
  if (typeof assignment.save === "function") await assignment.save();

  await cancelPendingTrainingRemindersByEntity({
    relatedEntityId: assignment._id,
    eventType: "TRAINING_ASSIGNMENT_DEADLINE",
  }).catch(() => {});
  return assignment;
}

export async function getEvaluatorAssignmentQueue(actor = {}) {
  if (!actor || !actor.userId) throw httpError(401, "Authentication required");
  const evalId = toObjectId(actor.userId, "evaluator_id");
  const assignments = isModelActive(tbl_assignment, "find")
    ? await resolveQuery(
        tbl_assignment.find({
          is_deleted: { $ne: true },
          assigned_evaluator_ids: evalId,
        }),
      )
    : [];
  return { assignments };
}

export async function evaluateAssignmentSubmission(submissionId, payload = {}, actor = {}) {
  if (!actor || !actor.userId) throw httpError(401, "Authentication required");
  const submission = await tbl_assignment_submission.findById(toObjectId(submissionId, "submissionId"));
  if (!submission) throw httpError(404, "Submission not found");

  const assignment = await tbl_assignment.findById(submission.assignment_id);
  if (!assignment) throw httpError(404, "Assignment not found");

  const isManager = MANAGER_ROLES.has(actor.role);
  const isAssignedEvaluator =
    Array.isArray(assignment.assigned_evaluator_ids) &&
    assignment.assigned_evaluator_ids.map(String).includes(String(actor.userId));
  if (!isManager && !isAssignedEvaluator) {
    throw httpError(403, "Only assigned evaluators or authorized managers can evaluate");
  }
  if (assignment.module_scope === MODULE_SCOPE.TRAINING && actor.role === "Faculty" && assignment.training_batch_id) {
    await assertTrainingContextAccess({
      trainingProgramId: assignment.training_program_id,
      trainingBatchId: assignment.training_batch_id,
      actor,
      instituteId: assignment.institute_id,
    });
  }

  let awarded = Number(payload.marks_obtained ?? 0);
  if (Array.isArray(payload.rubric_scores) && payload.rubric_scores.length > 0) {
    awarded = payload.rubric_scores.reduce((s, r) => s + Number(r.marks || 0), 0);
  }
  if (Number.isNaN(awarded) || awarded < 0) {
    throw httpError(400, "Obtained marks cannot be negative");
  }
  if (awarded > assignment.total_marks) {
    throw httpError(400, `Obtained marks (${awarded}) cannot exceed total_marks (${assignment.total_marks})`);
  }
  const latePenalty =
    submission.is_late && assignment.late_penalty_percentage
      ? Number(((awarded * assignment.late_penalty_percentage) / 100).toFixed(2))
      : 0;
  const finalMarks = Math.max(0, Number((awarded - latePenalty).toFixed(2)));
  const decision = payload.decision || "APPROVED";
  const isDraftEval = Boolean(payload.is_draft);
  const publishResultsNow = !isDraftEval && Boolean(payload.publish_results);

  const existingEval = isModelActive(tbl_assignment_evaluation, "findOne")
    ? await tbl_assignment_evaluation.findOne({ submission_id: submission._id })
    : null;

  let evaluation;
  const auditEntry = {
    actor_id: actor.userId,
    total_marks_awarded: awarded,
    final_marks: finalMarks,
    decision,
    is_draft: isDraftEval,
    results_published: publishResultsNow,
    remarks: payload.comment || "",
    at: new Date(),
  };

  if (existingEval) {
    existingEval.evaluator_id = toObjectId(actor.userId, "evaluator_id");
    existingEval.rubric_scores = payload.rubric_scores || existingEval.rubric_scores || [];
    existingEval.total_marks_awarded = awarded;
    existingEval.late_penalty_applied = latePenalty;
    existingEval.final_marks = finalMarks;
    existingEval.decision = decision;
    existingEval.is_draft = isDraftEval;
    existingEval.results_published = publishResultsNow || existingEval.results_published;
    existingEval.remarks = payload.comment ?? existingEval.remarks ?? "";
    existingEval.detailed_feedback = payload.detailed_feedback ?? existingEval.detailed_feedback ?? "";
    existingEval.audit_trail = [...(existingEval.audit_trail || []), auditEntry];
    if (typeof existingEval.save === "function") await existingEval.save();
    evaluation = existingEval;
  } else {
    evaluation = await tbl_assignment_evaluation.create({
      assignment_id: assignment._id,
      submission_id: submission._id,
      student_id: submission.student_id,
      evaluator_id: toObjectId(actor.userId, "evaluator_id"),
      rubric_scores: payload.rubric_scores || [],
      total_marks_awarded: awarded,
      late_penalty_applied: latePenalty,
      final_marks: finalMarks,
      decision,
      is_draft: isDraftEval,
      results_published: publishResultsNow,
      passing_marks: assignment.passing_marks || 0,
      remarks: payload.comment || "",
      detailed_feedback: payload.detailed_feedback || "",
      audit_trail: [auditEntry],
    });
  }

  submission.marks_obtained = finalMarks;
  submission.evaluated_by = toObjectId(actor.userId, "evaluator_id");
  submission.status = isDraftEval
    ? SUBMISSION_STATUS.UNDER_EVALUATION
    : decision === "RESUBMISSION_REQUESTED"
      ? SUBMISSION_STATUS.RESUBMISSION_REQUESTED
      : decision === "REJECTED"
        ? SUBMISSION_STATUS.REJECTED
        : SUBMISSION_STATUS.EVALUATED;
  submission.is_locked = decision !== "RESUBMISSION_REQUESTED" && !isDraftEval;
  if (publishResultsNow) submission.results_published = true;
  if (typeof submission.save === "function") await submission.save();

  if (payload.comment || payload.detailed_feedback) {
    await tbl_assignment_feedback.create({
      assignment_id: assignment._id,
      submission_id: submission._id,
      student_id: submission.student_id,
      evaluator_id: toObjectId(actor.userId, "evaluator_id"),
      comment: payload.comment || "",
      detailed_feedback: payload.detailed_feedback || "",
    });
  }

  if (!isDraftEval) {
    await sendNotificationSafe({
      userId: submission.student_id,
      title:
        decision === "RESUBMISSION_REQUESTED"
          ? "Resubmission Requested"
          : publishResultsNow
            ? "Assignment Marks & Feedback Published"
            : "Assignment Evaluated",
      message:
        decision === "RESUBMISSION_REQUESTED"
          ? `Resubmission requested for "${assignment.title}".`
          : publishResultsNow
            ? `Your marks (${finalMarks}/${assignment.total_marks}) for "${assignment.title}" are published.`
            : `Your submission for "${assignment.title}" has been ${decision.toLowerCase()}.`,
      meta: { assignment_id: String(assignment._id), submission_id: String(submission._id) },
    });
  }

  return evaluation;
}

export async function publishAssignmentResults(assignmentId, actor = {}) {
  const instituteId = await resolveManagerInstitute(actor, {});
  const assignment = await tbl_assignment.findById(toObjectId(assignmentId, "assignmentId"));
  assertAssignmentOwnership(assignment, actor, instituteId);

  assignment.results_published = true;
  assignment.status = ASSIGNMENT_STATUS.EVALUATED;
  if (typeof assignment.save === "function") await assignment.save();

  await cancelPendingTrainingRemindersByEntity({
    relatedEntityId: assignment._id,
    eventType: "TRAINING_ASSIGNMENT_DEADLINE",
  }).catch(() => {});

  if (isModelActive(tbl_assignment_submission, "updateMany")) {
    await tbl_assignment_submission.updateMany(
      { assignment_id: assignment._id },
      { $set: { results_published: true } },
    );
  }
  return assignment;
}

export async function dispatchAssignmentReminders(assignmentId, actor = {}, now = new Date()) {
  const instituteId = await resolveManagerInstitute(actor, {});
  const assignment = await tbl_assignment.findById(toObjectId(assignmentId, "assignmentId"));
  assertAssignmentOwnership(assignment, actor, instituteId);

  const minutesUntilDue = Math.round((new Date(assignment.due_at).getTime() - now.getTime()) / 60000);
  const intervals = assignment.reminder_intervals_minutes || [1440, 60];
  const dueIntervals = intervals.filter((iv) => minutesUntilDue >= 0 && minutesUntilDue <= iv);
  if (dueIntervals.length === 0) return { sentCount: 0 };

  const allocs = isModelActive(tbl_assignment_allocation, "find")
    ? await resolveQuery(tbl_assignment_allocation.find({ assignment_id: assignment._id }))
    : [];

  let sentCount = 0;
  for (const iv of dueIntervals) {
    for (const a of allocs) {
      const exists = isModelActive(tbl_assignment_reminder, "findOne")
        ? await tbl_assignment_reminder.findOne({
            assignment_id: assignment._id,
            student_id: a.student_id,
            interval_minutes: iv,
          })
        : null;
      if (exists) continue;
      await tbl_assignment_reminder.create({
        assignment_id: assignment._id,
        student_id: a.student_id,
        interval_minutes: iv,
      });
      await sendNotificationSafe({
        userId: a.student_id,
        title: `Assignment Deadline Reminder (${iv}m)`,
        message: `"${assignment.title}" is due in ~${minutesUntilDue} minutes.`,
        meta: { assignment_id: String(assignment._id), interval_minutes: iv },
      });
      sentCount += 1;
    }
  }
  return { sentCount };
}

export async function getAssignmentAnalytics(assignmentId, actor = {}) {
  const instituteId = await resolveManagerInstitute(actor, {});
  const assignment = await tbl_assignment.findById(toObjectId(assignmentId, "assignmentId"));
  assertAssignmentOwnership(assignment, actor, instituteId);

  const [allocs, subs] = await Promise.all([
    isModelActive(tbl_assignment_allocation, "find")
      ? resolveQuery(tbl_assignment_allocation.find({ assignment_id: assignment._id }))
      : [],
    isModelActive(tbl_assignment_submission, "find")
      ? resolveQuery(tbl_assignment_submission.find({ assignment_id: assignment._id }))
      : [],
  ]);

  const submitted = subs.filter((s) => s.status !== SUBMISSION_STATUS.DRAFT);
  const evaluated = submitted.filter((s) => s.status === SUBMISSION_STATUS.EVALUATED);
  const late = submitted.filter((s) => s.is_late);
  const scores = evaluated.map((s) => Number(s.marks_obtained || 0));

  return {
    assignment_id: String(assignment._id),
    title: assignment.title,
    total_assigned: allocs.length,
    total_submissions: submitted.length,
    pending_submissions: Math.max(0, allocs.length - submitted.length),
    late_submissions: late.length,
    evaluated_submissions: evaluated.length,
    pending_evaluations: Math.max(0, submitted.length - evaluated.length),
    average_score:
      scores.length > 0 ? Number((scores.reduce((s, v) => s + v, 0) / scores.length).toFixed(2)) : null,
    highest_score: scores.length > 0 ? Math.max(...scores) : null,
    lowest_score: scores.length > 0 ? Math.min(...scores) : null,
    completion_percentage:
      allocs.length > 0 ? Number(((submitted.length / allocs.length) * 100).toFixed(2)) : 0,
  };
}

// Keep tbl_assignment_attachment referenced for upload handler
export { tbl_assignment_attachment };

// ==================== S12-06 TRAINING ASSIGNMENT EXTENSIONS ====================

const ACTIVE_ENROLLMENT_STATUSES = ["ENROLLED", "CONFIRMED", "ACTIVE", "IN_PROGRESS", "COMPLETED"];

export async function cancelAssignment(assignmentId, reason = "", actor = {}) {
  const instituteId = await resolveManagerInstitute(actor, {});
  const assignment = await tbl_assignment.findById(toObjectId(assignmentId, "assignmentId"));
  assertAssignmentOwnership(assignment, actor, instituteId);

  if ([ASSIGNMENT_STATUS.ARCHIVED, ASSIGNMENT_STATUS.CANCELLED].includes(assignment.status)) {
    throw httpError(400, "Assignment is already archived or cancelled");
  }

  assignment.status = ASSIGNMENT_STATUS.CANCELLED;
  assignment.status_history = assignment.status_history || [];
  assignment.status_history.push({
    status: ASSIGNMENT_STATUS.CANCELLED,
    changed_by: actor.userId ? toObjectId(actor.userId, "userId") : null,
    reason: reason || "Assignment cancelled",
    changed_at: new Date(),
  });
  if (typeof assignment.save === "function") await assignment.save();

  await cancelPendingTrainingRemindersByEntity({
    relatedEntityId: assignment._id,
    eventType: "TRAINING_ASSIGNMENT_DEADLINE",
  }).catch(() => {});

  if (isModelActive(tbl_assignment_allocation, "find")) {
    const allocs = await resolveQuery(tbl_assignment_allocation.find({ assignment_id: assignment._id }));
    for (const a of allocs) {
      await sendNotificationSafe({
        userId: a.student_id,
        title: "Assignment Cancelled",
        message: `"${assignment.title}" has been cancelled.${reason ? ` Reason: ${reason}` : ""}`,
        meta: { assignment_id: String(assignment._id) },
      });
    }
  }
  return assignment;
}

export async function previewTrainingAssignmentDistribution(assignmentId, payload = {}, actor = {}) {
  const instituteId = await resolveManagerInstitute(actor, payload);
  const assignment = await tbl_assignment.findById(toObjectId(assignmentId, "assignmentId"));
  assertAssignmentOwnership(assignment, actor, instituteId);

  const rawBatchIds = Array.isArray(payload.batch_ids)
    ? payload.batch_ids
    : payload.batch_id
      ? [payload.batch_id]
      : assignment.training_batch_id
        ? [assignment.training_batch_id]
        : [];
  if (rawBatchIds.length === 0) throw httpError(400, "At least one batch_id is required");

  const batchIds = rawBatchIds.map((id) => toObjectId(id, "batch_id"));
  for (const bId of batchIds) {
    await assertTrainingContextAccess({
      trainingProgramId: assignment.training_program_id,
      trainingBatchId: bId,
      actor,
      instituteId,
    });
  }

  const enrollments = isModelActive(tbl_training_enrollment, "find")
    ? await resolveQuery(
        tbl_training_enrollment
          .find({ batch_id: { $in: batchIds }, status: { $in: ACTIVE_ENROLLMENT_STATUSES } })
          .populate("student_id", "student_name email"),
      )
    : [];

  const selectedSet = Array.isArray(payload.student_ids) && payload.student_ids.length > 0
    ? new Set(payload.student_ids.map((id) => String(toObjectId(id, "student_id"))))
    : null;

  const eligibleMap = new Map();
  for (const enr of enrollments) {
    const stuObj = enr.student_id && typeof enr.student_id === "object" ? enr.student_id : null;
    const sid = String(stuObj?._id || enr.student_id);
    if (selectedSet && !selectedSet.has(sid)) continue;
    if (!eligibleMap.has(sid)) {
      eligibleMap.set(sid, {
        student_id: sid,
        student_name: stuObj?.student_name || "Student",
        email: stuObj?.email || "",
        batch_id: String(enr.batch_id),
      });
    }
  }

  const existingAllocs = isModelActive(tbl_assignment_allocation, "find")
    ? await resolveQuery(tbl_assignment_allocation.find({ assignment_id: assignment._id }))
    : [];
  const existingSet = new Set(existingAllocs.map((a) => String(a.student_id)));
  const eligible = [...eligibleMap.values()];
  const newRecipients = eligible.filter((s) => !existingSet.has(s.student_id));

  return {
    target_count: eligible.length,
    already_assigned_count: eligible.length - newRecipients.length,
    new_recipients_count: newRecipients.length,
    eligible_students: eligible,
  };
}

export async function distributeTrainingAssignment(assignmentId, payload = {}, actor = {}) {
  const instituteId = await resolveManagerInstitute(actor, payload);
  const assignment = await tbl_assignment.findById(toObjectId(assignmentId, "assignmentId"));
  assertAssignmentOwnership(assignment, actor, instituteId);

  if ([ASSIGNMENT_STATUS.ARCHIVED, ASSIGNMENT_STATUS.CANCELLED].includes(assignment.status)) {
    throw httpError(400, "Cannot distribute archived or cancelled assignment");
  }

  const rawBatchIds = Array.isArray(payload.batch_ids)
    ? payload.batch_ids
    : payload.batch_id
      ? [payload.batch_id]
      : assignment.training_batch_id
        ? [assignment.training_batch_id]
        : [];
  if (rawBatchIds.length === 0) throw httpError(400, "At least one batch_id is required");

  const batchIds = rawBatchIds.map((id) => toObjectId(id, "batch_id"));
  for (const bId of batchIds) {
    await assertTrainingContextAccess({
      trainingProgramId: assignment.training_program_id,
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

  const enrolledByStudent = new Map();
  for (const enr of enrollments) {
    const sid = String(enr.student_id?._id || enr.student_id);
    if (!enrolledByStudent.has(sid)) enrolledByStudent.set(sid, enr.batch_id);
  }

  let targetEntries = [];
  if (Array.isArray(payload.student_ids) && payload.student_ids.length > 0) {
    for (const rawId of payload.student_ids) {
      const sid = String(toObjectId(rawId, "student_id"));
      const batchIdForStudent = enrolledByStudent.get(sid);
      if (!batchIdForStudent) {
        throw httpError(400, `Student ${sid} is not actively assigned to the target batch`);
      }
      targetEntries.push({ student_id: sid, batch_id: batchIdForStudent });
    }
  } else {
    targetEntries = [...enrolledByStudent.entries()].map(([student_id, batch_id]) => ({
      student_id,
      batch_id,
    }));
  }

  let allocatedCount = 0;
  let skippedDuplicate = 0;
  for (const entry of targetEntries) {
    const existing = isModelActive(tbl_assignment_allocation, "findOne")
      ? await tbl_assignment_allocation.findOne({
          assignment_id: assignment._id,
          student_id: entry.student_id,
        })
      : null;
    if (existing) {
      skippedDuplicate += 1;
      continue;
    }

    await tbl_assignment_allocation.create({
      assignment_id: assignment._id,
      institute_id: assignment.institute_id,
      batch_id: entry.batch_id,
      student_id: entry.student_id,
      deadline_override: payload.deadline_override ? new Date(payload.deadline_override) : null,
      assigned_by: actor.userId ? toObjectId(actor.userId, "userId") : null,
    });
    allocatedCount += 1;

    await sendNotificationSafe({
      userId: entry.student_id,
      title: "New Training Assignment",
      message: `You have been assigned "${assignment.title}".`,
      meta: { assignment_id: String(assignment._id), batch_id: String(entry.batch_id) },
    });
  }

  if (assignment.institute_id && allocatedCount > 0) {
    const newlyAssignedRecipients = targetEntries.map((e) => ({
      recipientId: String(e.student_id),
      role: "Student",
    }));
    await dispatchTrainingNotification({
      instituteId: assignment.institute_id,
      eventType: "TRAINING_ASSIGNMENT_PUBLISHED",
      category: "TRAINING_ASSIGNMENT",
      priority: "NORMAL",
      recipients: newlyAssignedRecipients,
      title: "New Training Assignment",
      message: `You have been assigned "${assignment.title}".`,
      deepLink: "/student/training",
      relatedEntityType: "ASSIGNMENT",
      relatedEntityId: assignment._id,
      idempotencyPrefix: `TRG_ASSIGN_PUB_${assignment._id}`,
    }).catch(() => {});

    const dueTs = assignment.due_at ? new Date(assignment.due_at) : null;
    if (dueTs && dueTs > new Date()) {
      const intervals = Array.isArray(assignment.reminder_intervals_minutes)
        ? assignment.reminder_intervals_minutes
        : [1440, 60];
      for (const offset of intervals) {
        const remindAt = new Date(dueTs.getTime() - Number(offset) * 60000);
        if (remindAt > new Date()) {
          await dispatchTrainingNotification({
            instituteId: assignment.institute_id,
            eventType: "TRAINING_ASSIGNMENT_DEADLINE",
            category: "TRAINING_ASSIGNMENT",
            priority: "HIGH",
            recipients: newlyAssignedRecipients,
            title: `Assignment Deadline Approaching: ${assignment.title}`,
            message: `"${assignment.title}" is due on ${dueTs.toLocaleString()}.`,
            deepLink: "/student/training",
            relatedEntityType: "ASSIGNMENT",
            relatedEntityId: assignment._id,
            idempotencyPrefix: `TRG_ASSIGN_REM_${assignment._id}_${offset}`,
            scheduledFor: remindAt,
          }).catch(() => {});
        }
      }
    }
  }

  const batchSet = new Set([
    ...(assignment.training_batch_ids || []).map(String),
    ...batchIds.map(String),
  ]);
  assignment.training_batch_ids = [...batchSet];
  assignment.distribution_history = assignment.distribution_history || [];
  assignment.distribution_history.push({
    batch_id: batchIds[0],
    mode: Array.isArray(payload.student_ids) && payload.student_ids.length > 0 ? "SELECTED_STUDENTS" : "BATCH",
    target_count: targetEntries.length,
    distributed_count: allocatedCount,
    distributed_by: actor.userId ? toObjectId(actor.userId, "userId") : null,
    distributed_at: new Date(),
  });
  if (payload.publish_now && assignment.status === ASSIGNMENT_STATUS.DRAFT) {
    assignment.status = ASSIGNMENT_STATUS.PUBLISHED;
  }
  if (typeof assignment.save === "function") await assignment.save();

  await cancelPendingTrainingRemindersByEntity({
    relatedEntityId: assignment._id,
    eventType: "TRAINING_ASSIGNMENT_DEADLINE",
  }).catch(() => {});

  return {
    allocatedCount,
    skippedDuplicate,
    targetCount: targetEntries.length,
    distribution_history: assignment.distribution_history,
  };
}

export async function getAssignmentDistributionInfo(assignmentId, actor = {}) {
  const instituteId = await resolveManagerInstitute(actor, {});
  const assignment = await tbl_assignment.findById(toObjectId(assignmentId, "assignmentId"));
  assertAssignmentOwnership(assignment, actor, instituteId);

  const recipients = isModelActive(tbl_assignment_allocation, "find")
    ? await resolveQuery(
        tbl_assignment_allocation
          .find({ assignment_id: assignment._id })
          .populate("student_id", "student_name email")
          .populate("batch_id", "batch_name batch_code"),
      )
    : [];

  return {
    recipients,
    distribution_history: assignment.distribution_history || [],
  };
}

export async function getAssignmentSubmissions(assignmentId, query = {}, actor = {}) {
  const instituteId = await resolveManagerInstitute(actor, query);
  const assignment = await tbl_assignment.findById(toObjectId(assignmentId, "assignmentId"));
  assertAssignmentOwnership(assignment, actor, instituteId);

  if (assignment.module_scope === MODULE_SCOPE.TRAINING && actor.role === "Faculty" && assignment.training_batch_id) {
    await assertTrainingContextAccess({
      trainingProgramId: assignment.training_program_id,
      trainingBatchId: assignment.training_batch_id,
      actor,
      instituteId,
    });
  }

  const filter = { assignment_id: assignment._id };
  if (query.status) filter.status = query.status;
  if (query.batch_id) filter.batch_id = toObjectId(query.batch_id, "batch_id");

  const submissions = isModelActive(tbl_assignment_submission, "find")
    ? await resolveQuery(
        tbl_assignment_submission
          .find(filter)
          .populate("student_id", "student_name email")
          .sort({ updatedAt: -1 }),
      )
    : [];

  return { assignment, submissions };
}

export async function getSubmissionHistory(assignmentId, studentIdParam = null, actor = {}) {
  if (!actor || !actor.userId) throw httpError(401, "Authentication required");
  const aId = toObjectId(assignmentId, "assignmentId");
  const assignment = await resolveQuery(tbl_assignment.findById(aId));
  if (!assignment || assignment.is_deleted) throw httpError(404, "Assignment not found");

  const targetStudentId =
    actor.role === "Student"
      ? toObjectId(actor.userId, "student_id")
      : toObjectId(studentIdParam || actor.userId, "student_id");

  if (actor.role === "Student" && studentIdParam && String(studentIdParam) !== String(actor.userId)) {
    throw httpError(403, "Students can only view their own submission history");
  }
  if (actor.role !== "Student") {
    const instituteId = await resolveManagerInstitute(actor, {});
    assertAssignmentOwnership(assignment, actor, instituteId);
  }

  const [submission, versions, evaluation, feedbacks] = await Promise.all([
    isModelActive(tbl_assignment_submission, "findOne")
      ? resolveQuery(tbl_assignment_submission.findOne({ assignment_id: aId, student_id: targetStudentId }))
      : null,
    isModelActive(tbl_assignment_submission_version, "find")
      ? resolveQuery(
          tbl_assignment_submission_version
            .find({ assignment_id: aId, student_id: targetStudentId })
            .sort({ attempt_number: -1 }),
        )
      : [],
    isModelActive(tbl_assignment_evaluation, "findOne")
      ? resolveQuery(tbl_assignment_evaluation.findOne({ assignment_id: aId, student_id: targetStudentId }))
      : null,
    isModelActive(tbl_assignment_feedback, "find")
      ? resolveQuery(
          tbl_assignment_feedback
            .find({ assignment_id: aId, student_id: targetStudentId })
            .sort({ createdAt: -1 }),
        )
      : [],
  ]);

  const hideUnpublishedMarks = actor.role === "Student" && !submission?.results_published;
  return {
    submission: hideUnpublishedMarks && submission ? { ...submission, marks_obtained: null } : submission,
    versions,
    evaluation: hideUnpublishedMarks ? null : evaluation,
    feedbacks: hideUnpublishedMarks ? [] : feedbacks,
  };
}

export async function uploadAssignmentAttachment(assignmentId, file, options = {}, actor = {}) {
  if (!actor || !actor.userId) throw httpError(401, "Authentication required");
  if (!file) throw httpError(400, "Uploaded file is required");

  const aId = toObjectId(assignmentId, "assignmentId");
  const assignment = await tbl_assignment.findById(aId);
  if (!assignment || assignment.is_deleted) throw httpError(404, "Assignment not found");

  const isRef = Boolean(options.isReferenceMaterial);
  if (isRef && actor.role === "Student") {
    throw httpError(403, "Only trainers or coordinators can upload reference materials");
  }
  if (actor.role !== "Student") {
    const instituteId = await resolveManagerInstitute(actor, {});
    assertAssignmentOwnership(assignment, actor, instituteId);
  }

  validateAttachmentMetadata({
    file_name: file.originalname,
    mime_type: file.mimetype,
    file_size_bytes: file.size,
  });

  const attachment = await tbl_assignment_attachment.create({
    assignment_id: assignment._id,
    submission_id: options.submissionId ? toObjectId(options.submissionId, "submission_id") : null,
    uploaded_by: toObjectId(actor.userId, "userId"),
    file_name: file.originalname,
    mime_type: file.mimetype,
    file_size_bytes: file.size,
    storage_path: file.path || file.filename,
    is_reference_material: isRef,
  });

  return {
    _id: attachment._id,
    assignment_id: attachment.assignment_id,
    file_name: attachment.file_name,
    mime_type: attachment.mime_type,
    file_size_bytes: attachment.file_size_bytes,
    is_reference_material: attachment.is_reference_material,
  };
}

export async function downloadAssignmentAttachment(attachmentId, actor = {}) {
  if (!actor || !actor.userId) throw httpError(401, "Authentication required");
  const att = await resolveQuery(tbl_assignment_attachment.findById(toObjectId(attachmentId, "attachmentId")));
  if (!att) throw httpError(404, "Attachment not found");

  const assignment = await resolveQuery(tbl_assignment.findById(att.assignment_id));
  if (!assignment || assignment.is_deleted) throw httpError(404, "Assignment not found");

  if (actor.role === "Student") {
    if (!att.is_reference_material && String(att.uploaded_by) !== String(actor.userId)) {
      throw httpError(403, "You are not authorized to access another student's attachment");
    }
    if (assignment.visibility !== "ALL_INSTITUTE" && isModelActive(tbl_assignment_allocation, "findOne")) {
      const alloc = await tbl_assignment_allocation.findOne({
        assignment_id: assignment._id,
        student_id: toObjectId(actor.userId, "student_id"),
      });
      if (!alloc) throw httpError(403, "You are not allocated to this assignment");
    }
  } else {
    const instituteId = await resolveManagerInstitute(actor, {});
    assertAssignmentOwnership(assignment, actor, instituteId);
  }

  return att;
}

export async function getTrainingAssignmentDashboardAnalytics(query = {}, actor = {}) {
  const instituteId = await resolveManagerInstitute(actor, query);
  const filter = { is_deleted: { $ne: true }, module_scope: MODULE_SCOPE.TRAINING };
  if (instituteId) filter.institute_id = instituteId;
  if (query.training_program_id) {
    filter.training_program_id = toObjectId(query.training_program_id, "training_program_id");
  }
  if (query.training_batch_id) {
    const bId = toObjectId(query.training_batch_id, "training_batch_id");
    filter.$or = [{ training_batch_id: bId }, { training_batch_ids: bId }];
  }

  const assignments = await resolveQuery(tbl_assignment.find(filter));
  const assignmentIds = assignments.map((a) => a._id);

  const [allocs, subs, batches] = await Promise.all([
    assignmentIds.length > 0 && isModelActive(tbl_assignment_allocation, "find")
      ? resolveQuery(
          tbl_assignment_allocation
            .find({ assignment_id: { $in: assignmentIds } })
            .populate("student_id", "student_name email"),
        )
      : [],
    assignmentIds.length > 0 && isModelActive(tbl_assignment_submission, "find")
      ? resolveQuery(tbl_assignment_submission.find({ assignment_id: { $in: assignmentIds } }))
      : [],
    isModelActive(tbl_training_batch, "find")
      ? resolveQuery(tbl_training_batch.find({ is_deleted: { $ne: true }, ...(instituteId ? { institute_id: instituteId } : {}) }))
      : [],
  ]);

  const batchMap = new Map(batches.map((b) => [String(b._id), b]));
  const submittedSubs = subs.filter((s) => s.status !== SUBMISSION_STATUS.DRAFT);
  const evaluatedSubs = submittedSubs.filter((s) => s.status === SUBMISSION_STATUS.EVALUATED);
  const lateSubs = submittedSubs.filter((s) => s.is_late || s.status === SUBMISSION_STATUS.LATE_SUBMITTED);
  const resubRequests = subs.filter((s) => s.status === SUBMISSION_STATUS.RESUBMISSION_REQUESTED);
  const evalScores = evaluatedSubs.map((s) => Number(s.marks_obtained || 0));

  const subByKey = new Map(subs.map((s) => [`${String(s.assignment_id)}:${String(s.student_id)}`, s]));

  // Batch-wise breakdown
  const batchStatsMap = new Map();
  for (const a of assignments) {
    const bIds = new Set([
      ...(a.training_batch_id ? [String(a.training_batch_id)] : []),
      ...(a.training_batch_ids || []).map(String),
    ]);
    for (const bid of bIds) {
      if (!batchStatsMap.has(bid)) {
        const b = batchMap.get(bid);
        batchStatsMap.set(bid, {
          batch_id: bid,
          batch_name: b?.batch_name || b?.batch_code || "Batch",
          assignment_ids: new Set(),
          total_assigned: 0,
          submission_count: 0,
          scores: [],
        });
      }
      batchStatsMap.get(bid).assignment_ids.add(String(a._id));
    }
  }

  // Student-wise breakdown
  const studentStatsMap = new Map();
  for (const al of allocs) {
    const stuObj = al.student_id && typeof al.student_id === "object" ? al.student_id : null;
    const sid = String(stuObj?._id || al.student_id);
    if (!studentStatsMap.has(sid)) {
      studentStatsMap.set(sid, {
        student_id: sid,
        student_name: stuObj?.student_name || "Student",
        assignments_assigned: 0,
        assignments_submitted: 0,
        late_submissions: 0,
        completed_evaluations: 0,
        scores: [],
      });
    }
    const st = studentStatsMap.get(sid);
    st.assignments_assigned += 1;

    const sub = subByKey.get(`${String(al.assignment_id)}:${sid}`);
    const isSubmitted = sub && sub.status !== SUBMISSION_STATUS.DRAFT;
    if (isSubmitted) {
      st.assignments_submitted += 1;
      if (sub.is_late || sub.status === SUBMISSION_STATUS.LATE_SUBMITTED) st.late_submissions += 1;
      if (sub.status === SUBMISSION_STATUS.EVALUATED) {
        st.completed_evaluations += 1;
        st.scores.push(Number(sub.marks_obtained || 0));
      }
    }

    const bid = al.batch_id ? String(al.batch_id) : null;
    if (bid && batchStatsMap.has(bid)) {
      const bs = batchStatsMap.get(bid);
      bs.total_assigned += 1;
      if (isSubmitted) bs.submission_count += 1;
      if (sub && sub.status === SUBMISSION_STATUS.EVALUATED) {
        bs.scores.push(Number(sub.marks_obtained || 0));
      }
    }
  }

  const batch_analytics = [...batchStatsMap.values()].map((b) => ({
    batch_id: b.batch_id,
    batch_name: b.batch_name,
    assignment_count: b.assignment_ids.size,
    total_assigned: b.total_assigned,
    submission_count: b.submission_count,
    pending_count: Math.max(0, b.total_assigned - b.submission_count),
    completion_percentage:
      b.total_assigned > 0 ? Number(((b.submission_count / b.total_assigned) * 100).toFixed(2)) : 0,
    average_marks:
      b.scores.length > 0 ? Number((b.scores.reduce((s, v) => s + v, 0) / b.scores.length).toFixed(2)) : null,
  }));

  const student_analytics = [...studentStatsMap.values()].map((s) => ({
    student_id: s.student_id,
    student_name: s.student_name,
    assignments_assigned: s.assignments_assigned,
    assignments_submitted: s.assignments_submitted,
    pending_assignments: Math.max(0, s.assignments_assigned - s.assignments_submitted),
    late_submissions: s.late_submissions,
    completed_evaluations: s.completed_evaluations,
    average_marks:
      s.scores.length > 0 ? Number((s.scores.reduce((acc, v) => acc + v, 0) / s.scores.length).toFixed(2)) : null,
  }));

  return {
    summary: {
      total_assignments: assignments.length,
      published_assignments: assignments.filter((a) => a.status === ASSIGNMENT_STATUS.PUBLISHED).length,
      active_assignments: assignments.filter((a) =>
        [ASSIGNMENT_STATUS.PUBLISHED, ASSIGNMENT_STATUS.ACTIVE].includes(a.status),
      ).length,
      closed_assignments: assignments.filter((a) => a.status === ASSIGNMENT_STATUS.CLOSED).length,
      total_assigned_students: allocs.length,
      total_submissions: submittedSubs.length,
      pending_submissions: Math.max(0, allocs.length - submittedSubs.length),
      evaluated_submissions: evaluatedSubs.length,
      late_submissions: lateSubs.length,
      resubmission_requests: resubRequests.length,
      completion_percentage:
        allocs.length > 0 ? Number(((submittedSubs.length / allocs.length) * 100).toFixed(2)) : 0,
      average_marks:
        evalScores.length > 0
          ? Number((evalScores.reduce((s, v) => s + v, 0) / evalScores.length).toFixed(2))
          : null,
    },
    batch_analytics,
    student_analytics,
  };
}
