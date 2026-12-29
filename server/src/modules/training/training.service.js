import crypto from "crypto";
import mongoose from "mongoose";
import { dispatchTrainingNotification } from "./trainingNotification.service.js";
import tbl_training_program, {
  ATTENDANCE_CORRECTION_STATUSES,
  QUALIFICATION_VERIFICATION_STATUSES,
  SKILL_PROFICIENCY_LEVELS,
  TRAINER_STATUSES,
  TRAINER_TYPES,
  TRAINER_VERIFICATION_STATUSES,
  TRAINING_ATTENDANCE_STATUSES,
  TRAINING_BATCH_STATUSES,
  TRAINING_ENROLLMENT_STATUSES,
  TRAINING_LEVELS,
  TRAINING_MATERIAL_TYPES,
  TRAINING_MODES,
  TRAINING_PROGRAM_STATUSES,
  TRAINING_SESSION_STATUSES,
  tbl_trainer_profile,
  tbl_training_attendance,
  tbl_training_batch,
  tbl_training_enrollment,
  tbl_training_feedback,
  tbl_training_material,
  tbl_training_module,
  tbl_training_session,
  tbl_training_trainer_assignment,
} from "./training.model.js";
import tbl_student from "../student/student.model.js";
import tbl_tpo from "../tpo/tpo.model.js";
import tbl_notification from "../notifications/notification.model.js";
import tbl_audit_log from "../audit/auditLog.model.js";
import { resolveCanonicalTpoInstituteId } from "../../utils/instituteScope.js";

const COORDINATOR_ROLES = new Set(["Admin", "TPO", "College"]);
const TRAINER_ROLES = new Set(["Faculty", "Evaluator"]);

export const DEFAULT_TRAINING_CATEGORIES = [
  "Aptitude Training",
  "Quantitative Aptitude",
  "Logical Reasoning",
  "Verbal Ability",
  "Programming and Coding",
  "Data Structures and Algorithms",
  "Technical Skills",
  "Communication Skills",
  "Soft Skills",
  "Group Discussion",
  "Interview Preparation",
  "Resume Preparation",
  "Company-specific Preparation",
  "Industry-specific Training",
];

function httpError(statusCode, message) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

function toObjectId(val, label = "id") {
  if (!val) throw httpError(400, `${label} is required`);
  if (val instanceof mongoose.Types.ObjectId) return val;
  if (!mongoose.Types.ObjectId.isValid(String(val))) {
    throw httpError(400, `Invalid ${label}`);
  }
  return new mongoose.Types.ObjectId(String(val));
}

async function resolveQuery(q) {
  if (!q) return q;
  if (typeof q.lean === "function") return q.lean();
  return q;
}

function isModelActive(model, fn) {
  return Boolean(model && typeof model[fn] === "function");
}

async function recordTrainingAudit({ actor, targetId, instituteId, action, metadata = {} }) {
  try {
    if (!isModelActive(tbl_audit_log, "create")) return;
    await tbl_audit_log.create({
      actor_id: toObjectId(actor.userId || targetId, "actorId"),
      actor_role: actor.role || "System",
      target_user_id: toObjectId(actor.userId || targetId, "targetUserId"),
      target_model: "tbl_training_program",
      target_id: toObjectId(targetId, "targetId"),
      institute_id: instituteId || null,
      action,
      metadata,
    });
  } catch {
    // Non-blocking audit
  }
}

async function sendTrainingNotification({ userId, title, message, type = "TRAINING_UPDATE", metadata = {} }) {
  try {
    if (!userId || !isModelActive(tbl_notification, "create")) return;
    await tbl_notification.create({
      user_id: userId,
      title,
      message,
      type,
      metadata,
    });
  } catch {
    // Non-blocking notification
  }
}

export async function resolveTrainingActor(actor = {}, query = {}) {
  const role = actor.role || "";
  const isAdmin = role === "Admin";
  const isCoordinator = COORDINATOR_ROLES.has(role);
  const isTrainer = TRAINER_ROLES.has(role);
  const isStudent = role === "Student";
  const userId = actor.userId || actor.id || null;
  if (!userId) throw httpError(401, "Authentication required");

  let instituteId = actor.instituteId || actor.collegeId || actor.college_id || null;

  if (!isAdmin && !instituteId) {
    if (isStudent && isModelActive(tbl_student, "findById")) {
      const st = await resolveQuery(tbl_student.findById(userId));
      instituteId = st?.institute_id || st?.college_id || null;
    } else if ((role === "TPO" || role === "College") && isModelActive(tbl_tpo, "findById")) {
      const tpo = await resolveQuery(tbl_tpo.findById(userId));
      instituteId = resolveCanonicalTpoInstituteId(tpo);
    }
  }

  if (isAdmin && query.institute_id) {
    instituteId = toObjectId(query.institute_id, "institute_id");
  }

  if (!isAdmin && !instituteId) {
    throw httpError(403, `${role || "User"} institute scope is not configured`);
  }

  return {
    userId: toObjectId(userId, "userId"),
    role,
    isAdmin,
    isCoordinator,
    isTrainer,
    isStudent,
    isManager: isCoordinator || isTrainer,
    instituteId: instituteId ? toObjectId(instituteId, "instituteId") : null,
  };
}

function assertProgramAccess(program, ctx) {
  if (!program || program.is_deleted) throw httpError(404, "Training program not found");
  if (!ctx.isAdmin && program.institute_id && String(program.institute_id) !== String(ctx.instituteId)) {
    throw httpError(403, "Cross-institution training program access denied");
  }
  if (ctx.isStudent && program.status === "DRAFT") {
    throw httpError(403, "Draft training programs are not visible to students");
  }
}

const ALLOWED_STATUS_TRANSITIONS = {
  DRAFT: ["PUBLISHED", "SCHEDULED", "CANCELLED", "ARCHIVED"],
  PUBLISHED: ["SCHEDULED", "ONGOING", "CANCELLED", "ARCHIVED"],
  SCHEDULED: ["ONGOING", "CANCELLED", "ARCHIVED"],
  ONGOING: ["COMPLETED", "CANCELLED"],
  COMPLETED: ["ARCHIVED"],
  CANCELLED: ["ARCHIVED"],
  ARCHIVED: [],
};

// ---------- TRAINING PROGRAMS ----------

export async function createTrainingProgram(payload = {}, actor = {}) {
  const ctx = await resolveTrainingActor(actor, payload);
  if (!ctx.isCoordinator) {
    throw httpError(403, "Only Admin, TPO, or Academic & Training Coordinators can create training programs");
  }

  const title = String(payload.title || "").trim();
  const programCode = String(payload.program_code || "").trim().toUpperCase();
  const category = String(payload.category || "").trim();
  if (!title) throw httpError(400, "Training program title is required");
  if (!programCode) throw httpError(400, "Unique training program code is required");
  if (!category) throw httpError(400, "Training category is required");

  if (payload.start_date && payload.end_date && new Date(payload.start_date) > new Date(payload.end_date)) {
    throw httpError(400, "Program start_date cannot be after end_date");
  }
  if (payload.level && !TRAINING_LEVELS.includes(payload.level)) {
    throw httpError(400, "Invalid training level");
  }
  if (payload.mode && !TRAINING_MODES.includes(payload.mode)) {
    throw httpError(400, "Invalid training mode");
  }

  const dup = await resolveQuery(
    tbl_training_program.findOne({
      institute_id: ctx.instituteId,
      program_code: programCode,
      is_deleted: { $ne: true },
    })
  );
  if (dup) throw httpError(409, `Training program code ${programCode} already exists`);

  const doc = await tbl_training_program.create({
    institute_id: ctx.instituteId,
    title,
    program_code: programCode,
    description: String(payload.description || "").trim(),
    objectives: String(payload.objectives || "").trim(),
    category,
    training_type: String(payload.training_type || "TECHNICAL").trim(),
    level: payload.level || "Beginner",
    mode: payload.mode || "Hybrid",
    duration_label: String(payload.duration_label || "").trim(),
    estimated_total_hours: Math.max(1, Number(payload.estimated_total_hours || 20)),
    start_date: payload.start_date ? new Date(payload.start_date) : null,
    end_date: payload.end_date ? new Date(payload.end_date) : null,
    department_ids: Array.isArray(payload.department_ids)
      ? payload.department_ids.map((d) => toObjectId(d, "department_id"))
      : [],
    eligible_batches: Array.isArray(payload.eligible_batches)
      ? payload.eligible_batches.map((b) => String(b).trim()).filter(Boolean)
      : [],
    max_capacity: Math.max(1, Number(payload.max_capacity || 100)),
    assigned_trainer_ids: Array.isArray(payload.assigned_trainer_ids)
      ? payload.assigned_trainer_ids.map((t) => toObjectId(t, "trainer_id"))
      : [],
    prerequisites: String(payload.prerequisites || "").trim(),
    learning_outcomes: String(payload.learning_outcomes || "").trim(),
    allow_self_enrollment: Boolean(payload.allow_self_enrollment),
    status: "DRAFT",
    created_by: ctx.userId,
    updated_by: ctx.userId,
  });

  await recordTrainingAudit({
    actor: ctx,
    targetId: doc._id,
    instituteId: ctx.instituteId,
    action: "TRAINING_PROGRAM_CREATED",
    metadata: { program_code: programCode },
  });

  return { program: doc, categories: DEFAULT_TRAINING_CATEGORIES };
}

export async function listTrainingPrograms(query = {}, actor = {}) {
  const ctx = await resolveTrainingActor(actor, query);
  const filter = { is_deleted: { $ne: true } };
  if (!ctx.isAdmin) filter.institute_id = ctx.instituteId;
  if (ctx.isStudent) {
    filter.status = { $in: ["PUBLISHED", "SCHEDULED", "ONGOING", "COMPLETED"] };
  } else if (ctx.isTrainer) {
    filter.assigned_trainer_ids = ctx.userId;
  }

  if (query.status && TRAINING_PROGRAM_STATUSES.includes(String(query.status).toUpperCase())) {
    if (ctx.isStudent && String(query.status).toUpperCase() === "DRAFT") {
      return { programs: [], pagination: { page: 1, limit: 20, total: 0, total_pages: 1 } };
    }
    filter.status = String(query.status).toUpperCase();
  }
  if (query.category) filter.category = String(query.category).trim();
  if (query.mode && TRAINING_MODES.includes(query.mode)) filter.mode = query.mode;
  if (query.level && TRAINING_LEVELS.includes(query.level)) filter.level = query.level;
  if (query.department_id) filter.department_ids = toObjectId(query.department_id, "department_id");
  if (query.trainer_id) filter.assigned_trainer_ids = toObjectId(query.trainer_id, "trainer_id");

  const page = Math.max(1, Number(query.page || 1));
  const limit = Math.min(100, Math.max(1, Number(query.limit || 20)));

  let items =
    (await resolveQuery(tbl_training_program.find(filter).sort({ createdAt: -1 }).limit(500))) || [];

  if (query.search) {
    const q = String(query.search).trim().toLowerCase();
    items = items.filter(
      (p) =>
        String(p.title || "").toLowerCase().includes(q) ||
        String(p.program_code || "").toLowerCase().includes(q) ||
        String(p.category || "").toLowerCase().includes(q)
    );
  }

  const total = items.length;
  const start = (page - 1) * limit;
  return {
    programs: items.slice(start, start + limit),
    categories: DEFAULT_TRAINING_CATEGORIES,
    pagination: {
      page,
      limit,
      total,
      total_pages: Math.max(1, Math.ceil(total / limit)),
    },
  };
}

export async function getTrainingProgramById(programId, actor = {}) {
  const ctx = await resolveTrainingActor(actor, {});
  const program = await resolveQuery(
    tbl_training_program.findOne({ _id: toObjectId(programId, "programId"), is_deleted: { $ne: true } })
  );
  assertProgramAccess(program, ctx);
  return { program };
}

export async function updateTrainingProgram(programId, payload = {}, actor = {}) {
  const ctx = await resolveTrainingActor(actor, {});
  if (!ctx.isCoordinator) {
    throw httpError(403, "Only authorized coordinators can update training programs");
  }
  const program = await tbl_training_program.findOne({
    _id: toObjectId(programId, "programId"),
    is_deleted: { $ne: true },
  });
  assertProgramAccess(program, ctx);

  if (["COMPLETED", "ARCHIVED"].includes(program.status)) {
    throw httpError(409, `Cannot edit a ${program.status.toLowerCase()} training program`);
  }

  const editable = [
    "title",
    "description",
    "objectives",
    "category",
    "training_type",
    "level",
    "mode",
    "duration_label",
    "estimated_total_hours",
    "start_date",
    "end_date",
    "eligible_batches",
    "max_capacity",
    "prerequisites",
    "learning_outcomes",
    "allow_self_enrollment",
  ];
  for (const field of editable) {
    if (payload[field] !== undefined) program[field] = payload[field];
  }
  program.updated_by = ctx.userId;
  if (typeof program.save === "function") await program.save();
  return { program };
}

