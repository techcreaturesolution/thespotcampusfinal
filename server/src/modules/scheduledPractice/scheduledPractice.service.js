import mongoose from "mongoose";
import tbl_practice_schedule, {
  PRACTICE_RECURRENCE_TYPE,
  PRACTICE_REGISTRATION_STATUS,
  PRACTICE_SCHEDULE_STATUS,
  tbl_practice_registration,
  tbl_practice_reminder,
  tbl_practice_session,
} from "./scheduledPractice.model.js";
import MockTest from "../preparation/mocktest/mocktest.model.js";
import Question from "../preparation/question/question.model.js";
import TestAttempt from "../preparation/mocktest/testattempt.model.js";
import tbl_student from "../student/student.model.js";
import tbl_tpo from "../tpo/tpo.model.js";
import tbl_notification from "../notifications/notification.model.js";
import {
  cancelPendingTestNotificationJobs,
  scheduleTestNotificationsForEvent,
} from "../notifications/testSchedulingNotification.service.js";
import { TEST_NOTIFICATION_EVENT_TYPE } from "../notifications/testNotificationJob.model.js";
import { resolveCanonicalTpoInstituteId } from "../../utils/instituteScope.js";
import { toObjectId } from "../exam/aptitude.service.js";

const MANAGER_ROLES = new Set(["Admin", "TPO", "College"]);

function httpError(statusCode, message, code = null) {
  const err = new Error(message);
  err.statusCode = statusCode;
  if (code) err.code = code;
  return err;
}

function isModelActive(model, method = "find") {
  return mongoose.connection.readyState === 1 || model[method] !== mongoose.Model[method];
}

async function resolveQuery(queryResult) {
  if (!queryResult) return [];
  if (typeof queryResult.lean === "function") return await queryResult.lean();
  return await queryResult;
}

async function resolveManagerInstitute(actor = {}, bodyOrQuery = {}) {
  if (!actor || !actor.userId) throw httpError(401, "Authentication required");
  if (!MANAGER_ROLES.has(actor.role)) {
    throw httpError(403, "Only Admin, TPO, or College can manage scheduled practice tests");
  }
  if (actor.role === "Admin") {
    const inst = bodyOrQuery.institute_id || bodyOrQuery.instituteId || actor.instituteId || null;
    return inst ? toObjectId(inst, "institute_id") : null;
  }
  if (actor.role === "TPO") {
    const tpo = isModelActive(tbl_tpo, "findById")
      ? await tbl_tpo.findById(actor.userId)
      : null;
    const tpoInst = tpo ? resolveCanonicalTpoInstituteId(tpo) : actor.instituteId || null;
    if (!tpoInst) throw httpError(403, "TPO institute scope is not configured");
    const reqInst = bodyOrQuery.institute_id || bodyOrQuery.instituteId;
    if (reqInst && String(reqInst) !== String(tpoInst)) {
      throw httpError(403, "Cross-institute schedule access denied");
    }
    return toObjectId(tpoInst, "institute_id");
  }
  const collegeInst = actor.instituteId || actor.collegeId || actor.userId;
  if (!collegeInst) throw httpError(403, "College institute scope is not configured");
  const reqInst = bodyOrQuery.institute_id || bodyOrQuery.instituteId;
  if (reqInst && String(reqInst) !== String(collegeInst)) {
    throw httpError(403, "Cross-institute schedule access denied");
  }
  return toObjectId(collegeInst, "institute_id");
}

