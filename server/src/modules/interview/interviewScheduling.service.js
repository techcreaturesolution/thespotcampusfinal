import tbl_exam from "../exam/exam.model.js";
import tbl_interview from "./interview.model.js";
import tbl_application from "../application/application.model.js";
import tbl_evaluator_assignment from "./evaluatorAssignment.model.js";
import { dispatchApplicationNotification } from "../notifications/notification.service.js";
import {
  CANDIDATE_CONFIRMATION_STATUS,
  EVALUATOR_ASSIGNMENT_SCOPE,
  EVALUATOR_ASSIGNMENT_STATUS,
  INTERVIEW_FORMAT,
  INTERVIEW_SCHEDULING_TYPE,
  INTERVIEW_STATUS,
  SCHEDULING_STRATEGY,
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
  writeAptitudeAudit,
} from "../exam/aptitude.service.js";
import { verifyEvaluatorEligibility } from "./evaluatorAssignment.service.js";

function parseTimeToMinutes(hhmm = "10:00") {
  const [h, m] = String(hhmm).split(":").map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m) || h < 0 || h > 23 || m < 0 || m > 59) {
    throw new BadRequestError(`Invalid time format '${hhmm}'. Expected HH:MM`);
  }
  return h * 60 + m;
}

function intervalsOverlap(startA, durA, startB, durB) {
  const sA = new Date(startA).getTime();
  const eA = sA + Number(durA || 30) * 60 * 1000;
  const sB = new Date(startB).getTime();
  const eB = sB + Number(durB || 30) * 60 * 1000;
  return sA < eB && sB < eA;
}

export function generateAvailableSlots({
  date,
  duration_minutes = 30,
  buffer_minutes = 10,
  working_hours_start = "10:00",
  working_hours_end = "18:00",
  break_start = "13:00",
  break_end = "14:00",
  existing_sessions = [],
  timezone_offset_minutes = 330, // Asia/Kolkata (+05:30) default
}) {
  const dur = Number(duration_minutes);
  const buf = Number(buffer_minutes);
  if (!Number.isFinite(dur) || dur <= 0) throw new BadRequestError("duration_minutes must be > 0");
  if (!Number.isFinite(buf) || buf < 0) throw new BadRequestError("buffer_minutes cannot be negative");

  const startMin = parseTimeToMinutes(working_hours_start);
  const endMin = parseTimeToMinutes(working_hours_end);
  if (endMin <= startMin) throw new BadRequestError("working_hours_end must be after working_hours_start");

  const breakStartMin = break_start ? parseTimeToMinutes(break_start) : null;
  const breakEndMin = break_end ? parseTimeToMinutes(break_end) : null;

  const baseDate = new Date(`${String(date).slice(0, 10)}T00:00:00.000Z`);
  if (Number.isNaN(baseDate.getTime())) throw new BadRequestError("Invalid date format (YYYY-MM-DD)");

  const slots = [];
  for (let cursor = startMin; cursor + dur <= endMin; cursor += dur + buf) {
    const slotEndMin = cursor + dur;
    // Skip break window overlap
    if (
      breakStartMin !== null &&
      breakEndMin !== null &&
      cursor < breakEndMin &&
      breakStartMin < slotEndMin
    ) {
      continue;
    }

    const utcStartMs = baseDate.getTime() + (cursor - timezone_offset_minutes) * 60 * 1000;
    const slotStart = new Date(utcStartMs);
    const slotEnd = new Date(utcStartMs + dur * 60 * 1000);

    const hasConflict = (existing_sessions || []).some((s) =>
      intervalsOverlap(
        slotStart,
        dur + buf,
        s.scheduled_at,
        Number(s.duration_minutes || 30) + Number(s.buffer_minutes || 0),
      ),
    );
    if (!hasConflict) {
      slots.push({
        start_at: slotStart,
        end_at: slotEnd,
        duration_minutes: dur,
      });
    }
  }
  return slots;
}