export async function updateTrainingProgramStatus(programId, { status, reason = "" } = {}, actor = {}) {
  const ctx = await resolveTrainingActor(actor, {});
  if (!ctx.isCoordinator) {
    throw httpError(403, "Only authorized coordinators can change training program status");
  }
  const nextStatus = String(status || "").trim().toUpperCase();
  if (!TRAINING_PROGRAM_STATUSES.includes(nextStatus)) {
    throw httpError(400, "Invalid training program status");
  }

  const program = await tbl_training_program.findOne({
    _id: toObjectId(programId, "programId"),
    is_deleted: { $ne: true },
  });
  assertProgramAccess(program, ctx);

  const allowedNext = ALLOWED_STATUS_TRANSITIONS[program.status] || [];
  if (!allowedNext.includes(nextStatus)) {
    throw httpError(400, `Invalid status transition from ${program.status} to ${nextStatus}`);
  }

  const prevStatus = program.status;
  program.status = nextStatus;
  program.updated_by = ctx.userId;
  if (typeof program.save === "function") await program.save();

  if (["CANCELLED", "COMPLETED"].includes(nextStatus) && isModelActive(tbl_training_enrollment, "find")) {
    const enrollments =
      (await resolveQuery(
        tbl_training_enrollment.find({
          program_id: program._id,
          status: { $nin: ["WITHDRAWN", "CANCELLED"] },
        })
      )) || [];
    for (const enr of enrollments) {
      await sendTrainingNotification({
        userId: enr.student_id,
        title: `Training Program ${nextStatus}: ${program.title}`,
        message:
          nextStatus === "CANCELLED"
            ? `The training program "${program.title}" has been cancelled. ${reason}`
            : `The training program "${program.title}" is now completed.`,
        type: `TRAINING_${nextStatus}`,
        metadata: { program_id: program._id },
      });
    }
  }

  await recordTrainingAudit({
    actor: ctx,
    targetId: program._id,
    instituteId: program.institute_id,
    action: "TRAINING_PROGRAM_STATUS_UPDATED",
    metadata: { from: prevStatus, to: nextStatus, reason },
  });

  return { program };
}

export async function deleteTrainingProgram(programId, actor = {}) {
  const ctx = await resolveTrainingActor(actor, {});
  if (!ctx.isCoordinator) {
    throw httpError(403, "Only authorized coordinators can delete training programs");
  }
  const program = await tbl_training_program.findOne({
    _id: toObjectId(programId, "programId"),
    is_deleted: { $ne: true },
  });
  assertProgramAccess(program, ctx);
  if (!["DRAFT", "CANCELLED"].includes(program.status)) {
    throw httpError(409, "Only DRAFT or CANCELLED programs can be deleted");
  }
  program.is_deleted = true;
  if (typeof program.save === "function") await program.save();
  return { deleted: true, program_id: program._id };
}

// ---------- TRAINING BATCHES ----------

export async function createTrainingBatch(programId, payload = {}, actor = {}) {
  const ctx = await resolveTrainingActor(actor, {});
  if (!ctx.isCoordinator) {
    throw httpError(403, "Only authorized coordinators can create training batches");
  }
  const program = await resolveQuery(
    tbl_training_program.findOne({ _id: toObjectId(programId, "programId"), is_deleted: { $ne: true } })
  );
  assertProgramAccess(program, ctx);

  const batchName = String(payload.batch_name || "").trim();
  const batchCode = String(payload.batch_code || "").trim().toUpperCase();
  if (!batchName || !batchCode) throw httpError(400, "batch_name and batch_code are required");

  const dup = await resolveQuery(
    tbl_training_batch.findOne({ program_id: program._id, batch_code: batchCode, is_deleted: { $ne: true } })
  );
  if (dup) throw httpError(409, `Batch code ${batchCode} already exists in this program`);

  const startDate = payload.start_date ? new Date(payload.start_date) : program.start_date;
  const endDate = payload.end_date ? new Date(payload.end_date) : program.end_date;
  if (startDate && endDate && startDate > endDate) {
    throw httpError(400, "Batch start_date cannot be after end_date");
  }

  const trainerIds = Array.isArray(payload.assigned_trainer_ids)
    ? payload.assigned_trainer_ids.map((id) => toObjectId(id, "trainer_id"))
    : payload.assigned_trainer_id
      ? [toObjectId(payload.assigned_trainer_id, "assigned_trainer_id")]
      : [];

  const batch = await tbl_training_batch.create({
    program_id: program._id,
    institute_id: program.institute_id,
    batch_name: batchName,
    batch_code: batchCode,
    description: String(payload.description || "").trim(),
    capacity: Math.max(1, Number(payload.capacity || 50)),
    mode: TRAINING_MODES.includes(payload.mode) ? payload.mode : program.mode || "Hybrid",
    location_or_link: String(payload.location_or_link || "").trim(),
    internal_notes: String(payload.internal_notes || "").trim(),
    assigned_trainer_id: trainerIds[0] || null,
    assigned_trainer_ids: trainerIds,
    start_date: startDate,
    end_date: endDate,
    schedule_summary: String(payload.schedule_summary || "").trim(),
    status: TRAINING_BATCH_STATUSES.includes(payload.status) ? payload.status : "PLANNED",
    created_by: ctx.userId,
    updated_by: ctx.userId,
  });

  return { batch };
}

export async function listProgramBatches(programId, actor = {}) {
  const ctx = await resolveTrainingActor(actor, {});
  const program = await resolveQuery(
    tbl_training_program.findOne({ _id: toObjectId(programId, "programId"), is_deleted: { $ne: true } })
  );
  assertProgramAccess(program, ctx);

  const batches =
    (await resolveQuery(
      tbl_training_batch.find({ program_id: program._id, is_deleted: { $ne: true } }).sort({ createdAt: 1 })
    )) || [];
  return { batches };
}

export async function getTrainingBatchById(batchId, actor = {}) {
  const ctx = await resolveTrainingActor(actor, {});
  const batch = await resolveQuery(
    tbl_training_batch.findOne({ _id: toObjectId(batchId, "batchId"), is_deleted: { $ne: true } })
  );
  if (!batch) throw httpError(404, "Training batch not found");
  if (!ctx.isAdmin && batch.institute_id && String(batch.institute_id) !== String(ctx.instituteId)) {
    throw httpError(403, "Cross-institution batch access denied");
  }
  return { batch };
}

export async function updateTrainingBatch(batchId, payload = {}, actor = {}) {
  const ctx = await resolveTrainingActor(actor, {});
  if (!ctx.isCoordinator) {
    throw httpError(403, "Only authorized coordinators can update training batches");
  }
  const batch = await tbl_training_batch.findOne({
    _id: toObjectId(batchId, "batchId"),
    is_deleted: { $ne: true },
  });
  if (!batch) throw httpError(404, "Training batch not found");
  if (!ctx.isAdmin && batch.institute_id && String(batch.institute_id) !== String(ctx.instituteId)) {
    throw httpError(403, "Cross-institution batch access denied");
  }

  for (const field of ["batch_name", "capacity", "schedule_summary", "status", "start_date", "end_date"]) {
    if (payload[field] !== undefined) batch[field] = payload[field];
  }
  if (payload.assigned_trainer_id !== undefined) {
    batch.assigned_trainer_id = payload.assigned_trainer_id
      ? toObjectId(payload.assigned_trainer_id, "assigned_trainer_id")
      : null;
  }
  if (typeof batch.save === "function") await batch.save();
  return { batch };
}

// ---------- ENROLLMENT & ELIGIBILITY ----------

async function enrollSingleStudentInternal(program, batch, studentDoc, ctx, options = {}) {
  if (!studentDoc) throw httpError(404, "Student not found");
  if (["COMPLETED", "CANCELLED", "ENROLLMENT_CLOSED"].includes(batch.status)) {
    throw httpError(400, `Cannot enroll student into a ${batch.status.toLowerCase()} batch`);
  }
  const stInst = studentDoc.institute_id || studentDoc.college_id;
  if (program.institute_id && stInst && String(stInst) !== String(program.institute_id)) {
    throw httpError(403, "Cross-institution student enrollment is not allowed");
  }

  if (!options.override_reason) {
    if (
      Array.isArray(program.department_ids) &&
      program.department_ids.length > 0 &&
      studentDoc.branch_id &&
      !program.department_ids.some((d) => String(d) === String(studentDoc.branch_id))
    ) {
      throw httpError(400, "Student department is not eligible for this training program");
    }

    if (
      Array.isArray(program.eligible_batches) &&
      program.eligible_batches.length > 0 &&
      studentDoc.academic_batch &&
      !program.eligible_batches.includes(String(studentDoc.academic_batch))
    ) {
      throw httpError(400, "Student academic batch is not eligible for this training program");
    }
  }

  const existing = await resolveQuery(
    tbl_training_enrollment.findOne({
      program_id: program._id,
      student_id: studentDoc._id,
      status: { $in: ["ENROLLED", "CONFIRMED", "ACTIVE", "IN_PROGRESS", "WAITLISTED"] },
    })
  );
  if (existing) {
    throw httpError(409, "Student already has an active batch assignment in this training program");
  }

  const activeCount = isModelActive(tbl_training_enrollment, "countDocuments")
    ? await tbl_training_enrollment.countDocuments({
        batch_id: batch._id,
        status: { $in: ["ENROLLED", "CONFIRMED", "ACTIVE", "IN_PROGRESS"] },
      })
    : 0;

  if (activeCount >= Number(batch.capacity || 50) && !options.allow_waitlist) {
    throw httpError(400, "Batch capacity is full");
  }

  const enrollmentStatus = activeCount >= Number(batch.capacity || 50) ? "WAITLISTED" : "ENROLLED";
  const enrollment = await tbl_training_enrollment.create({
    program_id: program._id,
    batch_id: batch._id,
    student_id: studentDoc._id,
    institute_id: program.institute_id,
    status: enrollmentStatus,
    notes: String(options.notes || "").trim(),
    override_reason: String(options.override_reason || "").trim(),
    overridden_by: options.override_reason ? ctx.userId : null,
    status_history: [
      {
        from_status: null,
        to_status: enrollmentStatus,
        changed_by: ctx.userId,
        changed_at: new Date(),
        reason: options.override_reason ? `Override: ${options.override_reason}` : "Initial batch assignment",
      },
    ],
    enrolled_by: ctx.userId,
    enrolled_at: new Date(),
  });

  await recordTrainingAudit({
    actor: ctx,
    targetId: batch._id,
    instituteId: program.institute_id,
    action: "STUDENT_BATCH_ASSIGNED",
    metadata: { student_id: String(studentDoc._id), status: enrollmentStatus, override_reason: options.override_reason || "" },
  });

  await sendTrainingNotification({
    userId: studentDoc._id,
    title: `Enrolled in Training: ${program.title}`,
    message: `You are ${enrollmentStatus} in batch ${batch.batch_name} (${batch.batch_code}).`,
    type: "TRAINING_ENROLLED",
    metadata: { program_id: program._id, batch_id: batch._id },
  });

  return enrollment;
}

export async function enrollStudentInBatch(
  batchId,
  { student_id, allow_waitlist = false, override_reason = "", notes = "" } = {},
  actor = {}
) {
  const ctx = await resolveTrainingActor(actor, {});
  const { batch } = await getTrainingBatchById(batchId, actor);
  const program = await resolveQuery(
    tbl_training_program.findOne({ _id: batch.program_id, is_deleted: { $ne: true } })
  );
  assertProgramAccess(program, ctx);

  if (ctx.isStudent) {
    if (!program.allow_self_enrollment) {
      throw httpError(403, "Self-enrollment is not enabled for this training program");
    }
    const studentDoc = await resolveQuery(tbl_student.findById(ctx.userId));
    const enrollment = await enrollSingleStudentInternal(program, batch, studentDoc, ctx, { allow_waitlist });
    return { enrollment };
  }

  if (!ctx.isCoordinator) {
    throw httpError(403, "Only authorized coordinators can enroll students");
  }
  const targetId = toObjectId(student_id, "student_id");
  const studentDoc = await resolveQuery(tbl_student.findById(targetId));
  const enrollment = await enrollSingleStudentInternal(program, batch, studentDoc, ctx, {
    allow_waitlist,
    override_reason,
    notes,
  });
  return { enrollment };
}

export async function bulkEnrollStudentsInBatch(
  batchId,
  { student_ids = [], department_id = null, academic_batch = null } = {},
  actor = {}
) {
  const ctx = await resolveTrainingActor(actor, {});
  if (!ctx.isCoordinator) {
    throw httpError(403, "Only authorized coordinators can bulk-enroll students");
  }
  const { batch } = await getTrainingBatchById(batchId, actor);
  const program = await resolveQuery(
    tbl_training_program.findOne({ _id: batch.program_id, is_deleted: { $ne: true } })
  );
  assertProgramAccess(program, ctx);

  const stFilter = {};
  if (program.institute_id) stFilter.institute_id = program.institute_id;
  if (Array.isArray(student_ids) && student_ids.length > 0) {
    stFilter._id = { $in: student_ids.map((id) => toObjectId(id, "student_id")) };
  } else if (department_id || academic_batch) {
    if (department_id) stFilter.branch_id = toObjectId(department_id, "department_id");
    if (academic_batch) stFilter.academic_batch = String(academic_batch).trim();
  } else {
    throw httpError(400, "Provide student_ids, department_id, or academic_batch for bulk enrollment");
  }

  const students = (await resolveQuery(tbl_student.find(stFilter))) || [];
  const enrolled = [];
  const skipped = [];

  for (const st of students) {
    try {
      const enr = await enrollSingleStudentInternal(program, batch, st, ctx);
      enrolled.push(enr);
    } catch (err) {
      skipped.push({ student_id: String(st._id), reason: err.message });
    }
  }

  return { enrolled_count: enrolled.length, skipped_count: skipped.length, enrolled, skipped };
}