function assertScheduleOwnership(schedule, actor, instituteId) {
  if (!schedule || schedule.is_deleted) throw httpError(404, "Practice test schedule not found");
  if (actor.role !== "Admin" && instituteId && schedule.institute_id) {
    if (String(schedule.institute_id) !== String(instituteId)) {
      throw httpError(403, "Cross-institute schedule access denied");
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

function sanitizeQuestionsForStudent(questions = []) {
  return questions.map((q) => {
    const obj = typeof q.toObject === "function" ? q.toObject() : { ...q };
    delete obj.correct_option_index;
    delete obj.explanation;
    if (Array.isArray(obj.options)) {
      obj.options = obj.options.map((opt) => ({
        _id: opt._id,
        text: opt.text,
      }));
    }
    return obj;
  });
}

// ==================== RECURRENCE GENERATION ====================

export function generateRecurrenceOccurrences(schedule) {
  const start = new Date(schedule.start_at);
  const end = new Date(schedule.end_at);
  const windowMs = end.getTime() - start.getTime();
  const rec = schedule.recurrence || {};
  const type = rec.type || PRACTICE_RECURRENCE_TYPE.NONE;

  if (type === PRACTICE_RECURRENCE_TYPE.NONE) {
    return [{ session_number: 1, start_at: start, end_at: end }];
  }

  const seen = new Set();
  const occurrences = [];
  const recEnd = rec.recurrence_end_date
    ? new Date(rec.recurrence_end_date)
    : new Date(start.getTime() + 30 * 86400 * 1000);

  function addOccurrence(sDate) {
    const key = sDate.getTime();
    if (seen.has(key)) return;
    seen.add(key);
    occurrences.push({
      session_number: occurrences.length + 1,
      start_at: new Date(key),
      end_at: new Date(key + windowMs),
    });
  }

  if (type === PRACTICE_RECURRENCE_TYPE.CUSTOM_DATES && Array.isArray(rec.custom_dates)) {
    for (const d of rec.custom_dates) {
      const dt = new Date(d);
      if (Number.isNaN(dt.getTime())) continue;
      dt.setUTCHours(start.getUTCHours(), start.getUTCMinutes(), start.getUTCSeconds(), 0);
      addOccurrence(dt);
      if (occurrences.length >= 90) break;
    }
    return occurrences.sort((a, b) => a.start_at - b.start_at);
  }

  let cursor = new Date(start);
  const weekdaysSet = new Set(Array.isArray(rec.weekdays) ? rec.weekdays.map(Number) : []);

  while (cursor.getTime() <= recEnd.getTime() && occurrences.length < 90) {
    if (type === PRACTICE_RECURRENCE_TYPE.DAILY) {
      addOccurrence(cursor);
      cursor = new Date(cursor.getTime() + 86400 * 1000);
    } else if (type === PRACTICE_RECURRENCE_TYPE.WEEKLY) {
      addOccurrence(cursor);
      cursor = new Date(cursor.getTime() + 7 * 86400 * 1000);
    } else if (type === PRACTICE_RECURRENCE_TYPE.WEEKDAYS) {
      const day = cursor.getUTCDay();
      if (weekdaysSet.size === 0 ? day >= 1 && day <= 5 : weekdaysSet.has(day)) {
        addOccurrence(cursor);
      }
      cursor = new Date(cursor.getTime() + 86400 * 1000);
    } else {
      break;
    }
  }

  return occurrences;
}

// ==================== CONFLICT DETECTION ====================

export async function detectScheduleConflicts(candidate, actor = {}) {
  const instituteId = await resolveManagerInstitute(actor, candidate);
  const start = new Date(candidate.start_at);
  const end = new Date(candidate.end_at);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    throw httpError(400, "Valid start_at and end_at are required");
  }

  const filter = {
    is_deleted: { $ne: true },
    status: {
      $in: [
        PRACTICE_SCHEDULE_STATUS.SCHEDULED,
        PRACTICE_SCHEDULE_STATUS.PUBLISHED,
        PRACTICE_SCHEDULE_STATUS.ONGOING,
      ],
    },
    start_at: { $lt: end },
    end_at: { $gt: start },
  };
  if (instituteId) filter.institute_id = instituteId;
  if (candidate.exclude_schedule_id) {
    filter._id = { $ne: toObjectId(candidate.exclude_schedule_id, "exclude_schedule_id") };
  }

  const overlapping = isModelActive(tbl_practice_schedule, "find")
    ? await resolveQuery(tbl_practice_schedule.find(filter))
    : [];

  return {
    has_conflicts: overlapping.length > 0,
    conflicts: overlapping.map((s) => ({
      schedule_id: String(s._id),
      title: s.title,
      start_at: s.start_at,
      end_at: s.end_at,
    })),
  };
}

// ==================== ADMIN / TPO SCHEDULE MANAGEMENT ====================

export async function createPracticeSchedule(payload = {}, actor = {}) {
  const instituteId = await resolveManagerInstitute(actor, payload);
  const title = String(payload.title || "").trim();
  if (!title) throw httpError(400, "title is required");

  const startAt = new Date(payload.start_at);
  const endAt = new Date(payload.end_at);
  if (Number.isNaN(startAt.getTime()) || Number.isNaN(endAt.getTime())) {
    throw httpError(400, "Valid start_at and end_at are required");
  }
  if (endAt.getTime() <= startAt.getTime()) {
    throw httpError(400, "end_at must be after start_at");
  }

  const durationMinutes = Number(payload.duration_minutes);
  if (!Number.isFinite(durationMinutes) || durationMinutes < 1) {
    throw httpError(400, "duration_minutes must be at least 1");
  }

  if (payload.registration_deadline) {
    const regDl = new Date(payload.registration_deadline);
    if (Number.isNaN(regDl.getTime()) || regDl.getTime() > endAt.getTime()) {
      throw httpError(400, "registration_deadline must be valid and before end_at");
    }
  }

  const schedule = await tbl_practice_schedule.create({
    institute_id: instituteId,
    title,
    description: String(payload.description || "").trim(),
    instructions: String(payload.instructions || "").trim(),
    mock_test_id: payload.mock_test_id ? toObjectId(payload.mock_test_id, "mock_test_id") : null,
    test_series_id: payload.test_series_id
      ? toObjectId(payload.test_series_id, "test_series_id")
      : null,
    test_item_id: payload.test_item_id ? toObjectId(payload.test_item_id, "test_item_id") : null,
    subject_name: String(payload.subject_name || "").trim(),
    topic: String(payload.topic || "").trim(),
    target_department_ids: Array.isArray(payload.target_department_ids)
      ? payload.target_department_ids.map((id) => toObjectId(id, "department_id"))
      : [],
    target_course_ids: Array.isArray(payload.target_course_ids)
      ? payload.target_course_ids.map((id) => toObjectId(id, "course_id"))
      : [],
    target_batches: Array.isArray(payload.target_batches)
      ? payload.target_batches.map(String)
      : [],
    target_student_ids: Array.isArray(payload.target_student_ids)
      ? payload.target_student_ids.map((id) => toObjectId(id, "student_id"))
      : [],
    timezone: String(payload.timezone || "Asia/Kolkata").trim(),
    start_at: startAt,
    end_at: endAt,
    duration_minutes: durationMinutes,
    max_attempts: Math.max(1, Number(payload.max_attempts) || 1),
    allow_late_entry: Boolean(payload.allow_late_entry),
    late_entry_grace_minutes: Math.max(0, Number(payload.late_entry_grace_minutes) || 0),
    result_visibility: payload.result_visibility || "IMMEDIATE",
    registration_required: Boolean(payload.registration_required),
    registration_capacity: payload.registration_capacity
      ? Number(payload.registration_capacity)
      : null,
    registration_deadline: payload.registration_deadline
      ? new Date(payload.registration_deadline)
      : null,
    auto_enroll_eligible: Boolean(payload.auto_enroll_eligible),
    recurrence: payload.recurrence || { type: PRACTICE_RECURRENCE_TYPE.NONE },
    reminder_intervals_minutes: Array.isArray(payload.reminder_intervals_minutes)
      ? payload.reminder_intervals_minutes.map(Number)
      : [1440, 60, 15],
    status: payload.status || PRACTICE_SCHEDULE_STATUS.DRAFT,
    created_by: toObjectId(actor.userId, "actorId"),
    created_by_role: actor.role,
  });

  // Generate individual sessions cleanly
  const occurrences = generateRecurrenceOccurrences(schedule);
  if (isModelActive(tbl_practice_session, "create")) {
    for (const occ of occurrences) {
      await tbl_practice_session
        .create({
          schedule_id: schedule._id,
          institute_id: instituteId,
          session_number: occ.session_number,
          start_at: occ.start_at,
          end_at: occ.end_at,
        })
        .catch(() => {});
    }
  }

  return schedule;
}

export async function updatePracticeSchedule(scheduleId, payload = {}, actor = {}) {
  const instituteId = await resolveManagerInstitute(actor, payload);
  const schedule = await tbl_practice_schedule.findById(toObjectId(scheduleId, "scheduleId"));
  assertScheduleOwnership(schedule, actor, instituteId);

  if (schedule.status === PRACTICE_SCHEDULE_STATUS.COMPLETED) {
    throw httpError(409, "Completed test schedules cannot be modified");
  }

  const editable = [
    "title",
    "description",
    "instructions",
    "subject_name",
    "topic",
    "timezone",
    "duration_minutes",
    "max_attempts",
    "allow_late_entry",
    "late_entry_grace_minutes",
    "result_visibility",
    "registration_required",
    "registration_capacity",
    "auto_enroll_eligible",
  ];
  for (const field of editable) {
    if (payload[field] !== undefined) schedule[field] = payload[field];
  }
  const prevStartAt = schedule.start_at ? new Date(schedule.start_at) : null;
  if (payload.start_at !== undefined) schedule.start_at = new Date(payload.start_at);
  if (payload.end_at !== undefined) schedule.end_at = new Date(payload.end_at);
  if (schedule.end_at.getTime() <= schedule.start_at.getTime()) {
    throw httpError(400, "end_at must be after start_at");
  }

  await schedule.save();

  if (prevStartAt && prevStartAt.getTime() !== schedule.start_at.getTime()) {
    const regs = isModelActive(tbl_practice_registration, "find")
      ? await resolveQuery(
          tbl_practice_registration.find({
            schedule_id: schedule._id,
            status: PRACTICE_REGISTRATION_STATUS.REGISTERED,
          }),
        )
      : [];
    await scheduleTestNotificationsForEvent({
      schedule,
      studentIds: regs.map((r) => r.student_id),
      eventType: TEST_NOTIFICATION_EVENT_TYPE.TEST_RESCHEDULED,
      scheduleVersion: (schedule.schedule_version || 1) + 1,
      oldStartAt: prevStartAt,
      reason: payload.reschedule_reason || "",
    }).catch(() => {});
  }
  return schedule;
}

export async function publishPracticeSchedule(scheduleId, actor = {}) {
  const instituteId = await resolveManagerInstitute(actor, {});
  const schedule = await tbl_practice_schedule.findById(toObjectId(scheduleId, "scheduleId"));
  assertScheduleOwnership(schedule, actor, instituteId);

  if (schedule.status === PRACTICE_SCHEDULE_STATUS.CANCELLED) {
    throw httpError(400, "Cannot publish a cancelled schedule");
  }
  schedule.status = PRACTICE_SCHEDULE_STATUS.PUBLISHED;
  schedule.published_at = new Date();
  await schedule.save();

  if (schedule.auto_enroll_eligible) {
    await bulkRegisterForPracticeSchedule(
      schedule._id,
      {
        department_ids: schedule.target_department_ids,
        course_ids: schedule.target_course_ids,
        batches: schedule.target_batches,
        student_ids: schedule.target_student_ids,
        source: "AUTO",
      },
      actor,
    );
  }
  return schedule;
}

export async function cancelPracticeSchedule(scheduleId, reason = "", actor = {}) {
  const instituteId = await resolveManagerInstitute(actor, {});
  const schedule = await tbl_practice_schedule.findById(toObjectId(scheduleId, "scheduleId"));
  assertScheduleOwnership(schedule, actor, instituteId);

  if (schedule.status === PRACTICE_SCHEDULE_STATUS.COMPLETED) {
    throw httpError(409, "Cannot cancel a completed test schedule");
  }
  schedule.status = PRACTICE_SCHEDULE_STATUS.CANCELLED;
  schedule.cancellation_reason = String(reason || "").trim();
  schedule.cancelled_at = new Date();
  await schedule.save();

  const regs = isModelActive(tbl_practice_registration, "find")
    ? await resolveQuery(
        tbl_practice_registration.find({
          schedule_id: schedule._id,
          status: PRACTICE_REGISTRATION_STATUS.REGISTERED,
        }),
      )
    : [];
  for (const r of regs) {
    await sendNotificationSafe({
      userId: r.student_id,
      title: "Scheduled Practice Test Cancelled",
      message: `"${schedule.title}" has been cancelled. ${schedule.cancellation_reason}`.trim(),
      meta: { schedule_id: String(schedule._id) },
    });
  }
  await cancelPendingTestNotificationJobs(schedule._id).catch(() => {});
  return schedule;
}

export async function duplicatePracticeSchedule(scheduleId, actor = {}) {
  const instituteId = await resolveManagerInstitute(actor, {});
  const source = await tbl_practice_schedule.findById(toObjectId(scheduleId, "scheduleId"));
  assertScheduleOwnership(source, actor, instituteId);

  return createPracticeSchedule(
    {
      institute_id: source.institute_id,
      title: `${source.title} (Copy)`,
      description: source.description,
      instructions: source.instructions,
      mock_test_id: source.mock_test_id,
      test_series_id: source.test_series_id,
      test_item_id: source.test_item_id,
      subject_name: source.subject_name,
      topic: source.topic,
      target_department_ids: source.target_department_ids,
      target_course_ids: source.target_course_ids,
      target_batches: source.target_batches,
      timezone: source.timezone,
      start_at: source.start_at,
      end_at: source.end_at,
      duration_minutes: source.duration_minutes,
      max_attempts: source.max_attempts,
      allow_late_entry: source.allow_late_entry,
      late_entry_grace_minutes: source.late_entry_grace_minutes,
      result_visibility: source.result_visibility,
      registration_required: source.registration_required,
      registration_capacity: source.registration_capacity,
      recurrence: source.recurrence,
      status: PRACTICE_SCHEDULE_STATUS.DRAFT,
    },
    actor,
  );
}

export async function listPracticeSchedules(query = {}, actor = {}) {
  const instituteId = await resolveManagerInstitute(actor, query);
  const filter = { is_deleted: { $ne: true } };
  if (instituteId) filter.institute_id = instituteId;
  if (query.status) filter.status = String(query.status).toUpperCase();
  if (query.search) {
    filter.title = { $regex: String(query.search).trim(), $options: "i" };
  }
  if (query.start_date || query.end_date) {
    filter.start_at = {};
    if (query.start_date) filter.start_at.$gte = new Date(query.start_date);
    if (query.end_date) filter.start_at.$lte = new Date(query.end_date);
  }

  const schedules = await resolveQuery(tbl_practice_schedule.find(filter));
  return { schedules, total: schedules.length };
}

export async function getScheduleCalendar(query = {}, actor = {}) {
  const { schedules } = await listPracticeSchedules(query, actor);
  const events = schedules.map((s) => ({
    schedule_id: String(s._id),
    title: s.title,
    start_at: s.start_at,
    end_at: s.end_at,
    timezone: s.timezone,
    status: s.status,
    duration_minutes: s.duration_minutes,
  }));
  return { events };
}

// ==================== REGISTRATION ====================

function isStudentTargeted(student, schedule) {
  if (
    Array.isArray(schedule.target_student_ids) &&
    schedule.target_student_ids.length > 0 &&
    !schedule.target_student_ids.map(String).includes(String(student._id))
  ) {
    return false;
  }
  if (
    Array.isArray(schedule.target_department_ids) &&
    schedule.target_department_ids.length > 0 &&
    (!student.branch_id ||
      !schedule.target_department_ids.map(String).includes(String(student.branch_id)))
  ) {
    return false;
  }
  if (
    Array.isArray(schedule.target_course_ids) &&
    schedule.target_course_ids.length > 0 &&
    (!student.degree_id ||
      !schedule.target_course_ids.map(String).includes(String(student.degree_id)))
  ) {
    return false;
  }
  if (
    Array.isArray(schedule.target_batches) &&
    schedule.target_batches.length > 0 &&
    (!student.academic_batch ||
      !schedule.target_batches.map(String).includes(String(student.academic_batch)))
  ) {
    return false;
  }
  return true;
}

export async function registerForPracticeSchedule(scheduleId, studentIdParam = null, actor = {}) {
  const isSelf = actor.role === "Student";
  const targetStudentId = isSelf
    ? toObjectId(actor.userId, "student_id")
    : toObjectId(studentIdParam, "student_id");

  const schedule = await tbl_practice_schedule.findById(toObjectId(scheduleId, "scheduleId"));
  if (!schedule || schedule.is_deleted) throw httpError(404, "Practice test schedule not found");
  if (schedule.status === PRACTICE_SCHEDULE_STATUS.CANCELLED) {
    throw httpError(400, "Cannot register for a cancelled schedule");
  }
  if (isSelf && ![PRACTICE_SCHEDULE_STATUS.PUBLISHED, PRACTICE_SCHEDULE_STATUS.ONGOING].includes(schedule.status)) {
    throw httpError(400, "Schedule is not open for registration");
  }
  if (
    isSelf &&
    schedule.registration_deadline &&
    Date.now() > new Date(schedule.registration_deadline).getTime()
  ) {
    throw httpError(400, "Registration deadline has passed");
  }

  const existing = await tbl_practice_registration.findOne({
    schedule_id: schedule._id,
    student_id: targetStudentId,
  });
  if (existing && existing.status !== PRACTICE_REGISTRATION_STATUS.CANCELLED) {
    throw httpError(409, "Student is already registered for this schedule", "DUPLICATE_REGISTRATION");
  }

  if (schedule.registration_capacity && isModelActive(tbl_practice_registration, "countDocuments")) {
    const activeCount = await tbl_practice_registration.countDocuments({
      schedule_id: schedule._id,
      status: { $ne: PRACTICE_REGISTRATION_STATUS.CANCELLED },
    });
    if (activeCount >= schedule.registration_capacity) {
      throw httpError(409, "Registration capacity reached");
    }
  }

  const student = isModelActive(tbl_student, "findById")
    ? await tbl_student.findById(targetStudentId)
    : null;
  if (student && !isStudentTargeted(student, schedule)) {
    throw httpError(403, "Student is not eligible for this scheduled practice test");
  }

  const registration = existing
    ? Object.assign(existing, {
        status: PRACTICE_REGISTRATION_STATUS.REGISTERED,
        cancelled_at: null,
        registered_at: new Date(),
      })
    : await tbl_practice_registration.create({
        schedule_id: schedule._id,
        institute_id: schedule.institute_id,
        student_id: targetStudentId,
        source: isSelf ? "SELF" : actor.role === "TPO" ? "TPO" : "ADMIN",
        status: PRACTICE_REGISTRATION_STATUS.REGISTERED,
      });
  if (existing && typeof existing.save === "function") await existing.save();

  await sendNotificationSafe({
    userId: targetStudentId,
    title: "Practice Test Registration Confirmed",
    message: `You are registered for "${schedule.title}".`,
    meta: { schedule_id: String(schedule._id) },
  });

  return registration;
}

export async function cancelPracticeRegistration(scheduleId, actor = {}) {
  if (!actor || !actor.userId) throw httpError(401, "Authentication required");
  const studentId = toObjectId(actor.userId, "student_id");
  const reg = await tbl_practice_registration.findOne({
    schedule_id: toObjectId(scheduleId, "scheduleId"),
    student_id: studentId,
  });
  if (!reg) throw httpError(404, "Registration not found");
  reg.status = PRACTICE_REGISTRATION_STATUS.CANCELLED;
  reg.cancelled_at = new Date();
  await reg.save();
  return reg;
}

export async function bulkRegisterForPracticeSchedule(scheduleId, payload = {}, actor = {}) {
  const instituteId = await resolveManagerInstitute(actor, payload);
  const schedule = await tbl_practice_schedule.findById(toObjectId(scheduleId, "scheduleId"));
  assertScheduleOwnership(schedule, actor, instituteId);

  const stuFilter = {};
  if (instituteId) stuFilter.institute_id = instituteId;
  if (Array.isArray(payload.student_ids) && payload.student_ids.length > 0) {
    stuFilter._id = { $in: payload.student_ids.map((id) => toObjectId(id, "student_id")) };
  }
  if (Array.isArray(payload.department_ids) && payload.department_ids.length > 0) {
    stuFilter.branch_id = { $in: payload.department_ids };
  }

  const students = isModelActive(tbl_student, "find")
    ? await resolveQuery(tbl_student.find(stuFilter))
    : [];

  let registeredCount = 0;
  for (const stu of students) {
    if (!isStudentTargeted(stu, schedule)) continue;
    const existing = await tbl_practice_registration.findOne({
      schedule_id: schedule._id,
      student_id: stu._id,
    });
    if (existing && existing.status !== PRACTICE_REGISTRATION_STATUS.CANCELLED) continue;
    await tbl_practice_registration.create({
      schedule_id: schedule._id,
      institute_id: schedule.institute_id,
      student_id: stu._id,
      source: payload.source || "BULK",
      status: PRACTICE_REGISTRATION_STATUS.REGISTERED,
    });
    registeredCount += 1;
  }
  return { registeredCount };
}

// ==================== SERVER-SIDE ACCESS CONTROL & EXECUTION ====================

export function checkScheduleAvailability(schedule, now = new Date()) {
  if (!schedule || schedule.is_deleted) {
    return { allowed: false, code: "NOT_FOUND", reason: "Schedule not found" };
  }
  if (schedule.status === PRACTICE_SCHEDULE_STATUS.CANCELLED) {
    return { allowed: false, code: "CANCELLED", reason: "This scheduled test has been cancelled" };
  }
  if (schedule.status === PRACTICE_SCHEDULE_STATUS.DRAFT) {
    return { allowed: false, code: "NOT_PUBLISHED", reason: "This scheduled test is not published yet" };
  }

  const nowMs = now.getTime();
  const startMs = new Date(schedule.start_at).getTime();
  const endMs = new Date(schedule.end_at).getTime();
  const graceMs = schedule.allow_late_entry
    ? Math.max(0, Number(schedule.late_entry_grace_minutes || 0)) * 60 * 1000
    : 0;

  if (nowMs < startMs) {
    return {
      allowed: false,
      code: "TOO_EARLY",
      reason: "Test window has not started yet",
      starts_in_seconds: Math.ceil((startMs - nowMs) / 1000),
    };
  }
  if (nowMs > endMs + graceMs) {
    return {
      allowed: false,
      code: "WINDOW_EXPIRED",
      reason: "Test availability window has closed",
    };
  }
  return { allowed: true, code: "AVAILABLE", reason: "" };
}

export async function startScheduledPracticeTest(scheduleId, actor = {}, now = new Date()) {
  if (!actor || !actor.userId) throw httpError(401, "Authentication required");
  const studentId = toObjectId(actor.userId, "student_id");
  const schedule = await tbl_practice_schedule.findById(toObjectId(scheduleId, "scheduleId"));
  if (!schedule || schedule.is_deleted) throw httpError(404, "Scheduled practice test not found");

  const avail = checkScheduleAvailability(schedule, now);
  if (!avail.allowed) {
    throw httpError(403, avail.reason, avail.code);
  }

  if (schedule.registration_required) {
    const reg = await tbl_practice_registration.findOne({
      schedule_id: schedule._id,
      student_id: studentId,
    });
    if (!reg || reg.status === PRACTICE_REGISTRATION_STATUS.CANCELLED) {
      throw httpError(403, "Registration is required before starting this test", "REGISTRATION_REQUIRED");
    }
  }

  if (!schedule.mock_test_id) {
    throw httpError(400, "No mock test linked to this schedule");
  }
  const mockTest = await MockTest.findById(schedule.mock_test_id);
  if (!mockTest) throw httpError(404, "Linked mock test not found");

  const existingInProgress = await TestAttempt.findOne({
    student_id: studentId,
    mock_test_id: mockTest._id,
    status: "in_progress",
  });
  const durationMinutes = schedule.duration_minutes || mockTest.duration_minutes || 30;

  if (existingInProgress) {
    const questionIds = existingInProgress.answers.map((a) => a.question_id);
    const questions = await Question.find({ _id: { $in: questionIds } });
    const elapsedMs = now.getTime() - new Date(existingInProgress.started_at).getTime();
    const remaining_seconds = Math.max(
      0,
      Math.ceil((durationMinutes * 60 * 1000 - elapsedMs) / 1000),
    );
    return {
      attempt: existingInProgress,
      questions: sanitizeQuestionsForStudent(questions),
      resumed: true,
      remaining_seconds,
    };
  }

  const completedAttempts = isModelActive(TestAttempt, "find")
    ? await resolveQuery(
        TestAttempt.find({
          student_id: studentId,
          mock_test_id: mockTest._id,
          status: "completed",
        }),
      )
    : [];
  if (completedAttempts.length >= (schedule.max_attempts || 1)) {
    throw httpError(403, "Maximum attempts reached for this scheduled test", "MAX_ATTEMPTS_REACHED");
  }

  let questions;
  if (mockTest.questions && mockTest.questions.length > 0) {
    questions = await Question.find({ _id: { $in: mockTest.questions } });
  } else {
    const filter = { is_active: true };
    if (mockTest.subject_id) filter.subject_id = mockTest.subject_id;
    questions = await Question.aggregate([
      { $match: filter },
      { $sample: { size: mockTest.total_questions } },
    ]);
  }

  const attempt = await TestAttempt.create({
    student_id: studentId,
    test_type: "mock_test",
    mock_test_id: mockTest._id,
    subject_id: mockTest.subject_id || null,
    total_questions: questions.length,
    max_score: questions.length * (mockTest.marks_per_question || 1),
    answers: questions.map((q) => ({ question_id: q._id, selected_option: -1 })),
  });

  return {
    attempt,
    questions: sanitizeQuestionsForStudent(questions),
    resumed: false,
    remaining_seconds: durationMinutes * 60,
  };
}

// ==================== REMINDERS, STUDENT DASHBOARD & ANALYTICS ====================

export async function dispatchDueReminders(scheduleId, actor = {}, now = new Date()) {
  const instituteId = await resolveManagerInstitute(actor, {});
  const schedule = await tbl_practice_schedule.findById(toObjectId(scheduleId, "scheduleId"));
  assertScheduleOwnership(schedule, actor, instituteId);

  const minutesUntilStart = Math.round(
    (new Date(schedule.start_at).getTime() - now.getTime()) / 60000,
  );
  const dueIntervals = (schedule.reminder_intervals_minutes || [1440, 60, 15]).filter(
    (iv) => minutesUntilStart >= 0 && minutesUntilStart <= iv,
  );
  if (dueIntervals.length === 0) return { sentCount: 0 };

  const regs = await resolveQuery(
    tbl_practice_registration.find({
      schedule_id: schedule._id,
      status: PRACTICE_REGISTRATION_STATUS.REGISTERED,
    }),
  );

  let sentCount = 0;
  for (const r of regs) {
    for (const iv of dueIntervals) {
      const already = await tbl_practice_reminder.findOne({
        schedule_id: schedule._id,
        session_id: null,
        student_id: r.student_id,
        interval_minutes: iv,
      });
      if (already) continue;
      await tbl_practice_reminder.create({
        schedule_id: schedule._id,
        session_id: null,
        student_id: r.student_id,
        interval_minutes: iv,
      });
      await sendNotificationSafe({
        userId: r.student_id,
        title: `Practice Test Reminder (${iv} min)`,
        message: `"${schedule.title}" starts in ~${minutesUntilStart} minutes.`,
        meta: { schedule_id: String(schedule._id), interval_minutes: iv },
      });
      sentCount += 1;
    }
  }
  return { sentCount };
}

export async function getStudentScheduledDashboard(query = {}, actor = {}, now = new Date()) {
  if (!actor || !actor.userId) throw httpError(401, "Authentication required");
  const studentId = toObjectId(actor.userId, "student_id");

  const filter = {
    is_deleted: { $ne: true },
    status: {
      $in: [
        PRACTICE_SCHEDULE_STATUS.PUBLISHED,
        PRACTICE_SCHEDULE_STATUS.ONGOING,
        PRACTICE_SCHEDULE_STATUS.COMPLETED,
        PRACTICE_SCHEDULE_STATUS.CANCELLED,
      ],
    },
  };
  if (query.search) {
    filter.title = { $regex: String(query.search).trim(), $options: "i" };
  }

  const [schedules, registrations, attempts] = await Promise.all([
    resolveQuery(tbl_practice_schedule.find(filter)),
    isModelActive(tbl_practice_registration, "find")
      ? resolveQuery(tbl_practice_registration.find({ student_id: studentId }))
      : [],
    isModelActive(TestAttempt, "find")
      ? resolveQuery(TestAttempt.find({ student_id: studentId }))
      : [],
  ]);

  const regMap = new Map(registrations.map((r) => [String(r.schedule_id), r]));
  const nowMs = now.getTime();
  const todayStr = now.toISOString().slice(0, 10);

  const items = schedules.map((s) => {
    const reg = regMap.get(String(s._id)) || null;
    const isRegistered = Boolean(reg && reg.status !== PRACTICE_REGISTRATION_STATUS.CANCELLED);
    const matchingAttempts = s.mock_test_id
      ? attempts.filter((a) => String(a.mock_test_id) === String(s.mock_test_id))
      : [];
    const completedAttempts = matchingAttempts.filter((a) => a.status === "completed");
    const startMs = new Date(s.start_at).getTime();
    const endMs = new Date(s.end_at).getTime();
    const isCancelled = s.status === PRACTICE_SCHEDULE_STATUS.CANCELLED;
    const isOngoing = !isCancelled && nowMs >= startMs && nowMs <= endMs;
    const isUpcoming = !isCancelled && nowMs < startMs;
    const isToday = new Date(s.start_at).toISOString().slice(0, 10) === todayStr;
    const isCompleted = completedAttempts.length > 0;
    const isMissed = !isCancelled && nowMs > endMs && !isCompleted && isRegistered;

    return {
      ...s,
      is_registered: isRegistered,
      registration: reg,
      attempts_used: completedAttempts.length,
      starts_in_seconds: isUpcoming ? Math.ceil((startMs - nowMs) / 1000) : 0,
      is_ongoing: isOngoing,
      is_upcoming: isUpcoming,
      is_today: isToday,
      is_completed: isCompleted,
      is_missed: isMissed,
      is_cancelled: isCancelled,
    };
  });

  return {
    upcoming: items.filter((i) => i.is_upcoming),
    today: items.filter((i) => i.is_today && !i.is_cancelled),
    ongoing: items.filter((i) => i.is_ongoing),
    registered: items.filter((i) => i.is_registered),
    completed: items.filter((i) => i.is_completed),
    missed: items.filter((i) => i.is_missed),
    cancelled: items.filter((i) => i.is_cancelled),
  };
}

export async function getScheduleAnalytics(scheduleId, actor = {}) {
  const instituteId = await resolveManagerInstitute(actor, {});
  const schedule = await tbl_practice_schedule.findById(toObjectId(scheduleId, "scheduleId"));
  assertScheduleOwnership(schedule, actor, instituteId);

  const regs = isModelActive(tbl_practice_registration, "find")
    ? await resolveQuery(
        tbl_practice_registration.find({
          schedule_id: schedule._id,
          status: { $ne: PRACTICE_REGISTRATION_STATUS.CANCELLED },
        }),
      )
    : [];
  const studentIds = regs.map((r) => r.student_id);
  const attempts =
    schedule.mock_test_id && studentIds.length > 0 && isModelActive(TestAttempt, "find")
      ? await resolveQuery(
          TestAttempt.find({
            student_id: { $in: studentIds },
            mock_test_id: schedule.mock_test_id,
            status: "completed",
          }),
        )
      : [];

  const attemptedSet = new Set(attempts.map((a) => String(a.student_id)));
  const totalRegistered = regs.length;
  const studentsCompleted = attemptedSet.size;
  const scores = attempts.map((a) => Number(a.score || 0));

  return {
    schedule_id: String(schedule._id),
    title: schedule.title,
    total_registered: totalRegistered,
    students_attempted: studentsCompleted,
    students_completed: studentsCompleted,
    students_missed: Math.max(0, totalRegistered - studentsCompleted),
    participation_percentage:
      totalRegistered > 0
        ? Number(((studentsCompleted / totalRegistered) * 100).toFixed(2))
        : 0,
    average_score:
      scores.length > 0
        ? Number((scores.reduce((s, v) => s + v, 0) / scores.length).toFixed(2))
        : null,
  };
}