export async function detectUnifiedSchedulingConflicts({
  examId,
  studentId,
  interviewerIds = [],
  venue = "",
  interviewFormat = INTERVIEW_FORMAT.ONLINE,
  scheduledAt,
  durationMinutes = 30,
  bufferMinutes = 10,
  excludeSessionId = null,
}) {
  const existing = await tbl_interview
    .find({
      session_lifecycle: { $nin: ["CANCELLED"] },
      status: { $ne: INTERVIEW_STATUS.CANCELLED },
    })
    .lean();

  const effectiveDur = Number(durationMinutes) + Number(bufferMinutes);

  for (const s of existing || []) {
    if (excludeSessionId && String(s._id) === String(excludeSessionId)) continue;

    if (
      !excludeSessionId &&
      examId &&
      String(s.exam_id) === String(examId) &&
      String(s.student_id) === String(studentId)
    ) {
      throw new ConflictError("Candidate already has an active interview schedule for this stage");
    }

    if (!s.scheduled_at) continue;
    const sEffectiveDur = Number(s.duration_minutes || 30) + Number(s.buffer_minutes || 0);
    if (!intervalsOverlap(scheduledAt, effectiveDur, s.scheduled_at, sEffectiveDur)) {
      continue;
    }

    if (String(s.student_id) === String(studentId)) {
      throw new ConflictError("Candidate has an overlapping interview scheduled in this time slot");
    }

    const bookedInterviewers = new Set((s.interviewers || []).map((i) => String(i.user_id)));
    for (const intId of interviewerIds) {
      if (bookedInterviewers.has(String(intId))) {
        throw new ConflictError("Evaluator/Interviewer is already booked during this time slot");
      }
    }

    if (
      interviewFormat !== INTERVIEW_FORMAT.ONLINE &&
      venue &&
      s.venue &&
      String(s.venue).trim().toLowerCase() === String(venue).trim().toLowerCase()
    ) {
      throw new ConflictError(`Venue '${venue}' is already booked during this time slot`);
    }
  }
}