export async function listBatchStudents(batchId, actor = {}) {
  const ctx = await resolveTrainingActor(actor, {});
  if (!ctx.isManager) throw httpError(403, "Only authorized managers or trainers can view batch students");
  await getTrainingBatchById(batchId, actor);

  const enrollments =
    (await resolveQuery(
      tbl_training_enrollment
        .find({ batch_id: toObjectId(batchId, "batchId"), status: { $nin: ["CANCELLED"] } })
        .populate("student_id", "student_name student_email academic_batch branch_id")
        .sort({ enrolled_at: -1 })
    )) || [];
  return { students: enrollments };
}

export async function removeStudentFromBatch(batchId, studentId, actor = {}) {
  const ctx = await resolveTrainingActor(actor, {});
  if (!ctx.isCoordinator) throw httpError(403, "Only authorized coordinators can remove students");
  const { batch } = await getTrainingBatchById(batchId, actor);
  const program = await resolveQuery(
    tbl_training_program.findOne({ _id: batch.program_id, is_deleted: { $ne: true } })
  );
  if (["ONGOING", "COMPLETED"].includes(program?.status)) {
    throw httpError(409, "Cannot remove students after training has commenced");
  }

  const enrollment = await tbl_training_enrollment.findOne({
    batch_id: batch._id,
    student_id: toObjectId(studentId, "studentId"),
    status: { $nin: ["WITHDRAWN", "CANCELLED"] },
  });
  if (!enrollment) throw httpError(404, "Active enrollment not found");
  enrollment.status = "WITHDRAWN";
  if (typeof enrollment.save === "function") await enrollment.save();
  return { removed: true, enrollment };
}

// ---------- TRAINER ASSIGNMENTS ----------

export async function assignTrainerToProgram(
  programId,
  { trainer_id, batch_id = null, role_label = "Lead Trainer", override_reason = "" } = {},
  actor = {}
) {
  const ctx = await resolveTrainingActor(actor, {});
  if (!ctx.isCoordinator) throw httpError(403, "Only authorized coordinators can assign trainers");
  const program = await tbl_training_program.findOne({
    _id: toObjectId(programId, "programId"),
    is_deleted: { $ne: true },
  });
  assertProgramAccess(program, ctx);

  const trainerObjId = toObjectId(trainer_id, "trainer_id");

  // S12-02: Validate trainer profile status, institute, duplicate assignment, & skill match
  let expertiseWarning = null;
  if (isModelActive(tbl_trainer_profile, "findOne")) {
    const profile = await resolveQuery(
      tbl_trainer_profile.findOne({
        $or: [{ _id: trainerObjId }, { user_id: trainerObjId }],
        is_deleted: { $ne: true },
      })
    );
    if (profile) {
      if (!ctx.isAdmin && profile.institute_id && String(profile.institute_id) !== String(program.institute_id)) {
        throw httpError(403, "Cross-institution trainer assignment is not allowed");
      }
      if (profile.status !== "ACTIVE") {
        throw httpError(400, `Cannot assign ${profile.status.toLowerCase()} trainer to a training program`);
      }
      const catLower = String(program.category || "").toLowerCase();
      const hasMatch = (profile.skills || []).some(
        (s) =>
          String(s.skill_name || "").toLowerCase().includes(catLower) ||
          catLower.includes(String(s.skill_name || "").toLowerCase()) ||
          String(s.category || "").toLowerCase() === catLower
      );
      if (!hasMatch && (profile.skills || []).length > 0) {
        expertiseWarning = `Trainer skills do not directly match program category "${program.category}"`;
      }
    }
  }

  if (isModelActive(tbl_training_trainer_assignment, "findOne")) {
    const dupAssign = await resolveQuery(
      tbl_training_trainer_assignment.findOne({
        program_id: program._id,
        trainer_id: trainerObjId,
        batch_id: batch_id ? toObjectId(batch_id, "batch_id") : null,
        is_active: true,
      })
    );
    if (dupAssign) {
      throw httpError(409, "Trainer is already assigned to this program/batch");
    }
  }

  const assignment = await tbl_training_trainer_assignment.create({
    program_id: program._id,
    batch_id: batch_id ? toObjectId(batch_id, "batch_id") : null,
    trainer_id: trainerObjId,
    institute_id: program.institute_id,
    role_label: String(role_label || "Lead Trainer").trim(),
    assigned_by: ctx.userId,
    assigned_at: new Date(),
    is_active: true,
  });

  if (!program.assigned_trainer_ids.some((id) => String(id) === String(trainerObjId))) {
    program.assigned_trainer_ids.push(trainerObjId);
    if (typeof program.save === "function") await program.save();
  }

  await recordTrainingAudit({
    actor: ctx,
    targetId: program._id,
    instituteId: program.institute_id,
    action: "TRAINER_ASSIGNED_TO_PROGRAM",
    metadata: { trainer_id: String(trainerObjId), expertiseWarning, override_reason },
  });

  await sendTrainingNotification({
    userId: trainerObjId,
    title: `Trainer Assignment: ${program.title}`,
    message: `You have been assigned as ${assignment.role_label} for "${program.title}".`,
    type: "TRAINING_TRAINER_ASSIGNED",
    metadata: { program_id: program._id },
  });

  return { assignment, expertise_warning: expertiseWarning };
}

export async function listProgramTrainers(programId, actor = {}) {
  const ctx = await resolveTrainingActor(actor, {});
  const program = await resolveQuery(
    tbl_training_program.findOne({ _id: toObjectId(programId, "programId"), is_deleted: { $ne: true } })
  );
  assertProgramAccess(program, ctx);

  const assignments =
    (await resolveQuery(
      tbl_training_trainer_assignment.find({ program_id: program._id, is_active: true }).sort({ assigned_at: -1 })
    )) || [];
  return { trainers: assignments };
}

// ---------- CURRICULUM MODULES ----------

export async function createTrainingModule(programId, payload = {}, actor = {}) {
  const ctx = await resolveTrainingActor(actor, {});
  if (!ctx.isManager) throw httpError(403, "Only authorized coordinators or trainers can add modules");
  const program = await resolveQuery(
    tbl_training_program.findOne({ _id: toObjectId(programId, "programId"), is_deleted: { $ne: true } })
  );
  assertProgramAccess(program, ctx);

  const moduleName = String(payload.module_name || "").trim();
  if (!moduleName) throw httpError(400, "module_name is required");

  const mod = await tbl_training_module.create({
    program_id: program._id,
    institute_id: program.institute_id,
    curriculum_title: String(payload.curriculum_title || program.title).trim(),
    module_name: moduleName,
    description: String(payload.description || "").trim(),
    objectives: String(payload.objectives || "").trim(),
    sequence: Math.max(1, Number(payload.sequence || 1)),
    estimated_hours: Math.max(0.5, Number(payload.estimated_hours || 2)),
    topic: String(payload.topic || "").trim(),
    subtopic: String(payload.subtopic || "").trim(),
    practical_activities: String(payload.practical_activities || "").trim(),
    completion_criteria: String(payload.completion_criteria || "").trim(),
  });
  return { module: mod };
}

export async function listProgramModules(programId, actor = {}) {
  const ctx = await resolveTrainingActor(actor, {});
  const program = await resolveQuery(
    tbl_training_program.findOne({ _id: toObjectId(programId, "programId"), is_deleted: { $ne: true } })
  );
  assertProgramAccess(program, ctx);

  const modules =
    (await resolveQuery(
      tbl_training_module.find({ program_id: program._id, is_deleted: { $ne: true } }).sort({ sequence: 1 })
    )) || [];
  return { modules };
}

export async function updateTrainingModule(moduleId, payload = {}, actor = {}) {
  const ctx = await resolveTrainingActor(actor, {});
  if (!ctx.isManager) throw httpError(403, "Only authorized coordinators or trainers can update modules");
  const mod = await tbl_training_module.findOne({ _id: toObjectId(moduleId, "moduleId"), is_deleted: { $ne: true } });
  if (!mod) throw httpError(404, "Curriculum module not found");

  const program = await resolveQuery(tbl_training_program.findOne({ _id: mod.program_id, is_deleted: { $ne: true } }));
  assertProgramAccess(program, ctx);
  if (["ONGOING", "COMPLETED", "ARCHIVED"].includes(program.status)) {
    throw httpError(409, "Cannot modify curriculum after training has commenced");
  }

  for (const field of [
    "module_name",
    "description",
    "objectives",
    "sequence",
    "estimated_hours",
    "topic",
    "subtopic",
    "practical_activities",
    "completion_criteria",
  ]) {
    if (payload[field] !== undefined) mod[field] = payload[field];
  }
  if (typeof mod.save === "function") await mod.save();
  return { module: mod };
}

export async function deleteTrainingModule(moduleId, actor = {}) {
  const ctx = await resolveTrainingActor(actor, {});
  if (!ctx.isCoordinator) throw httpError(403, "Only coordinators can delete curriculum modules");
  const mod = await tbl_training_module.findOne({ _id: toObjectId(moduleId, "moduleId"), is_deleted: { $ne: true } });
  if (!mod) throw httpError(404, "Curriculum module not found");
  mod.is_deleted = true;
  if (typeof mod.save === "function") await mod.save();
  return { deleted: true, module_id: mod._id };
}

// ---------- SESSION SCHEDULING ----------

function parseTimeToMinutes(hhmm = "") {
  const m = String(hhmm).trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h < 0 || h > 23 || min < 0 || min > 59) return null;
  return h * 60 + min;
}

export async function createTrainingSession(batchId, payload = {}, actor = {}) {
  const ctx = await resolveTrainingActor(actor, {});
  if (!ctx.isManager) throw httpError(403, "Only coordinators or trainers can schedule sessions");
  const { batch } = await getTrainingBatchById(batchId, actor);

  const title = String(payload.title || "").trim();
  if (!title) throw httpError(400, "Session title is required");
  if (!payload.session_date) throw httpError(400, "session_date is required");

  const startMin = parseTimeToMinutes(payload.start_time);
  const endMin = parseTimeToMinutes(payload.end_time);
  if (startMin === null || endMin === null || endMin <= startMin) {
    throw httpError(400, "Valid start_time and end_time (end_time > start_time) are required");
  }

  const sessionDate = new Date(payload.session_date);
  if (batch.start_date && sessionDate < new Date(batch.start_date)) {
    throw httpError(400, "Session date cannot be before batch start_date");
  }
  if (batch.end_date && sessionDate > new Date(batch.end_date)) {
    throw httpError(400, "Session date cannot be after batch end_date");
  }
  const trainerId = payload.trainer_id
    ? toObjectId(payload.trainer_id, "trainer_id")
    : batch.assigned_trainer_id || ctx.userId;

  // Trainer conflict detection on the same date
  const sameDaySessions =
    (await resolveQuery(
      tbl_training_session.find({
        trainer_id: trainerId,
        session_date: sessionDate,
        status: { $nin: ["CANCELLED", "COMPLETED"] },
      })
    )) || [];
  for (const existing of sameDaySessions) {
    const exStart = parseTimeToMinutes(existing.start_time);
    const exEnd = parseTimeToMinutes(existing.end_time);
    if (exStart !== null && exEnd !== null && startMin < exEnd && endMin > exStart) {
      throw httpError(409, `Trainer has a scheduling conflict with session "${existing.title}"`);
    }
  }

  const session = await tbl_training_session.create({
    program_id: batch.program_id,
    batch_id: batch._id,
    trainer_id: trainerId,
    institute_id: batch.institute_id,
    title,
    session_date: sessionDate,
    start_time: payload.start_time,
    end_time: payload.end_time,
    duration_minutes: endMin - startMin,
    mode: TRAINING_MODES.includes(payload.mode) ? payload.mode : "Online",
    venue: String(payload.venue || "").trim(),
    meeting_link: String(payload.meeting_link || "").trim(),
    description: String(payload.description || "").trim(),
    objectives: String(payload.objectives || "").trim(),
    status: "SCHEDULED",
  });

  return { session };
}

export async function listBatchSessions(batchId, actor = {}) {
  const ctx = await resolveTrainingActor(actor, {});
  const { batch } = await getTrainingBatchById(batchId, actor);
  const sessions =
    (await resolveQuery(
      tbl_training_session.find({ batch_id: batch._id }).sort({ session_date: 1, start_time: 1 })
    )) || [];
  return { sessions, viewer_role: ctx.role };
}

export async function updateTrainingSessionStatus(
  sessionId,
  { status, session_date, start_time, end_time, reason = "" } = {},
  actor = {}
) {
  const ctx = await resolveTrainingActor(actor, {});
  if (!ctx.isManager) throw httpError(403, "Only coordinators or trainers can update session status");

  const session = await tbl_training_session.findById(toObjectId(sessionId, "sessionId"));
  if (!session) throw httpError(404, "Training session not found");
  if (!ctx.isAdmin && session.institute_id && String(session.institute_id) !== String(ctx.instituteId)) {
    throw httpError(403, "Cross-institution session access denied");
  }

  const nextStatus = String(status || "").trim().toUpperCase();
  if (!TRAINING_SESSION_STATUSES.includes(nextStatus)) {
    throw httpError(400, "Invalid session status");
  }

  if (nextStatus === "RESCHEDULED") {
    const startMin = parseTimeToMinutes(start_time || session.start_time);
    const endMin = parseTimeToMinutes(end_time || session.end_time);
    if (startMin === null || endMin === null || endMin <= startMin) {
      throw httpError(400, "Valid start_time and end_time required for rescheduling");
    }
    session.reschedule_history.push({
      previous_date: session.session_date,
      previous_start_time: session.start_time,
      previous_end_time: session.end_time,
      reason,
      changed_at: new Date(),
      changed_by: ctx.userId,
    });
    if (session_date) session.session_date = new Date(session_date);
    if (start_time) session.start_time = start_time;
    if (end_time) session.end_time = end_time;
    session.duration_minutes = endMin - startMin;
  }

  session.status = nextStatus;
  if (typeof session.save === "function") await session.save();
  return { session };
}

