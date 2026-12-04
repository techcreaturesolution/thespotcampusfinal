import mongoose from "mongoose";
import tbl_assignment, {
  ALLOWED_ATTACHMENT_MIME_TYPES,
  ASSIGNMENT_STATUS,
  ASSIGNMENT_TYPE,
  MAX_ATTACHMENT_BYTES,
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
import { executeAndEvaluateTestCases } from "../exam/codeExecution.service.js";
import { buildStudentEligibilityContextFromData } from "../eligibility/eligibilityContext.service.js";
import { evaluateEligibilityRuleSet } from "../eligibility/eligibilityRule.engine.js";
import { resolveCanonicalTpoInstituteId } from "../../utils/instituteScope.js";
import { toObjectId } from "../exam/aptitude.service.js";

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

  const assignment = await tbl_assignment.create({
    institute_id: instituteId,
    title: String(payload.title).trim(),
    assignment_code: code,
    description: payload.description || "",
    instructions: payload.instructions || "",
    category: payload.category || "PRACTICE",
    subject_id: payload.subject_id ? toObjectId(payload.subject_id, "subject_id") : null,
    topic: payload.topic || "",
    difficulty_level: payload.difficulty_level || "medium",
    learning_objectives: Array.isArray(payload.learning_objectives) ? payload.learning_objectives : [],
    assignment_type: payload.assignment_type || ASSIGNMENT_TYPE.FILE_UPLOAD,
    total_marks: totalMarks,
    passing_marks: Number(payload.passing_marks ?? 0),
    start_at: payload.start_at ? new Date(payload.start_at) : null,
    due_at: dueAt,
    publish_at: payload.publish_at ? new Date(payload.publish_at) : null,
    allow_late_submission: Boolean(payload.allow_late_submission),
    late_penalty_percentage: Number(payload.late_penalty_percentage ?? 0),
    max_attempts: Number(payload.max_attempts || 1),
    estimated_minutes: Number(payload.estimated_minutes || 30),
    visibility: payload.visibility || "TARGETED",
    status: ASSIGNMENT_STATUS.DRAFT,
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

  if (assignment.status === ASSIGNMENT_STATUS.ARCHIVED) {
    throw httpError(400, "Archived assignment cannot be modified");
  }

  const mutable = [
    "title",
    "description",
    "instructions",
    "due_at",
    "allow_late_submission",
    "late_penalty_percentage",
    "max_attempts",
    "passing_marks",
    "total_marks",
    "visibility",
  ];
  for (const field of mutable) {
    if (payload[field] !== undefined) assignment[field] = payload[field];
  }
  if (typeof assignment.save === "function") await assignment.save();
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
  return { deleted: true };
}

export async function publishAssignment(assignmentId, actor = {}, now = new Date()) {
  const instituteId = await resolveManagerInstitute(actor, {});
  const assignment = await tbl_assignment.findById(toObjectId(assignmentId, "assignmentId"));
  assertAssignmentOwnership(assignment, actor, instituteId);

  const isFutureSchedule = assignment.publish_at && new Date(assignment.publish_at) > now;
  assignment.status = isFutureSchedule ? ASSIGNMENT_STATUS.SCHEDULED : ASSIGNMENT_STATUS.PUBLISHED;
  if (typeof assignment.save === "function") await assignment.save();
  return assignment;
}

export async function archiveAssignment(assignmentId, actor = {}) {
  const instituteId = await resolveManagerInstitute(actor, {});
  const assignment = await tbl_assignment.findById(toObjectId(assignmentId, "assignmentId"));
  assertAssignmentOwnership(assignment, actor, instituteId);
  assignment.status = ASSIGNMENT_STATUS.ARCHIVED;
  if (typeof assignment.save === "function") await assignment.save();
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
  if (query.search) {
    filter.$or = [
      { title: { $regex: String(query.search).trim(), $options: "i" } },
      { assignment_code: { $regex: String(query.search).trim(), $options: "i" } },
    ];
  }
  const assignments = await resolveQuery(tbl_assignment.find(filter));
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

  const [assignments, submissions] = await Promise.all([
    resolveQuery(tbl_assignment.find(filter)),
    isModelActive(tbl_assignment_submission, "find")
      ? resolveQuery(tbl_assignment_submission.find({ student_id: studentId }))
      : [],
  ]);

  const subMap = new Map(submissions.map((s) => [String(s.assignment_id), s]));
  const nowMs = now.getTime();

  const items = assignments.map((a) => {
    const alloc = allocMap.get(String(a._id)) || null;
    const sub = subMap.get(String(a._id)) || null;
    const effectiveDue = new Date(alloc?.deadline_override || a.due_at);
    const remainingSeconds = Math.max(0, Math.ceil((effectiveDue.getTime() - nowMs) / 1000));
    const isOverdue = nowMs > effectiveDue.getTime() && (!sub || sub.status === SUBMISSION_STATUS.DRAFT);

    return {
      ...a,
      effective_due_at: effectiveDue,
      remaining_seconds: remainingSeconds,
      is_overdue: isOverdue,
      submission_status: sub?.status || null,
      marks_obtained: sub?.results_published ? sub.marks_obtained : null,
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

  if ([ASSIGNMENT_STATUS.DRAFT, ASSIGNMENT_STATUS.CLOSED, ASSIGNMENT_STATUS.ARCHIVED].includes(assignment.status)) {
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

  if (Array.isArray(payload.attachments)) {
    for (const file of payload.attachments) {
      validateAttachmentMetadata(file);
    }
  }

  const existing = isModelActive(tbl_assignment_submission, "findOne")
    ? await tbl_assignment_submission.findOne({ assignment_id: assignment._id, student_id: studentId })
    : null;

  const nextAttempt = existing
    ? existing.status === SUBMISSION_STATUS.DRAFT
      ? existing.attempt_number
      : existing.attempt_number + 1
    : 1;

  if (!isDraft && nextAttempt > (assignment.max_attempts || 1)) {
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
    existing.answers = payload.answers || existing.answers;
    existing.text_response = payload.text_response ?? existing.text_response;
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
      student_id: studentId,
      attempt_number: nextAttempt,
      status: finalStatus,
      answers: payload.answers || [],
      text_response: payload.text_response || "",
      coding_submission: codingResult,
      is_late: isLate,
      submitted_at: isDraft ? null : now,
      marks_obtained: autoMarks,
      results_published: autoMarks !== null ? assignment.results_published : false,
    });
  }

  if (!isDraft && isModelActive(tbl_assignment_submission_version, "create")) {
    await tbl_assignment_submission_version.create({
      submission_id: submission._id,
      assignment_id: assignment._id,
      student_id: studentId,
      attempt_number: nextAttempt,
      snapshot: {
        answers: submission.answers,
        text_response: submission.text_response,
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

  let awarded = Number(payload.marks_obtained ?? 0);
  if (Array.isArray(payload.rubric_scores) && payload.rubric_scores.length > 0) {
    awarded = payload.rubric_scores.reduce((s, r) => s + Number(r.marks || 0), 0);
  }
  const latePenalty =
    submission.is_late && assignment.late_penalty_percentage
      ? Number(((awarded * assignment.late_penalty_percentage) / 100).toFixed(2))
      : 0;
  const finalMarks = Math.max(0, Number((awarded - latePenalty).toFixed(2)));
  const decision = payload.decision || "APPROVED";

  const evaluation = await tbl_assignment_evaluation.create({
    assignment_id: assignment._id,
    submission_id: submission._id,
    student_id: submission.student_id,
    evaluator_id: toObjectId(actor.userId, "evaluator_id"),
    rubric_scores: payload.rubric_scores || [],
    total_marks_awarded: awarded,
    late_penalty_applied: latePenalty,
    final_marks: finalMarks,
    decision,
    audit_trail: [{ actor_id: actor.userId, final_marks: finalMarks, decision, at: new Date() }],
  });

  submission.marks_obtained = finalMarks;
  submission.evaluated_by = toObjectId(actor.userId, "evaluator_id");
  submission.status =
    decision === "RESUBMISSION_REQUESTED"
      ? SUBMISSION_STATUS.RESUBMISSION_REQUESTED
      : SUBMISSION_STATUS.EVALUATED;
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

  await sendNotificationSafe({
    userId: submission.student_id,
    title: decision === "RESUBMISSION_REQUESTED" ? "Resubmission Requested" : "Assignment Evaluated",
    message: `Your submission for "${assignment.title}" has been ${decision.toLowerCase()}.`,
    meta: { assignment_id: String(assignment._id), submission_id: String(submission._id) },
  });

  return evaluation;
}

export async function publishAssignmentResults(assignmentId, actor = {}) {
  const instituteId = await resolveManagerInstitute(actor, {});
  const assignment = await tbl_assignment.findById(toObjectId(assignmentId, "assignmentId"));
  assertAssignmentOwnership(assignment, actor, instituteId);

  assignment.results_published = true;
  assignment.status = ASSIGNMENT_STATUS.EVALUATED;
  if (typeof assignment.save === "function") await assignment.save();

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