export async function createInterviewSchedule(examId, payload = {}, actor) {
  const exam = await tbl_exam.findById(toObjectId(examId, "examId")).lean();
  if (!exam) throw new NotFoundError("Recruitment interview stage not found");
  authorizeAptitudeManager(exam, actor);

  // Idempotency check for retry safety
  if (payload.idempotency_key) {
    const existingByKey = await tbl_interview.findOne({ idempotency_key: String(payload.idempotency_key) }).lean();
    if (existingByKey) {
      return { idempotent_replay: true, session: existingByKey };
    }
  }

  const studentId = toObjectId(payload.student_id, "student_id");
  const applicationId = payload.application_id ? toObjectId(payload.application_id, "application_id") : null;

  if (applicationId) {
    const app = await tbl_application.findById(applicationId).lean();
    if (!app) throw new NotFoundError("Application not found");
    if (String(app.student_id) !== String(studentId)) throw new BadRequestError("Application does not belong to student");
    if (exam.placement_drive_id && app.placement_drive_id && String(app.placement_drive_id) !== String(exam.placement_drive_id)) {
      throw new BadRequestError("Application does not belong to this placement drive");
    }
    if (
      ["Withdrawn", "Rejected", "WITHDRAWN", "REJECTED"].includes(app.application_status) ||
      app.round_status === "eliminated" ||
      app.eligibility_status === "ineligible"
    ) {
      throw new UnauthorizedError("Candidate is not eligible for scheduling");
    }
  }

  const schedCfg = exam.scheduling_config || {};
  const scheduledAt = new Date(payload.scheduled_at);
  if (Number.isNaN(scheduledAt.getTime())) throw new BadRequestError("Valid scheduled_at timestamp is required");

  const minNoticeMs = Number(schedCfg.min_notice_hours ?? 0) * 3600 * 1000;
  if (scheduledAt.getTime() < Date.now() + minNoticeMs - 60000) {
    throw new BadRequestError("Scheduled time violates minimum notice period / cannot be in the past");
  }

  const maxHorizonMs = Number(schedCfg.max_horizon_days ?? 30) * 86400 * 1000;
  if (scheduledAt.getTime() > Date.now() + maxHorizonMs) {
    throw new BadRequestError("Scheduled time exceeds maximum scheduling horizon");
  }

  const durationMinutes = Number(payload.duration_minutes ?? schedCfg.duration_minutes ?? exam.timeLimit ?? 30);
  const bufferMinutes = Number(payload.buffer_minutes ?? schedCfg.buffer_minutes ?? 10);
  const format = String(payload.interview_format || INTERVIEW_FORMAT.ONLINE).toLowerCase();
  const venue = String(payload.venue || "").trim();

  const rawInterviewers = Array.isArray(payload.interviewers) ? payload.interviewers : [];
  const verifiedInterviewers = [];
  for (let i = 0; i < rawInterviewers.length; i += 1) {
    const evId = rawInterviewers[i]?.user_id || rawInterviewers[i];
    const user = await verifyEvaluatorEligibility(evId, exam);
    if (String(user._id) === String(studentId)) {
      throw new BadRequestError("Evaluator cannot be scheduled to interview themselves");
    }
    verifiedInterviewers.push({
      user_id: user._id,
      role: user.role,
      is_primary: rawInterviewers[i]?.is_primary !== undefined ? Boolean(rawInterviewers[i].is_primary) : i === 0,
      weight: Number(rawInterviewers[i]?.weight ?? 1),
    });
  }

  const schedulingType =
    payload.scheduling_type ||
    (verifiedInterviewers.length > 1
      ? INTERVIEW_SCHEDULING_TYPE.PANEL_INTERVIEW
      : INTERVIEW_SCHEDULING_TYPE.INDIVIDUAL_INTERVIEW);

  await detectUnifiedSchedulingConflicts({
    examId: exam._id,
    studentId,
    interviewerIds: verifiedInterviewers.map((i) => i.user_id),
    venue,
    interviewFormat: format,
    scheduledAt,
    durationMinutes,
    bufferMinutes,
  });

  const session = await tbl_interview.create({
    institute_id: exam.institute_id || null,
    placement_drive_id: exam.placement_drive_id || null,
    application_id: applicationId,
    stage_id: exam.stage_id || null,
    exam_id: exam._id,
    job_id: exam.job_id || null,
    round_id: exam.round_id || null,
    student_id: studentId,
    company_id: exam.company_id || null,
    scheduled_by_user_id: actor.userId ? toObjectId(actor.userId, "actorId") : null,
    scheduling_type: schedulingType,
    interview_format: format,
    interview_mode: format === INTERVIEW_FORMAT.OFFLINE ? "in_person" : "video_conference",
    scheduled_at: scheduledAt,
    duration_minutes: durationMinutes,
    buffer_minutes: bufferMinutes,
    venue,
    meeting_link: String(payload.meeting_link || "").trim(),
    meeting_platform: String(payload.meeting_platform || "").trim(),
    joining_instructions: String(payload.joining_instructions || "").trim(),
    timezone: payload.timezone || schedCfg.timezone || "Asia/Kolkata",
    interviewers: verifiedInterviewers,
    session_lifecycle: "SCHEDULED",
    status: INTERVIEW_STATUS.SCHEDULED,
    candidate_confirmation_status: schedCfg.require_candidate_confirmation
      ? CANDIDATE_CONFIRMATION_STATUS.PENDING_CONFIRMATION
      : CANDIDATE_CONFIRMATION_STATUS.CONFIRMED,
    idempotency_key: payload.idempotency_key ? String(payload.idempotency_key) : undefined,
    calendar_sync_status: "SYNCED",
    schedule_history: [
      {
        scheduled_at: scheduledAt,
        duration_minutes: durationMinutes,
        venue,
        meeting_link: String(payload.meeting_link || "").trim(),
        changed_by: actor.userId ? toObjectId(actor.userId, "actorId") : null,
        reason: "Initial schedule",
        status: "CURRENT",
      },
    ],
  });

  // Mirror into S7-08 EvaluatorAssignment
  try {
    for (const ev of verifiedInterviewers) {
      await tbl_evaluator_assignment.create({
        institute_id: exam.institute_id || null,
        placement_drive_id: exam.placement_drive_id || null,
        stage_id: exam.stage_id || null,
        exam_id: exam._id,
        application_id: applicationId,
        student_id: studentId,
        session_id: session._id,
        evaluator_id: ev.user_id,
        evaluator_role: ev.role,
        is_primary: ev.is_primary,
        assignment_scope: EVALUATOR_ASSIGNMENT_SCOPE.INTERVIEW_SESSION,
        assignment_status: EVALUATOR_ASSIGNMENT_STATUS.ASSIGNED,
        target_key: `SESSION:${session._id}`,
        scheduled_at: scheduledAt,
        duration_minutes: durationMinutes,
        assigned_by: actor.userId ? toObjectId(actor.userId, "actorId") : null,
      });
    }
  } catch {
    // Non-fatal mirror if assignment already exists
  }

  try {
    if (applicationId && typeof dispatchApplicationNotification === "function") {
      await dispatchApplicationNotification({
        eventType: "APPLICATION_STAGE_CHANGED",
        studentId,
        applicationId,
        driveId: exam.placement_drive_id || null,
        instituteId: exam.institute_id || null,
        title: `Interview Scheduled: ${exam.title}`,
        message: `Scheduled at ${scheduledAt.toISOString()}`,
      });
    }
  } catch {
    // Non-fatal notification
  }

  await writeAptitudeAudit({
    actor,
    targetId: session._id,
    targetModel: "tbl_interview",
    instituteId: exam.institute_id,
    action: "INTERVIEW_SCHEDULE_CREATED",
    metadata: { student_id: String(studentId), scheduled_at: scheduledAt, scheduling_type: schedulingType },
  });

  return { idempotent_replay: false, session };
}