// ---------- TRAINING MATERIALS ----------

export async function addTrainingMaterial(programId, payload = {}, actor = {}) {
  const ctx = await resolveTrainingActor(actor, {});
  if (!ctx.isManager) throw httpError(403, "Only coordinators or trainers can upload training materials");
  const program = await resolveQuery(
    tbl_training_program.findOne({ _id: toObjectId(programId, "programId"), is_deleted: { $ne: true } })
  );
  assertProgramAccess(program, ctx);

  const title = String(payload.title || "").trim();
  const fileUrl = String(payload.file_url || "").trim();
  if (!title || !fileUrl) throw httpError(400, "title and file_url are required");
  if (Number(payload.file_size_bytes || 0) > 25 * 1024 * 1024) {
    throw httpError(400, "Material file size exceeds 25MB limit");
  }

  const mat = await tbl_training_material.create({
    program_id: program._id,
    module_id: payload.module_id ? toObjectId(payload.module_id, "module_id") : null,
    session_id: payload.session_id ? toObjectId(payload.session_id, "session_id") : null,
    institute_id: program.institute_id,
    title,
    material_type: TRAINING_MATERIAL_TYPES.includes(payload.material_type) ? payload.material_type : "PDF",
    file_url: fileUrl,
    file_size_bytes: Number(payload.file_size_bytes || 0),
    mime_type: String(payload.mime_type || "").trim(),
    uploaded_by: ctx.userId,
  });
  return { material: mat };
}

export async function listProgramMaterials(programId, actor = {}) {
  const ctx = await resolveTrainingActor(actor, {});
  const program = await resolveQuery(
    tbl_training_program.findOne({ _id: toObjectId(programId, "programId"), is_deleted: { $ne: true } })
  );
  assertProgramAccess(program, ctx);

  if (ctx.isStudent) {
    const enrolled = await resolveQuery(
      tbl_training_enrollment.findOne({
        program_id: program._id,
        student_id: ctx.userId,
        status: { $nin: ["WITHDRAWN", "CANCELLED"] },
      })
    );
    if (!enrolled) {
      throw httpError(403, "Training materials are restricted to enrolled students");
    }
  }

  const materials =
    (await resolveQuery(
      tbl_training_material.find({ program_id: program._id, is_deleted: { $ne: true } }).sort({ createdAt: -1 })
    )) || [];
  return { materials };
}

// ---------- DASHBOARDS ----------

export async function getTrainingDashboardStats(query = {}, actor = {}) {
  const ctx = await resolveTrainingActor(actor, query);
  if (!ctx.isManager) throw httpError(403, "Only authorized managers can view training dashboard stats");

  const filter = { is_deleted: { $ne: true } };
  if (!ctx.isAdmin) filter.institute_id = ctx.instituteId;
  if (ctx.isTrainer) filter.assigned_trainer_ids = ctx.userId;

  const programs = (await resolveQuery(tbl_training_program.find(filter))) || [];
  const statusCounts = {};
  for (const st of TRAINING_PROGRAM_STATUSES) statusCounts[st] = 0;
  for (const p of programs) statusCounts[p.status] = (statusCounts[p.status] || 0) + 1;

  const totalEnrolled = isModelActive(tbl_training_enrollment, "countDocuments")
    ? await tbl_training_enrollment.countDocuments({
        ...(ctx.isAdmin ? {} : { institute_id: ctx.instituteId }),
        status: { $in: ["ENROLLED", "CONFIRMED", "IN_PROGRESS", "COMPLETED"] },
      })
    : 0;

  return {
    summary: {
      total_programs: programs.length,
      draft_programs: statusCounts.DRAFT,
      published_programs: statusCounts.PUBLISHED,
      scheduled_programs: statusCounts.SCHEDULED,
      ongoing_programs: statusCounts.ONGOING,
      completed_programs: statusCounts.COMPLETED,
      cancelled_programs: statusCounts.CANCELLED,
      total_enrolled_students: totalEnrolled,
    },
    categories: DEFAULT_TRAINING_CATEGORIES,
  };
}

export async function getStudentTrainingDashboard(actor = {}) {
  const ctx = await resolveTrainingActor(actor, {});
  const enrollments =
    (await resolveQuery(
      tbl_training_enrollment
        .find({ student_id: ctx.userId, status: { $nin: ["CANCELLED"] } })
        .sort({ enrolled_at: -1 })
    )) || [];

  const enrolledProgIds = enrollments.map((e) => e.program_id).filter(Boolean);
  const enrolledBatchIds = enrollments.map((e) => e.batch_id).filter(Boolean);

  const [availableRes, enrolledProgs, enrolledBatches, upcomingSessions] = await Promise.all([
    listTrainingPrograms({}, actor),
    enrolledProgIds.length > 0
      ? resolveQuery(tbl_training_program.find({ _id: { $in: enrolledProgIds }, is_deleted: { $ne: true } }))
      : [],
    enrolledBatchIds.length > 0
      ? resolveQuery(tbl_training_batch.find({ _id: { $in: enrolledBatchIds }, is_deleted: { $ne: true } }))
      : [],
    enrolledBatchIds.length > 0
      ? resolveQuery(
          tbl_training_session
            .find({ batch_id: { $in: enrolledBatchIds }, status: { $in: ["SCHEDULED", "RESCHEDULED", "ONGOING"] } })
            .sort({ session_date: 1 })
            .limit(20)
        )
      : [],
  ]);

  return {
    available_programs: availableRes.programs || [],
    enrolled_programs: enrolledProgs || [],
    enrolled_batches: enrolledBatches || [],
    enrollments,
    upcoming_sessions: upcomingSessions || [],
  };
}

// ---------- S12-02 TRAINER MANAGEMENT ----------

function sanitizeTrainerProfile(profile, ctx) {
  if (!profile) return null;
  const obj = typeof profile.toObject === "function" ? profile.toObject() : { ...profile };
  if (!ctx.isCoordinator) {
    delete obj.internal_notes;
  }
  return obj;
}

export async function createTrainerProfile(payload = {}, actor = {}) {
  const ctx = await resolveTrainingActor(actor, payload);
  if (!ctx.isCoordinator) {
    throw httpError(403, "Only Admin, TPO, or Academic & Training Coordinators can create trainer profiles");
  }

  const name = String(payload.name || "").trim();
  const email = String(payload.email || "").trim().toLowerCase();
  if (!name) throw httpError(400, "Trainer name is required");
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw httpError(400, "Valid trainer email is required");
  }
  const trainerType = payload.trainer_type || "Internal Faculty";
  if (!TRAINER_TYPES.includes(trainerType)) {
    throw httpError(400, "Invalid trainer_type");
  }

  const dupFilter = {
    institute_id: ctx.instituteId,
    is_deleted: { $ne: true },
    $or: [{ email }],
  };
  if (payload.user_id) {
    dupFilter.$or.push({ user_id: toObjectId(payload.user_id, "user_id") });
  }
  const dup = await resolveQuery(tbl_trainer_profile.findOne(dupFilter));
  if (dup) {
    throw httpError(409, "Trainer profile already exists for this email or linked faculty/user account");
  }

  const doc = await tbl_trainer_profile.create({
    user_id: payload.user_id ? toObjectId(payload.user_id, "user_id") : null,
    institute_id: ctx.instituteId,
    department_id: payload.department_id ? toObjectId(payload.department_id, "department_id") : null,
    trainer_type: trainerType,
    name,
    email,
    contact_number: String(payload.contact_number || "").trim(),
    designation: String(payload.designation || "").trim(),
    organization: String(payload.organization || "").trim(),
    summary: String(payload.summary || "").trim(),
    total_experience_years: Math.max(0, Number(payload.total_experience_years || 0)),
    teaching_experience_years: Math.max(0, Number(payload.teaching_experience_years || 0)),
    industry_experience_years: Math.max(0, Number(payload.industry_experience_years || 0)),
    highest_qualification: String(payload.highest_qualification || "").trim(),
    specialization: String(payload.specialization || "").trim(),
    skills: Array.isArray(payload.skills) ? payload.skills : [],
    internal_notes: String(payload.internal_notes || "").trim(),
    status: "ACTIVE",
    verification_status: payload.user_id ? "VERIFIED" : "PENDING",
    created_by: ctx.userId,
    updated_by: ctx.userId,
  });

  await recordTrainingAudit({
    actor: ctx,
    targetId: doc._id,
    instituteId: ctx.instituteId,
    action: "TRAINER_PROFILE_CREATED",
    metadata: { email, trainer_type: trainerType },
  });

  if (doc.user_id) {
    await sendTrainingNotification({
      userId: doc.user_id,
      title: "Trainer Profile Activated",
      message: `Your trainer profile (${trainerType}) has been linked and activated.`,
      type: "TRAINER_PROFILE_CREATED",
      metadata: { trainer_id: doc._id },
    });
  }

  return { trainer: sanitizeTrainerProfile(doc, ctx) };
}

export async function listTrainers(query = {}, actor = {}) {
  const ctx = await resolveTrainingActor(actor, query);
  if (!ctx.isManager) throw httpError(403, "Only authorized managers or trainers can view trainers");

  const filter = { is_deleted: { $ne: true } };
  if (!ctx.isAdmin) filter.institute_id = ctx.instituteId;
  if (query.trainer_type && TRAINER_TYPES.includes(query.trainer_type)) {
    filter.trainer_type = query.trainer_type;
  }
  if (query.status && TRAINER_STATUSES.includes(String(query.status).toUpperCase())) {
    filter.status = String(query.status).toUpperCase();
  }
  if (query.verification_status && TRAINER_VERIFICATION_STATUSES.includes(String(query.verification_status).toUpperCase())) {
    filter.verification_status = String(query.verification_status).toUpperCase();
  }
  if (query.department_id) {
    filter.department_id = toObjectId(query.department_id, "department_id");
  }

  let items =
    (await resolveQuery(tbl_trainer_profile.find(filter).sort({ createdAt: -1 }).limit(500))) || [];

  if (query.skill) {
    const sk = String(query.skill).trim().toLowerCase();
    items = items.filter((t) =>
      (t.skills || []).some(
        (s) =>
          String(s.skill_name || "").toLowerCase().includes(sk) ||
          String(s.category || "").toLowerCase().includes(sk)
      )
    );
  }
  if (query.search) {
    const q = String(query.search).trim().toLowerCase();
    items = items.filter(
      (t) =>
        String(t.name || "").toLowerCase().includes(q) ||
        String(t.email || "").toLowerCase().includes(q) ||
        String(t.organization || "").toLowerCase().includes(q) ||
        (t.skills || []).some((s) => String(s.skill_name || "").toLowerCase().includes(q))
    );
  }

  const page = Math.max(1, Number(query.page || 1));
  const limit = Math.min(100, Math.max(1, Number(query.limit || 20)));
  const start = (page - 1) * limit;

  return {
    trainers: items.slice(start, start + limit).map((t) => sanitizeTrainerProfile(t, ctx)),
    pagination: {
      page,
      limit,
      total: items.length,
      total_pages: Math.max(1, Math.ceil(items.length / limit)),
    },
  };
}

export async function getTrainerProfileById(trainerId, actor = {}) {
  const ctx = await resolveTrainingActor(actor, {});
  const trainer = await resolveQuery(
    tbl_trainer_profile.findOne({ _id: toObjectId(trainerId, "trainerId"), is_deleted: { $ne: true } })
  );
  if (!trainer) throw httpError(404, "Trainer profile not found");
  if (!ctx.isAdmin && trainer.institute_id && String(trainer.institute_id) !== String(ctx.instituteId)) {
    throw httpError(403, "Cross-institution trainer access denied");
  }
  if (ctx.isTrainer && String(trainer.user_id || trainer._id) !== String(ctx.userId)) {
    throw httpError(403, "Trainers can only view their own profile");
  }
  return { trainer: sanitizeTrainerProfile(trainer, ctx) };
}

export async function updateTrainerProfile(trainerId, payload = {}, actor = {}) {
  const ctx = await resolveTrainingActor(actor, {});
  const trainer = await tbl_trainer_profile.findOne({
    _id: toObjectId(trainerId, "trainerId"),
    is_deleted: { $ne: true },
  });
  if (!trainer) throw httpError(404, "Trainer profile not found");
  if (!ctx.isAdmin && trainer.institute_id && String(trainer.institute_id) !== String(ctx.instituteId)) {
    throw httpError(403, "Cross-institution trainer update denied");
  }
  if (!ctx.isCoordinator && String(trainer.user_id || trainer._id) !== String(ctx.userId)) {
    throw httpError(403, "Not authorized to update this trainer profile");
  }

  const selfEditable = [
    "name",
    "contact_number",
    "designation",
    "organization",
    "summary",
    "highest_qualification",
    "specialization",
    "achievements",
  ];
  const coordEditable = [
    ...selfEditable,
    "trainer_type",
    "total_experience_years",
    "teaching_experience_years",
    "industry_experience_years",
    "internal_notes",
  ];
  const allowed = ctx.isCoordinator ? coordEditable : selfEditable;
  for (const f of allowed) {
    if (payload[f] !== undefined) trainer[f] = payload[f];
  }
  trainer.updated_by = ctx.userId;
  if (typeof trainer.save === "function") await trainer.save();
  return { trainer: sanitizeTrainerProfile(trainer, ctx) };
}

export async function updateTrainerStatus(trainerId, { status, verification_status, reason = "" } = {}, actor = {}) {
  const ctx = await resolveTrainingActor(actor, {});
  if (!ctx.isCoordinator) {
    throw httpError(403, "Only authorized coordinators can change trainer status or verification");
  }
  const trainer = await tbl_trainer_profile.findOne({
    _id: toObjectId(trainerId, "trainerId"),
    is_deleted: { $ne: true },
  });
  if (!trainer) throw httpError(404, "Trainer profile not found");
  if (!ctx.isAdmin && trainer.institute_id && String(trainer.institute_id) !== String(ctx.instituteId)) {
    throw httpError(403, "Cross-institution trainer access denied");
  }

  const prevStatus = trainer.status;
  const prevVerif = trainer.verification_status;
  if (status) {
    const nextSt = String(status).toUpperCase();
    if (!TRAINER_STATUSES.includes(nextSt)) throw httpError(400, "Invalid trainer status");
    trainer.status = nextSt;
  }
  if (verification_status) {
    const nextVer = String(verification_status).toUpperCase();
    if (!TRAINER_VERIFICATION_STATUSES.includes(nextVer)) {
      throw httpError(400, "Invalid verification_status");
    }
    trainer.verification_status = nextVer;
  }
  trainer.updated_by = ctx.userId;
  if (typeof trainer.save === "function") await trainer.save();

  await recordTrainingAudit({
    actor: ctx,
    targetId: trainer._id,
    instituteId: trainer.institute_id,
    action: "TRAINER_STATUS_UPDATED",
    metadata: { prevStatus, newStatus: trainer.status, prevVerif, newVerif: trainer.verification_status, reason },
  });

  if (trainer.user_id) {
    await sendTrainingNotification({
      userId: trainer.user_id,
      title: "Trainer Profile Status Updated",
      message: `Your trainer profile status is ${trainer.status} (${trainer.verification_status}).`,
      type: "TRAINER_STATUS_UPDATED",
      metadata: { trainer_id: trainer._id },
    });
  }

  return { trainer: sanitizeTrainerProfile(trainer, ctx) };
}

export async function addTrainerQualification(trainerId, payload = {}, actor = {}) {
  const ctx = await resolveTrainingActor(actor, {});
  const trainer = await tbl_trainer_profile.findOne({
    _id: toObjectId(trainerId, "trainerId"),
    is_deleted: { $ne: true },
  });
  if (!trainer) throw httpError(404, "Trainer profile not found");
  if (!ctx.isCoordinator && String(trainer.user_id || trainer._id) !== String(ctx.userId)) {
    throw httpError(403, "Not authorized to add qualifications");
  }
  const title = String(payload.title || "").trim();
  if (!title) throw httpError(400, "Qualification title is required");

  trainer.qualifications.push({
    title,
    kind: String(payload.kind || "Industry Certification").trim(),
    issuing_authority: String(payload.issuing_authority || "").trim(),
    issue_date: payload.issue_date ? new Date(payload.issue_date) : null,
    expiry_date: payload.expiry_date ? new Date(payload.expiry_date) : null,
    document_url: String(payload.document_url || "").trim(),
    verification_status: "Pending Verification",
  });
  if (typeof trainer.save === "function") await trainer.save();
  return { qualifications: trainer.qualifications };
}

export async function verifyTrainerQualification(
  trainerId,
  qualificationId,
  { verification_status, notes = "" } = {},
  actor = {}
) {
  const ctx = await resolveTrainingActor(actor, {});
  if (!ctx.isCoordinator) {
    throw httpError(403, "Only authorized coordinators can verify trainer qualifications");
  }
  if (!QUALIFICATION_VERIFICATION_STATUSES.includes(verification_status)) {
    throw httpError(400, "Invalid qualification verification_status");
  }
  const trainer = await tbl_trainer_profile.findOne({
    _id: toObjectId(trainerId, "trainerId"),
    is_deleted: { $ne: true },
  });
  if (!trainer) throw httpError(404, "Trainer profile not found");
  const qual = (trainer.qualifications || []).find((q) => String(q._id) === String(qualificationId));
  if (!qual) throw httpError(404, "Qualification not found");

  qual.verification_status = verification_status;
  qual.verified_by = ctx.userId;
  qual.verified_at = new Date();
  qual.verification_notes = String(notes || "").trim();
  if (typeof trainer.save === "function") await trainer.save();

  await recordTrainingAudit({
    actor: ctx,
    targetId: trainer._id,
    instituteId: trainer.institute_id,
    action: "TRAINER_QUALIFICATION_VERIFIED",
    metadata: { qualification_id: String(qualificationId), verification_status, notes },
  });

  return { qualification: qual };
}

export async function upsertTrainerSkills(trainerId, { skills = [] } = {}, actor = {}) {
  const ctx = await resolveTrainingActor(actor, {});
  const trainer = await tbl_trainer_profile.findOne({
    _id: toObjectId(trainerId, "trainerId"),
    is_deleted: { $ne: true },
  });
  if (!trainer) throw httpError(404, "Trainer profile not found");
  if (!ctx.isCoordinator && String(trainer.user_id || trainer._id) !== String(ctx.userId)) {
    throw httpError(403, "Not authorized to update trainer skills");
  }
  if (!Array.isArray(skills)) throw httpError(400, "skills must be an array");

  trainer.skills = skills.map((s) => ({
    skill_name: String(s.skill_name || "").trim(),
    category: String(s.category || "General").trim(),
    proficiency_level: SKILL_PROFICIENCY_LEVELS.includes(s.proficiency_level)
      ? s.proficiency_level
      : "Intermediate",
    years_of_experience: Math.max(0, Number(s.years_of_experience || 0)),
    is_primary: Boolean(s.is_primary),
  }));
  if (typeof trainer.save === "function") await trainer.save();
  return { skills: trainer.skills };
}

export async function updateTrainerAvailability(trainerId, payload = {}, actor = {}) {
  const ctx = await resolveTrainingActor(actor, {});
  const trainer = await tbl_trainer_profile.findOne({
    _id: toObjectId(trainerId, "trainerId"),
    is_deleted: { $ne: true },
  });
  if (!trainer) throw httpError(404, "Trainer profile not found");
  if (!ctx.isCoordinator && String(trainer.user_id || trainer._id) !== String(ctx.userId)) {
    throw httpError(403, "Not authorized to update trainer availability");
  }

  trainer.availability = {
    ...(trainer.availability || {}),
    ...(payload.available_days ? { available_days: payload.available_days } : {}),
    ...(payload.time_slots ? { time_slots: payload.time_slots } : {}),
    ...(payload.preferred_mode ? { preferred_mode: payload.preferred_mode } : {}),
    ...(payload.preferred_location !== undefined ? { preferred_location: payload.preferred_location } : {}),
    ...(payload.unavailable_dates ? { unavailable_dates: payload.unavailable_dates } : {}),
    ...(payload.max_weekly_hours ? { max_weekly_hours: Number(payload.max_weekly_hours) } : {}),
    ...(payload.notes !== undefined ? { notes: payload.notes } : {}),
  };
  if (typeof trainer.save === "function") await trainer.save();
  return { availability: trainer.availability };
}

export async function getTrainerWorkload(trainerId, actor = {}) {
  const ctx = await resolveTrainingActor(actor, {});
  if (!ctx.isManager) throw httpError(403, "Only authorized managers or trainers can view workload");
  const tid = toObjectId(trainerId, "trainerId");

  const [assignments, sessions] = await Promise.all([
    resolveQuery(tbl_training_trainer_assignment.find({ trainer_id: tid, is_active: true })),
    resolveQuery(tbl_training_session.find({ trainer_id: tid })),
  ]);

  const activeAssignments = assignments || [];
  const allSessions = sessions || [];
  const upcomingSessions = allSessions.filter((s) => ["SCHEDULED", "RESCHEDULED", "ONGOING"].includes(s.status));
  const completedSessions = allSessions.filter((s) => s.status === "COMPLETED");
  const scheduledHours = Math.round(
    (upcomingSessions.reduce((sum, s) => sum + Number(s.duration_minutes || 60), 0) / 60) * 100
  ) / 100;

  return {
    trainer_id: String(tid),
    assigned_programs_count: new Set(activeAssignments.map((a) => String(a.program_id))).size,
    assigned_batches_count: new Set(activeAssignments.map((a) => a.batch_id).filter(Boolean).map(String)).size,
    upcoming_sessions_count: upcomingSessions.length,
    completed_sessions_count: completedSessions.length,
    scheduled_hours: scheduledHours,
    assignments: activeAssignments,
  };
}

export async function getTrainerDashboardOverview(query = {}, actor = {}) {
  const ctx = await resolveTrainingActor(actor, query);
  if (!ctx.isCoordinator) throw httpError(403, "Only authorized coordinators can view trainer dashboard");

  const filter = { is_deleted: { $ne: true } };
  if (!ctx.isAdmin) filter.institute_id = ctx.instituteId;
  const trainers = (await resolveQuery(tbl_trainer_profile.find(filter))) || [];

  return {
    summary: {
      total_trainers: trainers.length,
      active_trainers: trainers.filter((t) => t.status === "ACTIVE").length,
      inactive_trainers: trainers.filter((t) => t.status === "INACTIVE").length,
      internal_trainers: trainers.filter((t) => String(t.trainer_type || "").startsWith("Internal")).length,
      external_trainers: trainers.filter((t) => !String(t.trainer_type || "").startsWith("Internal")).length,
      pending_verification: trainers.filter((t) => t.verification_status === "PENDING").length,
    },
  };
}

export async function searchTrainersWithMatch(query = {}, actor = {}) {
  const ctx = await resolveTrainingActor(actor, query);
  if (!ctx.isCoordinator) throw httpError(403, "Only coordinators can search trainer recommendations");

  const { trainers } = await listTrainers({ ...query, status: "ACTIVE" }, actor);
  const reqSkill = String(query.skill || query.category || "").trim().toLowerCase();

  const ranked = trainers.map((t) => {
    const skillMatch = reqSkill
      ? (t.skills || []).some(
          (s) =>
            String(s.skill_name || "").toLowerCase().includes(reqSkill) ||
            String(s.category || "").toLowerCase().includes(reqSkill)
        )
      : true;
    return {
      ...t,
      is_verified_qualified: t.verification_status === "VERIFIED",
      skill_match: skillMatch,
    };
  });

  return { trainers: ranked };
}

export async function getMyTrainerDashboard(actor = {}) {
  const ctx = await resolveTrainingActor(actor, {});
  const profile = await resolveQuery(
    tbl_trainer_profile.findOne({
      $or: [{ user_id: ctx.userId }, { _id: ctx.userId }],
      is_deleted: { $ne: true },
    })
  );
  const lookupId = profile?._id || ctx.userId;
  const workload = await getTrainerWorkload(lookupId, actor);
  const programs =
    (await resolveQuery(
      tbl_training_program.find({
        assigned_trainer_ids: { $in: [ctx.userId, lookupId] },
        is_deleted: { $ne: true },
      })
    )) || [];

  return {
    profile: sanitizeTrainerProfile(profile, ctx),
    workload,
    assigned_programs: programs,
  };
}

// ---------- S12-03 TRAINING BATCH MANAGEMENT ----------

const ALLOWED_BATCH_TRANSITIONS = {
  DRAFT: ["PLANNED", "OPEN_FOR_ENROLLMENT", "UPCOMING", "ONGOING", "CANCELLED"],
  PLANNED: ["OPEN_FOR_ENROLLMENT", "UPCOMING", "ACTIVE", "ONGOING", "ON_HOLD", "CANCELLED"],
  OPEN_FOR_ENROLLMENT: ["ENROLLMENT_CLOSED", "UPCOMING", "ACTIVE", "ONGOING", "ON_HOLD", "CANCELLED"],
  ENROLLMENT_CLOSED: ["UPCOMING", "ACTIVE", "ONGOING", "ON_HOLD", "CANCELLED"],
  UPCOMING: ["ACTIVE", "ONGOING", "ON_HOLD", "CANCELLED"],
  ACTIVE: ["ONGOING", "ON_HOLD", "COMPLETED", "CANCELLED"],
  ONGOING: ["ON_HOLD", "COMPLETED", "CANCELLED"],
  ON_HOLD: ["OPEN_FOR_ENROLLMENT", "ACTIVE", "ONGOING", "CANCELLED"],
  COMPLETED: [],
  CANCELLED: [],
};