export async function autoScheduleInterviews(
  examId,
  {
    date,
    candidates = [],
    evaluator_ids = [],
    strategy = SCHEDULING_STRATEGY.ROUND_ROBIN,
    interview_format = INTERVIEW_FORMAT.ONLINE,
    venue = "",
  } = {},
  actor,
) {
  const exam = await tbl_exam.findById(toObjectId(examId, "examId")).lean();
  if (!exam) throw new NotFoundError("Recruitment interview stage not found");
  authorizeAptitudeManager(exam, actor);

  if (!Array.isArray(candidates) || candidates.length === 0) {
    throw new BadRequestError("candidates array is required");
  }
  if (!Array.isArray(evaluator_ids) || evaluator_ids.length === 0) {
    throw new BadRequestError("evaluator_ids array is required");
  }

  const schedCfg = exam.scheduling_config || {};
  const existing = await tbl_interview
    .find({ session_lifecycle: { $nin: ["CANCELLED"] }, status: { $ne: INTERVIEW_STATUS.CANCELLED } })
    .lean();

  const slots = generateAvailableSlots({
    date,
    duration_minutes: schedCfg.duration_minutes ?? exam.timeLimit ?? 30,
    buffer_minutes: schedCfg.buffer_minutes ?? 10,
    working_hours_start: schedCfg.working_hours_start || "10:00",
    working_hours_end: schedCfg.working_hours_end || "18:00",
    break_start: schedCfg.break_start || "13:00",
    break_end: schedCfg.break_end || "14:00",
    existing_sessions: [],
  });

  const scheduled = [];
  const failed = [];
  const evaluatorLoad = new Map(evaluator_ids.map((id) => [String(id), 0]));

  for (let i = 0; i < candidates.length; i += 1) {
    const cand = candidates[i];
    const chosenSlot = slots[Math.floor(i / evaluator_ids.length)];
    if (!chosenSlot) {
      failed.push({ student_id: cand.student_id, reason: "No available slot remaining for date" });
      continue;
    }

    let chosenEvalId;
    if (String(strategy).toUpperCase() === SCHEDULING_STRATEGY.LOAD_BALANCED) {
      chosenEvalId = [...evaluatorLoad.entries()].sort((a, b) => a[1] - b[1])[0][0];
    } else {
      chosenEvalId = String(evaluator_ids[i % evaluator_ids.length]);
    }
    evaluatorLoad.set(chosenEvalId, (evaluatorLoad.get(chosenEvalId) || 0) + 1);

    try {
      const res = await createInterviewSchedule(
        examId,
        {
          student_id: cand.student_id,
          application_id: cand.application_id,
          scheduled_at: chosenSlot.start_at,
          duration_minutes: chosenSlot.duration_minutes,
          interview_format,
          venue,
          interviewers: [{ user_id: chosenEvalId, is_primary: true }],
        },
        actor,
      );
      scheduled.push(res.session);
    } catch (err) {
      failed.push({ student_id: cand.student_id, reason: err.message });
    }
  }

  await writeAptitudeAudit({
    actor,
    targetId: exam._id,
    instituteId: exam.institute_id,
    action: "AUTO_SCHEDULING_EXECUTED",
    metadata: { strategy, scheduled_count: scheduled.length, failed_count: failed.length },
  });

  return { scheduled_count: scheduled.length, failed_count: failed.length, scheduled, failed, existing_count: existing.length };
}