export async function listAllTrainingBatches(query = {}, actor = {}) {
  const ctx = await resolveTrainingActor(actor, query);
  const filter = { is_deleted: { $ne: true } };
  if (!ctx.isAdmin) filter.institute_id = ctx.instituteId;
  if (query.program_id) filter.program_id = toObjectId(query.program_id, "program_id");
  if (query.status && TRAINING_BATCH_STATUSES.includes(String(query.status).toUpperCase())) {
    filter.status = String(query.status).toUpperCase();
  }
  if (query.mode && TRAINING_MODES.includes(query.mode)) {
    filter.mode = query.mode;
  }
  if (ctx.isTrainer) {
    filter.$or = [{ assigned_trainer_id: ctx.userId }, { assigned_trainer_ids: ctx.userId }];
  } else if (ctx.isStudent) {
    const enrs =
      (await resolveQuery(
        tbl_training_enrollment.find({ student_id: ctx.userId, status: { $nin: ["WITHDRAWN", "CANCELLED"] } })
      )) || [];
    filter._id = { $in: enrs.map((e) => e.batch_id) };
  }

  let items =
    (await resolveQuery(tbl_training_batch.find(filter).sort({ createdAt: -1 }).limit(500))) || [];

  if (query.search) {
    const q = String(query.search).trim().toLowerCase();
    items = items.filter(
      (b) =>
        String(b.batch_name || "").toLowerCase().includes(q) ||
        String(b.batch_code || "").toLowerCase().includes(q)
    );
  }

  const page = Math.max(1, Number(query.page || 1));
  const limit = Math.min(100, Math.max(1, Number(query.limit || 20)));
  const start = (page - 1) * limit;

  return {
    batches: items.slice(start, start + limit),
    pagination: {
      page,
      limit,
      total: items.length,
      total_pages: Math.max(1, Math.ceil(items.length / limit)),
    },
  };
}

export async function updateTrainingBatchStatus(batchId, { status, reason = "" } = {}, actor = {}) {
  const ctx = await resolveTrainingActor(actor, {});
  if (!ctx.isCoordinator) {
    throw httpError(403, "Only authorized coordinators can change batch status");
  }
  const nextStatus = String(status || "").trim().toUpperCase();
  if (!TRAINING_BATCH_STATUSES.includes(nextStatus)) {
    throw httpError(400, "Invalid batch status");
  }

  const batch = await tbl_training_batch.findOne({
    _id: toObjectId(batchId, "batchId"),
    is_deleted: { $ne: true },
  });
  if (!batch) throw httpError(404, "Training batch not found");
  if (!ctx.isAdmin && batch.institute_id && String(batch.institute_id) !== String(ctx.instituteId)) {
    throw httpError(403, "Cross-institution batch access denied");
  }

  const allowed = ALLOWED_BATCH_TRANSITIONS[batch.status] || [];
  if (!allowed.includes(nextStatus)) {
    throw httpError(400, `Invalid batch transition from ${batch.status} to ${nextStatus}`);
  }

  if (nextStatus === "COMPLETED" && isModelActive(tbl_training_session, "countDocuments")) {
    const pendingSessions = await tbl_training_session.countDocuments({
      batch_id: batch._id,
      status: { $in: ["SCHEDULED", "RESCHEDULED", "ONGOING"] },
    });
    if (pendingSessions > 0) {
      throw httpError(409, `Cannot complete batch while ${pendingSessions} session(s) are still pending`);
    }
  }

  const prevStatus = batch.status;
  batch.status = nextStatus;
  batch.updated_by = ctx.userId;
  if (typeof batch.save === "function") await batch.save();

  if (nextStatus === "CANCELLED" && isModelActive(tbl_training_enrollment, "find")) {
    const enrollments =
      (await resolveQuery(
        tbl_training_enrollment.find({ batch_id: batch._id, status: { $nin: ["WITHDRAWN", "CANCELLED"] } })
      )) || [];
    for (const enr of enrollments) {
      await sendTrainingNotification({
        userId: enr.student_id,
        title: `Batch Cancelled: ${batch.batch_name}`,
        message: `Training batch ${batch.batch_name} (${batch.batch_code}) has been cancelled. ${reason}`,
        type: "TRAINING_BATCH_CANCELLED",
        metadata: { batch_id: batch._id },
      });
    }
  }

  await recordTrainingAudit({
    actor: ctx,
    targetId: batch._id,
    instituteId: batch.institute_id,
    action: "TRAINING_BATCH_STATUS_UPDATED",
    metadata: { from: prevStatus, to: nextStatus, reason },
  });

  return { batch };
}

export async function transferStudentBetweenBatches(
  sourceBatchId,
  { student_id, target_batch_id, reason = "" } = {},
  actor = {}
) {
  const ctx = await resolveTrainingActor(actor, {});
  if (!ctx.isCoordinator) {
    throw httpError(403, "Only authorized coordinators can transfer students between batches");
  }
  const sid = toObjectId(student_id, "student_id");
  const { batch: sourceBatch } = await getTrainingBatchById(sourceBatchId, actor);
  const { batch: targetBatch } = await getTrainingBatchById(target_batch_id, actor);

  if (String(sourceBatch._id) === String(targetBatch._id)) {
    throw httpError(400, "Source and target batches must be different");
  }
  if (String(sourceBatch.program_id) !== String(targetBatch.program_id)) {
    throw httpError(400, "Cannot transfer student to a batch under a different training program");
  }
  if (["COMPLETED", "CANCELLED", "ENROLLMENT_CLOSED"].includes(targetBatch.status)) {
    throw httpError(400, `Target batch is ${targetBatch.status.toLowerCase()} and cannot accept transfers`);
  }

  const activeEnr = await tbl_training_enrollment.findOne({
    batch_id: sourceBatch._id,
    student_id: sid,
    status: { $nin: ["WITHDRAWN", "CANCELLED"] },
  });
  if (!activeEnr) {
    throw httpError(404, "Student is not actively enrolled in the source batch");
  }

  const targetDup = await resolveQuery(
    tbl_training_enrollment.findOne({
      batch_id: targetBatch._id,
      student_id: sid,
      status: { $nin: ["WITHDRAWN", "CANCELLED"] },
    })
  );
  if (targetDup) {
    throw httpError(409, "Student is already enrolled in the target batch");
  }

  const targetCount = isModelActive(tbl_training_enrollment, "countDocuments")
    ? await tbl_training_enrollment.countDocuments({
        batch_id: targetBatch._id,
        status: { $in: ["ENROLLED", "CONFIRMED", "IN_PROGRESS"] },
      })
    : 0;
  if (targetCount >= Number(targetBatch.capacity || 50)) {
    throw httpError(400, "Target batch capacity is full");
  }

  activeEnr.status = "WITHDRAWN";
  if (typeof activeEnr.save === "function") await activeEnr.save();

  const newEnrollment = await tbl_training_enrollment.create({
    program_id: targetBatch.program_id,
    batch_id: targetBatch._id,
    student_id: sid,
    institute_id: targetBatch.institute_id,
    status: "ENROLLED",
    transferred_from_batch_id: sourceBatch._id,
    transfer_reason: String(reason || "Batch transfer").trim(),
    enrolled_by: ctx.userId,
    enrolled_at: new Date(),
  });

  await sendTrainingNotification({
    userId: sid,
    title: `Batch Transferred: ${targetBatch.batch_name}`,
    message: `You have been transferred from ${sourceBatch.batch_name} to ${targetBatch.batch_name}.`,
    type: "TRAINING_BATCH_TRANSFERRED",
    metadata: { from_batch_id: sourceBatch._id, to_batch_id: targetBatch._id },
  });

  await recordTrainingAudit({
    actor: ctx,
    targetId: targetBatch._id,
    instituteId: targetBatch.institute_id,
    action: "TRAINING_STUDENT_TRANSFERRED",
    metadata: { student_id: String(sid), from_batch_id: String(sourceBatch._id), reason },
  });

  return { transferred: true, enrollment: newEnrollment };
}

export async function getEligibleStudentsForProgram(programId, query = {}, actor = {}) {
  const ctx = await resolveTrainingActor(actor, query);
  if (!ctx.isCoordinator) {
    throw httpError(403, "Only authorized coordinators can view eligible students");
  }
  const program = await resolveQuery(
    tbl_training_program.findOne({ _id: toObjectId(programId, "programId"), is_deleted: { $ne: true } })
  );
  assertProgramAccess(program, ctx);

  const stFilter = {};
  if (program.institute_id) stFilter.institute_id = program.institute_id;
  if (Array.isArray(program.department_ids) && program.department_ids.length > 0) {
    stFilter.branch_id = { $in: program.department_ids };
  }
  if (Array.isArray(program.eligible_batches) && program.eligible_batches.length > 0) {
    stFilter.academic_batch = { $in: program.eligible_batches };
  }

  const [students, enrollments] = await Promise.all([
    resolveQuery(tbl_student.find(stFilter).select("student_name student_email academic_batch branch_id").limit(500)),
    resolveQuery(
      tbl_training_enrollment.find({
        program_id: program._id,
        status: { $nin: ["WITHDRAWN", "CANCELLED"] },
      })
    ),
  ]);

  const enrolledSet = new Set((enrollments || []).map((e) => String(e.student_id)));
  return {
    program_id: program._id,
    eligible_students: (students || []).map((st) => ({
      ...st,
      already_enrolled: enrolledSet.has(String(st._id)),
    })),
  };
}

export async function assignTrainerToBatch(batchId, { trainer_id, role_label = "Batch Trainer" } = {}, actor = {}) {
  const ctx = await resolveTrainingActor(actor, {});
  if (!ctx.isCoordinator) {
    throw httpError(403, "Only authorized coordinators can assign trainers to a batch");
  }
  const batch = await tbl_training_batch.findOne({
    _id: toObjectId(batchId, "batchId"),
    is_deleted: { $ne: true },
  });
  if (!batch) throw httpError(404, "Training batch not found");
  if (!ctx.isAdmin && batch.institute_id && String(batch.institute_id) !== String(ctx.instituteId)) {
    throw httpError(403, "Cross-institution batch access denied");
  }

  const trainerObjId = toObjectId(trainer_id, "trainer_id");
  if (isModelActive(tbl_trainer_profile, "findOne")) {
    const profile = await resolveQuery(
      tbl_trainer_profile.findOne({
        $or: [{ _id: trainerObjId }, { user_id: trainerObjId }],
        is_deleted: { $ne: true },
      })
    );
    if (profile && profile.status !== "ACTIVE") {
      throw httpError(400, `Cannot assign ${profile.status.toLowerCase()} trainer to batch`);
    }
  }

  const assignment = await tbl_training_trainer_assignment.create({
    program_id: batch.program_id,
    batch_id: batch._id,
    trainer_id: trainerObjId,
    institute_id: batch.institute_id,
    role_label: String(role_label || "Batch Trainer").trim(),
    assigned_by: ctx.userId,
    assigned_at: new Date(),
    is_active: true,
  });

  if (!Array.isArray(batch.assigned_trainer_ids)) batch.assigned_trainer_ids = [];
  if (!batch.assigned_trainer_ids.some((id) => String(id) === String(trainerObjId))) {
    batch.assigned_trainer_ids.push(trainerObjId);
  }
  if (!batch.assigned_trainer_id) batch.assigned_trainer_id = trainerObjId;
  if (typeof batch.save === "function") await batch.save();

  await sendTrainingNotification({
    userId: trainerObjId,
    title: `Assigned to Batch: ${batch.batch_name}`,
    message: `You have been assigned to training batch ${batch.batch_name} (${batch.batch_code}).`,
    type: "TRAINING_BATCH_TRAINER_ASSIGNED",
    metadata: { batch_id: batch._id },
  });

  return { assignment, batch };
}

export async function getBatchDashboardDetails(batchId, actor = {}) {
  const ctx = await resolveTrainingActor(actor, {});
  const { batch } = await getTrainingBatchById(batchId, actor);

  const [enrollments, sessions, trainers] = await Promise.all([
    resolveQuery(tbl_training_enrollment.find({ batch_id: batch._id })),
    resolveQuery(tbl_training_session.find({ batch_id: batch._id }).sort({ session_date: 1 })),
    resolveQuery(tbl_training_trainer_assignment.find({ batch_id: batch._id, is_active: true })),
  ]);

  const enrList = enrollments || [];
  const activeEnr = enrList.filter((e) => ["ENROLLED", "CONFIRMED", "IN_PROGRESS", "COMPLETED"].includes(e.status));
  const withdrawnEnr = enrList.filter((e) => e.status === "WITHDRAWN");
  const sesList = sessions || [];
  const completedSes = sesList.filter((s) => s.status === "COMPLETED").length;
  const upcomingSes = sesList.filter((s) => ["SCHEDULED", "RESCHEDULED", "ONGOING"].includes(s.status)).length;
  const cancelledSes = sesList.filter((s) => s.status === "CANCELLED").length;
  const totalConductable = sesList.length - cancelledSes;

  return {
    batch,
    overview: {
      capacity: Number(batch.capacity || 50),
      enrolled_count: activeEnr.length,
      available_seats: Math.max(0, Number(batch.capacity || 50) - activeEnr.length),
      withdrawn_count: withdrawnEnr.length,
      total_sessions: sesList.length,
      completed_sessions: completedSes,
      upcoming_sessions: upcomingSes,
      cancelled_sessions: cancelledSes,
      completion_percentage: totalConductable > 0 ? Math.round((completedSes / totalConductable) * 10000) / 100 : 0,
    },
    assigned_trainers: trainers || [],
    sessions: sesList,
    enrollments: enrList,
    viewer_role: ctx.role,
  };
}

// ---------- S12-04 STUDENT BATCH ASSIGNMENT DASHBOARD, HISTORY & STATUS ----------

export async function getStudentBatchAssignmentDashboard(query = {}, actor = {}) {
  const ctx = await resolveTrainingActor(actor, query);
  if (!ctx.isManager) {
    throw httpError(403, "Only authorized managers or trainers can view assignment dashboard");
  }

  const filter = {};
  if (!ctx.isAdmin) filter.institute_id = ctx.instituteId;
  if (query.program_id) filter.program_id = toObjectId(query.program_id, "program_id");
  if (query.batch_id) filter.batch_id = toObjectId(query.batch_id, "batch_id");
  if (query.status && TRAINING_ENROLLMENT_STATUSES.includes(String(query.status).toUpperCase())) {
    filter.status = String(query.status).toUpperCase();
  }

  const allAssignments =
    (await resolveQuery(
      tbl_training_enrollment
        .find(filter)
        .populate("student_id", "student_name student_email academic_batch branch_id")
        .populate("program_id", "title program_code")
        .populate("batch_id", "batch_name batch_code capacity")
        .sort({ enrolled_at: -1 })
        .limit(500)
    )) || [];

  const activeSet = new Set(["ENROLLED", "CONFIRMED", "ACTIVE", "IN_PROGRESS"]);
  let filtered = allAssignments;
  if (query.search) {
    const q = String(query.search).trim().toLowerCase();
    filtered = filtered.filter(
      (a) =>
        String(a.student_id?.student_name || "").toLowerCase().includes(q) ||
        String(a.student_id?.student_email || "").toLowerCase().includes(q) ||
        String(a.batch_id?.batch_name || "").toLowerCase().includes(q) ||
        String(a.program_id?.title || "").toLowerCase().includes(q)
    );
  }

  const page = Math.max(1, Number(query.page || 1));
  const limit = Math.min(100, Math.max(1, Number(query.limit || 20)));
  const start = (page - 1) * limit;

  return {
    summary: {
      total_assignments: allAssignments.length,
      total_active_assignments: allAssignments.filter((a) => activeSet.has(a.status)).length,
      total_transferred: allAssignments.filter((a) => a.status === "TRANSFERRED" || Boolean(a.transferred_from_batch_id)).length,
      total_withdrawn: allAssignments.filter((a) => a.status === "WITHDRAWN").length,
      total_completed: allAssignments.filter((a) => a.status === "COMPLETED").length,
    },
    assignments: filtered.slice(start, start + limit),
    pagination: {
      page,
      limit,
      total: filtered.length,
      total_pages: Math.max(1, Math.ceil(filtered.length / limit)),
    },
  };
}

export async function getStudentAssignmentsHistory(studentId, actor = {}) {
  const ctx = await resolveTrainingActor(actor, {});
  const targetStudentId = toObjectId(studentId, "studentId");

  if (ctx.isStudent && String(ctx.userId) !== String(targetStudentId)) {
    throw httpError(403, "Students can only view their own batch assignment history");
  }

  const filter = { student_id: targetStudentId };
  if (!ctx.isAdmin && ctx.instituteId) {
    filter.institute_id = ctx.instituteId;
  }

  const assignments =
    (await resolveQuery(
      tbl_training_enrollment
        .find(filter)
        .populate("program_id", "title program_code category level mode")
        .populate("batch_id", "batch_name batch_code mode status start_date end_date")
        .sort({ enrolled_at: -1 })
    )) || [];

  return {
    student_id: String(targetStudentId),
    assignments,
  };
}

export async function updateAssignmentStatus(enrollmentId, { status, reason = "" } = {}, actor = {}) {
  const ctx = await resolveTrainingActor(actor, {});
  if (!ctx.isCoordinator) {
    throw httpError(403, "Only authorized coordinators can update assignment status");
  }

  const nextStatus = String(status || "").trim().toUpperCase();
  if (!TRAINING_ENROLLMENT_STATUSES.includes(nextStatus)) {
    throw httpError(400, "Invalid assignment status");
  }

  const enrollment = await tbl_training_enrollment.findById(toObjectId(enrollmentId, "enrollmentId"));
  if (!enrollment) throw httpError(404, "Student batch assignment not found");
  if (!ctx.isAdmin && enrollment.institute_id && String(enrollment.institute_id) !== String(ctx.instituteId)) {
    throw httpError(403, "Cross-institution assignment update denied");
  }

  const prevStatus = enrollment.status;
  if (["COMPLETED", "CANCELLED"].includes(prevStatus)) {
    throw httpError(409, `Cannot transition assignment from ${prevStatus}`);
  }

  enrollment.status = nextStatus;
  if (nextStatus === "WITHDRAWN") {
    enrollment.withdrawal_reason = String(reason || "").trim();
    enrollment.removed_by = ctx.userId;
    enrollment.removed_at = new Date();
  }
  if (!Array.isArray(enrollment.status_history)) enrollment.status_history = [];
  enrollment.status_history.push({
    from_status: prevStatus,
    to_status: nextStatus,
    changed_by: ctx.userId,
    changed_at: new Date(),
    reason: String(reason || "").trim(),
  });
  if (typeof enrollment.save === "function") await enrollment.save();

  await recordTrainingAudit({
    actor: ctx,
    targetId: enrollment.batch_id,
    instituteId: enrollment.institute_id,
    action: "STUDENT_ASSIGNMENT_STATUS_UPDATED",
    metadata: { enrollment_id: String(enrollment._id), from: prevStatus, to: nextStatus, reason },
  });

  await sendTrainingNotification({
    userId: enrollment.student_id,
    title: `Training Assignment ${nextStatus}`,
    message: `Your training batch assignment status has been updated to ${nextStatus}.`,
    type: `TRAINING_ASSIGNMENT_${nextStatus}`,
    metadata: { batch_id: enrollment.batch_id, program_id: enrollment.program_id },
  });

  return { assignment: enrollment };
}

// ---------- S12-05 TRAINING ATTENDANCE MANAGEMENT ----------

async function assertSessionAttendanceAccess(sessionId, ctx) {
  const session = await tbl_training_session.findById(toObjectId(sessionId, "sessionId"));
  if (!session) throw httpError(404, "Training session not found");
  if (!ctx.isAdmin && session.institute_id && String(session.institute_id) !== String(ctx.instituteId)) {
    throw httpError(403, "Cross-institution attendance access denied");
  }

  const batch = await resolveQuery(
    tbl_training_batch.findOne({ _id: session.batch_id, is_deleted: { $ne: true } })
  );
  if (!batch) throw httpError(404, "Training batch not found");

  if (ctx.isTrainer) {
    const isSessionTrainer = session.trainer_id && String(session.trainer_id) === String(ctx.userId);
    const isBatchTrainer =
      (batch.assigned_trainer_id && String(batch.assigned_trainer_id) === String(ctx.userId)) ||
      (Array.isArray(batch.assigned_trainer_ids) &&
        batch.assigned_trainer_ids.some((id) => String(id) === String(ctx.userId)));
    if (!isSessionTrainer && !isBatchTrainer) {
      throw httpError(403, "Trainers can only access attendance for their assigned sessions or batches");
    }
  } else if (!ctx.isCoordinator) {
    throw httpError(403, "Unauthorized attendance access");
  }

  return { session, batch };
}

export async function getSessionAttendanceRoster(sessionId, actor = {}) {
  const ctx = await resolveTrainingActor(actor, {});
  const { session, batch } = await assertSessionAttendanceAccess(sessionId, ctx);

  const [enrollments, existingAtt] = await Promise.all([
    resolveQuery(
      tbl_training_enrollment
        .find({
          batch_id: batch._id,
          status: { $in: ["ENROLLED", "CONFIRMED", "ACTIVE", "IN_PROGRESS", "COMPLETED"] },
        })
        .populate("student_id", "student_name student_email academic_batch branch_id")
    ),
    resolveQuery(tbl_training_attendance.find({ session_id: session._id })),
  ]);

  const attMap = new Map((existingAtt || []).map((a) => [String(a.student_id), a]));
  const roster = (enrollments || []).map((enr) => {
    const sid = String(enr.student_id?._id || enr.student_id);
    const rec = attMap.get(sid);
    return {
      student_id: sid,
      student_name: enr.student_id?.student_name || null,
      student_email: enr.student_id?.student_email || null,
      academic_batch: enr.student_id?.academic_batch || null,
      attendance_id: rec?._id ? String(rec._id) : null,
      status: rec?.status || null,
      remarks: rec?.remarks || "",
      check_in_time: rec?.check_in_time || "",
      is_locked: Boolean(rec?.is_locked),
      correction_requests: rec?.correction_requests || [],
    };
  });

  return {
    session,
    batch,
    roster,
  };
}

export async function markSessionAttendance(sessionId, { records = [], submit = false } = {}, actor = {}) {
  const ctx = await resolveTrainingActor(actor, {});
  const { session, batch } = await assertSessionAttendanceAccess(sessionId, ctx);

  if (session.status === "CANCELLED") {
    throw httpError(400, "Cannot mark attendance for a cancelled session");
  }
  if (["SUBMITTED", "LOCKED"].includes(session.attendance_status)) {
    throw httpError(409, "Attendance has already been submitted and locked; use the correction workflow");
  }
  if (!Array.isArray(records) || records.length === 0) {
    throw httpError(400, "records array is required");
  }

  const activeEnrollments =
    (await resolveQuery(
      tbl_training_enrollment.find({
        batch_id: batch._id,
        status: { $in: ["ENROLLED", "CONFIRMED", "ACTIVE", "IN_PROGRESS", "COMPLETED"] },
      })
    )) || [];
  const activeStudentSet = new Set(activeEnrollments.map((e) => String(e.student_id?._id || e.student_id)));

  const seen = new Set();
  const savedRecords = [];
  for (const r of records) {
    const sid = String(toObjectId(r.student_id, "student_id"));
    if (seen.has(sid)) {
      throw httpError(400, `Duplicate attendance entry for student ${sid}`);
    }
    seen.add(sid);
    if (!activeStudentSet.has(sid)) {
      throw httpError(400, `Student ${sid} is not actively assigned to this batch`);
    }
    const status = String(r.status || "").trim().toUpperCase();
    if (!TRAINING_ATTENDANCE_STATUSES.includes(status)) {
      throw httpError(400, `Invalid attendance status for student ${sid}`);
    }

    const existing = await tbl_training_attendance.findOne({ session_id: session._id, student_id: sid });
    if (existing) {
      if (existing.is_locked) {
        throw httpError(409, `Attendance record for student ${sid} is locked`);
      }
      existing.status = status;
      existing.remarks = String(r.remarks || "").trim();
      existing.check_in_time = String(r.check_in_time || "").trim();
      existing.marked_by = ctx.userId;
      if (submit) existing.is_locked = true;
      if (typeof existing.save === "function") await existing.save();
      savedRecords.push(existing);
    } else {
      const created = await tbl_training_attendance.create({
        program_id: session.program_id,
        batch_id: session.batch_id,
        session_id: session._id,
        student_id: sid,
        institute_id: session.institute_id,
        status,
        attendance_date: session.session_date,
        check_in_time: String(r.check_in_time || "").trim(),
        remarks: String(r.remarks || "").trim(),
        marked_by: ctx.userId,
        is_locked: Boolean(submit),
      });
      savedRecords.push(created);
    }
  }

  if (submit) {
    if (seen.size < activeStudentSet.size) {
      throw httpError(400, "Cannot submit incomplete attendance: all assigned students must have a status");
    }
    session.attendance_status = "SUBMITTED";
    session.attendance_submitted_at = new Date();
    session.attendance_submitted_by = ctx.userId;
  } else {
    session.attendance_status = "DRAFT";
  }
  if (typeof session.save === "function") await session.save();

  await recordTrainingAudit({
    actor: ctx,
    targetId: session._id,
    instituteId: session.institute_id,
    action: submit ? "TRAINING_ATTENDANCE_SUBMITTED" : "TRAINING_ATTENDANCE_SAVED",
    metadata: { batch_id: String(batch._id), count: savedRecords.length },
  });

  if (submit) {
    for (const rec of savedRecords) {
      if (rec.status === "ABSENT") {
        await sendTrainingNotification({
          userId: rec.student_id,
          title: `Absent Marked: ${session.title}`,
          message: `You were marked ABSENT for training session "${session.title}".`,
          type: "TRAINING_ATTENDANCE_SUBMITTED",
          metadata: { session_id: session._id, batch_id: batch._id },
        });

        if (batch.institute_id && isModelActive(tbl_training_attendance, "find")) {
          const stuAtt = await resolveQuery(
            tbl_training_attendance.find({ batch_id: batch._id, student_id: rec.student_id }),
          );
          const metrics = computeAttendanceMetrics(stuAtt || [], 75);
          if (metrics.below_threshold) {
            const alertRecipients = [{ recipientId: String(rec.student_id), role: "Student" }];
            if (batch.created_by) {
              alertRecipients.push({ recipientId: String(batch.created_by), role: "TPO" });
            }
            await dispatchTrainingNotification({
              instituteId: batch.institute_id,
              eventType: "TRAINING_ATTENDANCE_ALERT",
              category: "TRAINING_ATTENDANCE",
              priority: "HIGH",
              recipients: alertRecipients,
              title: "Low Training Attendance Alert",
              message: `Attendance in batch "${batch.batch_name}" dropped to ${metrics.attendance_percentage}% (below 75%).`,
              deepLink: "/student/training",
              relatedEntityType: "BATCH",
              relatedEntityId: batch._id,
              idempotencyPrefix: `LOW_ATT_${batch._id}_${rec.student_id}_${session._id}`,
            }).catch(() => {});
          }
        }
      }
    }
  }

  return {
    attendance_status: session.attendance_status,
    saved_count: savedRecords.length,
    records: savedRecords,
  };
}