export async function rescheduleInterviewSchedule(sessionId, payload = {}, actor) {
  const session = await tbl_interview.findById(toObjectId(sessionId, "sessionId"));
  if (!session) throw new NotFoundError("Interview session not found");

  const exam = session.exam_id ? await tbl_exam.findById(session.exam_id).lean() : null;
  authorizeAptitudeManager(exam || session, actor);

  if (payload.expected_version !== undefined && Number(payload.expected_version) !== Number(session.session_version || 1)) {
    throw new ConflictError("Concurrent schedule modification detected; please refresh and retry");
  }

  const maxReschedules = Number(exam?.scheduling_config?.max_reschedules ?? 2);
  if ((session.reschedule_count || 0) >= maxReschedules && !payload.override_reschedule_limit) {
    throw new BadRequestError(`Maximum reschedule limit (${maxReschedules}) reached`);
  }

  const nextScheduledAt = new Date(payload.scheduled_at);
  if (Number.isNaN(nextScheduledAt.getTime())) throw new BadRequestError("Valid scheduled_at is required");
  if (nextScheduledAt.getTime() < Date.now() - 60000) {
    throw new BadRequestError("Cannot reschedule interview into the past");
  }

  const nextDuration = Number(payload.duration_minutes ?? session.duration_minutes ?? 30);
  const nextBuffer = Number(payload.buffer_minutes ?? session.buffer_minutes ?? 10);
  const nextVenue = payload.venue !== undefined ? String(payload.venue || "").trim() : session.venue;

  await detectUnifiedSchedulingConflicts({
    examId: session.exam_id,
    studentId: session.student_id,
    interviewerIds: (session.interviewers || []).map((i) => i.user_id),
    venue: nextVenue,
    interviewFormat: payload.interview_format || session.interview_format,
    scheduledAt: nextScheduledAt,
    durationMinutes: nextDuration,
    bufferMinutes: nextBuffer,
    excludeSessionId: session._id,
  });

  const history = Array.isArray(session.schedule_history) ? [...session.schedule_history] : [];
  for (let i = 0; i < history.length; i += 1) {
    if (history[i].status === "CURRENT") history[i].status = "RESCHEDULED";
  }
  history.push({
    scheduled_at: nextScheduledAt,
    duration_minutes: nextDuration,
    venue: nextVenue,
    meeting_link: payload.meeting_link !== undefined ? String(payload.meeting_link) : session.meeting_link,
    changed_by: actor.userId ? toObjectId(actor.userId, "actorId") : null,
    reason: String(payload.reason || "Rescheduled").trim(),
    status: "CURRENT",
  });

  session.scheduled_at = nextScheduledAt;
  session.duration_minutes = nextDuration;
  session.buffer_minutes = nextBuffer;
  session.venue = nextVenue;
  if (payload.meeting_link !== undefined) session.meeting_link = String(payload.meeting_link);
  session.reschedule_count = (session.reschedule_count || 0) + 1;
  session.session_lifecycle = "RESCHEDULED";
  session.schedule_history = history;
  session.session_version = (session.session_version || 1) + 1;
  await session.save();

  await writeAptitudeAudit({
    actor,
    targetId: session._id,
    targetModel: "tbl_interview",
    instituteId: session.institute_id,
    action: "INTERVIEW_RESCHEDULED",
    metadata: { reschedule_count: session.reschedule_count, scheduled_at: nextScheduledAt },
  });

  return session;
}

export async function confirmCandidateSchedule(sessionId, { action = "confirm" } = {}, actor) {
  const session = await tbl_interview.findById(toObjectId(sessionId, "sessionId"));
  if (!session) throw new NotFoundError("Interview session not found");

  if (!actor || actor.role !== "Student" || String(session.student_id) !== String(actor.userId)) {
    throw new UnauthorizedError("You can only confirm your own interview schedule");
  }

  const act = String(action).toLowerCase();
  if (act === "confirm") {
    session.candidate_confirmation_status = CANDIDATE_CONFIRMATION_STATUS.CONFIRMED;
    session.confirmed_at = new Date();
  } else if (act === "request_reschedule") {
    session.candidate_confirmation_status = CANDIDATE_CONFIRMATION_STATUS.RESCHEDULE_REQUESTED;
  } else {
    throw new BadRequestError(`Unsupported confirmation action '${action}'`);
  }
  await session.save();

  await writeAptitudeAudit({
    actor,
    targetId: session._id,
    targetModel: "tbl_interview",
    instituteId: session.institute_id,
    action: "INTERVIEW_CONFIRMED",
    metadata: { confirmation_status: session.candidate_confirmation_status },
  });

  return session;
}

export async function getSchedulingDashboardAndCalendar(examId, actor) {
  const exam = await tbl_exam.findById(toObjectId(examId, "examId")).lean();
  if (!exam) throw new NotFoundError("Recruitment interview stage not found");
  authorizeAptitudeManager(exam, actor);

  const sessions = await tbl_interview
    .find({ exam_id: exam._id })
    .populate("student_id", "student_name email")
    .sort({ scheduled_at: 1 })
    .lean();

  const total = sessions.length;
  const cancelled = sessions.filter((s) => s.session_lifecycle === "CANCELLED").length;
  const rescheduled = sessions.filter((s) => (s.reschedule_count || 0) > 0).length;

  return {
    exam,
    metrics: {
      totalInterviews: total,
      scheduled: sessions.filter((s) => s.session_lifecycle === "SCHEDULED").length,
      confirmed: sessions.filter((s) => s.candidate_confirmation_status === "CONFIRMED").length,
      pendingConfirmation: sessions.filter((s) => s.candidate_confirmation_status === "PENDING_CONFIRMATION").length,
      completed: sessions.filter((s) => ["COMPLETED", "EVALUATED", "RESULT_PUBLISHED"].includes(s.session_lifecycle)).length,
      cancelled,
      rescheduled,
      noShow: sessions.filter((s) => s.attendance_status === "absent" || s.status === INTERVIEW_STATUS.NO_SHOW).length,
      rescheduleRate: total > 0 ? Math.round((rescheduled / total) * 10000) / 100 : 0,
      cancellationRate: total > 0 ? Math.round((cancelled / total) * 10000) / 100 : 0,
    },
    calendar_events: sessions.map((s) => ({
      session_id: s._id,
      title: `${exam.title} - ${s.student_id?.student_name || "Candidate"}`,
      start_at: s.scheduled_at,
      end_at: new Date(new Date(s.scheduled_at).getTime() + Number(s.duration_minutes || 30) * 60000),
      interview_format: s.interview_format,
      venue: s.venue,
      meeting_link: s.meeting_link,
      status: s.session_lifecycle,
    })),
  };
}