export async function requestAttendanceCorrection(
  attendanceId,
  { requested_status, reason = "" } = {},
  actor = {}
) {
  const ctx = await resolveTrainingActor(actor, {});
  if (!ctx.isManager) {
    throw httpError(403, "Only authorized trainers or coordinators can request attendance corrections");
  }
  const reqStatus = String(requested_status || "").trim().toUpperCase();
  if (!TRAINING_ATTENDANCE_STATUSES.includes(reqStatus)) {
    throw httpError(400, "Invalid requested_status");
  }
  const cleanReason = String(reason || "").trim();
  if (!cleanReason) throw httpError(400, "Correction reason is required");

  const att = await tbl_training_attendance.findById(toObjectId(attendanceId, "attendanceId"));
  if (!att) throw httpError(404, "Attendance record not found");
  if (!ctx.isAdmin && att.institute_id && String(att.institute_id) !== String(ctx.instituteId)) {
    throw httpError(403, "Cross-institution attendance correction denied");
  }

  att.correction_requests.push({
    original_status: att.status,
    requested_status: reqStatus,
    reason: cleanReason,
    requested_by: ctx.userId,
    requested_at: new Date(),
    review_status: "PENDING",
  });
  if (typeof att.save === "function") await att.save();

  await recordTrainingAudit({
    actor: ctx,
    targetId: att._id,
    instituteId: att.institute_id,
    action: "TRAINING_ATTENDANCE_CORRECTION_REQUESTED",
    metadata: { from: att.status, to: reqStatus, reason: cleanReason },
  });

  return { attendance: att };
}

export async function reviewAttendanceCorrection(
  attendanceId,
  correctionId,
  { decision, review_remarks = "" } = {},
  actor = {}
) {
  const ctx = await resolveTrainingActor(actor, {});
  if (!ctx.isCoordinator) {
    throw httpError(403, "Only authorized coordinators or admins can approve/reject attendance corrections");
  }
  const normDecision = String(decision || "").trim().toUpperCase();
  if (!["APPROVED", "REJECTED"].includes(normDecision)) {
    throw httpError(400, "Decision must be APPROVED or REJECTED");
  }

  const att = await tbl_training_attendance.findById(toObjectId(attendanceId, "attendanceId"));
  if (!att) throw httpError(404, "Attendance record not found");
  if (!ctx.isAdmin && att.institute_id && String(att.institute_id) !== String(ctx.instituteId)) {
    throw httpError(403, "Cross-institution attendance review denied");
  }

  const corr = (att.correction_requests || []).find((c) => String(c._id) === String(correctionId));
  if (!corr) throw httpError(404, "Correction request not found");
  if (corr.review_status !== "PENDING") {
    throw httpError(409, "Correction request has already been reviewed");
  }

  corr.review_status = normDecision;
  corr.reviewed_by = ctx.userId;
  corr.reviewed_at = new Date();
  corr.review_remarks = String(review_remarks || "").trim();

  if (normDecision === "APPROVED") {
    att.status = corr.requested_status;
  }
  if (typeof att.save === "function") await att.save();

  await recordTrainingAudit({
    actor: ctx,
    targetId: att._id,
    instituteId: att.institute_id,
    action: `TRAINING_ATTENDANCE_CORRECTION_${normDecision}`,
    metadata: { correction_id: String(correctionId), new_status: att.status, review_remarks },
  });

  await sendTrainingNotification({
    userId: att.student_id,
    title: `Attendance Correction ${normDecision}`,
    message: `Your attendance correction request was ${normDecision.toLowerCase()}.`,
    type: `TRAINING_ATTENDANCE_CORRECTION_${normDecision}`,
    metadata: { attendance_id: att._id, session_id: att.session_id },
  });

  return { attendance: att, correction: corr };
}

export function computeAttendanceMetrics(records = [], threshold = 75) {
  let present = 0;
  let absent = 0;
  let late = 0;
  let excused = 0;

  for (const r of records) {
    if (r.status === "PRESENT") present += 1;
    else if (r.status === "ABSENT") absent += 1;
    else if (r.status === "LATE") late += 1;
    else if (r.status === "EXCUSED") excused += 1;
  }

  const eligibleSessions = present + absent + late;
  const attended = present + late;
  const percentage = eligibleSessions > 0 ? Math.round((attended / eligibleSessions) * 10000) / 100 : 0;

  return {
    total_records: records.length,
    total_eligible_sessions: eligibleSessions,
    present,
    absent,
    late,
    excused,
    attendance_percentage: percentage,
    below_threshold: eligibleSessions > 0 && percentage < Number(threshold || 75),
  };
}

export async function getBatchAttendanceSummary(batchId, query = {}, actor = {}) {
  const ctx = await resolveTrainingActor(actor, query);
  if (!ctx.isManager) throw httpError(403, "Only authorized managers or trainers can view batch attendance");
  const { batch } = await getTrainingBatchById(batchId, actor);
  const threshold = Number(query.threshold || 75);

  const [sessions, enrollments, records] = await Promise.all([
    resolveQuery(tbl_training_session.find({ batch_id: batch._id, status: { $ne: "CANCELLED" } })),
    resolveQuery(
      tbl_training_enrollment
        .find({
          batch_id: batch._id,
          status: { $in: ["ENROLLED", "CONFIRMED", "ACTIVE", "IN_PROGRESS", "COMPLETED"] },
        })
        .populate("student_id", "student_name student_email")
    ),
    resolveQuery(tbl_training_attendance.find({ batch_id: batch._id })),
  ]);

  const byStudent = new Map();
  for (const r of records || []) {
    const sid = String(r.student_id);
    if (!byStudent.has(sid)) byStudent.set(sid, []);
    byStudent.get(sid).push(r);
  }

  const studentSummaries = (enrollments || []).map((enr) => {
    const sid = String(enr.student_id?._id || enr.student_id);
    const metrics = computeAttendanceMetrics(byStudent.get(sid) || [], threshold);
    return {
      student_id: sid,
      student_name: enr.student_id?.student_name || null,
      student_email: enr.student_id?.student_email || null,
      ...metrics,
    };
  });

  const avgPercentage =
    studentSummaries.length > 0
      ? Math.round(
          (studentSummaries.reduce((s, x) => s + x.attendance_percentage, 0) / studentSummaries.length) * 100
        ) / 100
      : 0;

  const sesList = sessions || [];
  return {
    batch,
    threshold,
    overview: {
      total_enrolled_students: studentSummaries.length,
      total_sessions: sesList.length,
      pending_attendance_submissions: sesList.filter((s) => !["SUBMITTED", "LOCKED"].includes(s.attendance_status)).length,
      average_attendance_percentage: avgPercentage,
      low_attendance_count: studentSummaries.filter((s) => s.below_threshold).length,
    },
    low_attendance_students: studentSummaries.filter((s) => s.below_threshold),
    student_summaries: studentSummaries,
  };
}

export async function getStudentAttendanceHistory(studentId, query = {}, actor = {}) {
  const ctx = await resolveTrainingActor(actor, query);
  const targetId = toObjectId(studentId, "studentId");
  if (ctx.isStudent && String(ctx.userId) !== String(targetId)) {
    throw httpError(403, "Students can only view their own training attendance");
  }

  const filter = { student_id: targetId };
  if (!ctx.isAdmin && ctx.instituteId) filter.institute_id = ctx.instituteId;
  if (query.batch_id) filter.batch_id = toObjectId(query.batch_id, "batch_id");
  if (query.program_id) filter.program_id = toObjectId(query.program_id, "program_id");

  const records =
    (await resolveQuery(
      tbl_training_attendance
        .find(filter)
        .populate("session_id", "title session_date start_time end_time status")
        .populate("batch_id", "batch_name batch_code")
        .sort({ attendance_date: -1 })
    )) || [];

  const summary = computeAttendanceMetrics(records, Number(query.threshold || 75));
  return {
    student_id: String(targetId),
    summary,
    history: records,
  };
}

export async function exportBatchAttendanceReport(batchId, query = {}, actor = {}) {
  const { batch, student_summaries } = await getBatchAttendanceSummary(batchId, query, actor);
  const format = String(query.format || "csv").toLowerCase();
  if (format === "csv") {
    const headers = [
      "batch_code",
      "student_id",
      "student_name",
      "total_eligible_sessions",
      "present",
      "absent",
      "late",
      "excused",
      "attendance_percentage",
      "below_threshold",
    ];
    const lines = [
      headers.join(","),
      ...student_summaries.map((s) =>
        headers.map((h) => JSON.stringify(h === "batch_code" ? batch.batch_code : s[h] ?? "")).join(",")
      ),
    ];
    return { format: "csv", total_rows: student_summaries.length, csv: lines.join("\n") };
  }
  return { format: "json", total_rows: student_summaries.length, rows: student_summaries };
}

function getQrSigningSecret() {
  return process.env.JWT_SECRET || "thespotcampus-training-qr-secret";
}

export async function generateSessionQrToken(sessionId, payload = {}, actor = {}) {
  const session = await tbl_training_session.findById(sessionId).lean();
  if (!session || session.is_deleted) {
    const err = new Error("Training session not found");
    err.statusCode = 404;
    throw err;
  }
  const ttlMinutes = Math.min(180, Math.max(5, Number(payload.ttl_minutes) || 30));
  const expiresAt = Date.now() + ttlMinutes * 60 * 1000;
  const body = Buffer.from(
    JSON.stringify({
      session_id: String(session._id),
      batch_id: String(session.batch_id),
      program_id: String(session.program_id),
      institute_id: session.institute_id ? String(session.institute_id) : null,
      exp: expiresAt,
      issued_by: actor?.userId ? String(actor.userId) : null,
    }),
    "utf8",
  ).toString("base64url");
  const sig = crypto.createHmac("sha256", getQrSigningSecret()).update(body).digest("base64url");
  return {
    qr_token: `${body}.${sig}`,
    expires_at: new Date(expiresAt).toISOString(),
    ttl_minutes: ttlMinutes,
    session_id: String(session._id),
  };
}

export async function qrCheckInAttendance(payload = {}, actor = {}) {
  const token = String(payload.qr_token || "").trim();
  const [body, sig] = token.split(".");
  if (!body || !sig) {
    const err = new Error("Invalid QR attendance token");
    err.statusCode = 400;
    throw err;
  }
  const expectedSig = crypto.createHmac("sha256", getQrSigningSecret()).update(body).digest("base64url");
  if (sig !== expectedSig) {
    const err = new Error("Invalid QR attendance signature");
    err.statusCode = 403;
    throw err;
  }
  let parsed;
  try {
    parsed = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
  } catch {
    const err = new Error("Malformed QR attendance token");
    err.statusCode = 400;
    throw err;
  }
  if (!parsed?.exp || Date.now() > Number(parsed.exp)) {
    const err = new Error("QR attendance token has expired");
    err.statusCode = 400;
    throw err;
  }

  const studentId = actor?.userId;
  const enrolled = await tbl_training_enrollment.findOne({
    batch_id: parsed.batch_id,
    student_id: studentId,
    status: { $in: ["ENROLLED", "ACTIVE", "COMPLETED"] },
  }).lean();
  if (!enrolled) {
    const err = new Error("You are not enrolled in this training batch");
    err.statusCode = 403;
    throw err;
  }

  const record = await tbl_training_attendance.findOneAndUpdate(
    { session_id: parsed.session_id, student_id: studentId },
    {
      $set: {
        program_id: parsed.program_id,
        batch_id: parsed.batch_id,
        institute_id: parsed.institute_id || enrolled.institute_id || null,
        status: "PRESENT",
        attendance_date: new Date(),
        check_in_time: new Date().toISOString().slice(11, 16),
        remarks: "QR Check-In",
      },
    },
    { upsert: true, new: true },
  );

  return { attendance: record };
}

export async function submitBatchFeedback(batchId, payload = {}, actor = {}) {
  const batch = await tbl_training_batch.findById(batchId).lean();
  if (!batch || batch.is_deleted) {
    const err = new Error("Training batch not found");
    err.statusCode = 404;
    throw err;
  }
  const studentId = actor?.userId;
  const enrolled = await tbl_training_enrollment.findOne({
    batch_id: batch._id,
    student_id: studentId,
  }).lean();
  if (!enrolled) {
    const err = new Error("Only enrolled students can submit batch feedback");
    err.statusCode = 403;
    throw err;
  }
  const trainerRating = Math.min(5, Math.max(1, Number(payload.trainer_rating) || 5));
  const contentRating = Math.min(5, Math.max(1, Number(payload.content_rating) || 5));
  const doc = await tbl_training_feedback.findOneAndUpdate(
    { batch_id: batch._id, student_id: studentId },
    {
      $set: {
        program_id: batch.program_id,
        institute_id: batch.institute_id || null,
        trainer_rating: trainerRating,
        content_rating: contentRating,
        feedback: String(payload.feedback || "").trim().slice(0, 2000),
        submitted_at: new Date(),
      },
    },
    { upsert: true, new: true },
  );
  return { feedback: doc };
}

export async function listBatchFeedback(batchId) {
  const items = await tbl_training_feedback.find({ batch_id: batchId }).sort({ submitted_at: -1 }).lean();
  const count = items.length;
  const avgTrainer = count ? Number((items.reduce((s, i) => s + (i.trainer_rating || 0), 0) / count).toFixed(2)) : 0;
  const avgContent = count ? Number((items.reduce((s, i) => s + (i.content_rating || 0), 0) / count).toFixed(2)) : 0;
  return { feedback: items, summary: { count, avg_trainer_rating: avgTrainer, avg_content_rating: avgContent } };
}
