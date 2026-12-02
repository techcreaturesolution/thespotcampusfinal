import mongoose from "mongoose";
import tbl_exam from "../exam/exam.model.js";
import tbl_interview from "./interview.model.js";
import PlacementDrive from "../placementDrive/placementDrive.model.js";
import tbl_application from "../application/application.model.js";
import tbl_application_status_history from "../application/applicationStatusHistory.model.js";
import {
  dispatchApplicationNotification,
  dispatchDriveNotification,
} from "../notifications/notification.service.js";
import {
  APTITUDE_LIFECYCLE_STATUS,
  APTITUDE_RESULT_VISIBILITY,
  EXAM_STATUS,
  GD_ATTENDANCE_STATUS,
  GD_EVALUATION_STATUS,
  HR_OUTCOME,
  HR_RECOMMENDATION,
  INTERVIEW_EVALUATION_MODE,
  INTERVIEW_FORMAT,
  INTERVIEW_RECOMMENDATION,
  INTERVIEW_STATUS,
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
} from "../exam/aptitude.service.js";
import { calculateGdWeightedScore } from "../exam/gd.service.js";

const VALID_FORMATS = new Set(Object.values(INTERVIEW_FORMAT));
const VALID_EVAL_MODES = new Set(Object.values(INTERVIEW_EVALUATION_MODE));
const VALID_RECOMMENDATIONS = new Set([
  ...Object.values(INTERVIEW_RECOMMENDATION),
  ...Object.values(HR_RECOMMENDATION),
]);
const VALID_ATTENDANCE = new Set(Object.values(GD_ATTENDANCE_STATUS));

function intervalsOverlap(startA, durA, startB, durB) {
  const sA = new Date(startA).getTime();
  const eA = sA + Number(durA || 60) * 60 * 1000;
  const sB = new Date(startB).getTime();
  const eB = sB + Number(durB || 60) * 60 * 1000;
  return sA < eB && sB < eA;
}

function authorizeSessionInterviewer(exam, session, actor) {
  if (!actor || !actor.role) throw new UnauthorizedError("Authentication required");
  if (actor.role === "Student") throw new UnauthorizedError("Students cannot perform interviewer actions");
  if (actor.role === "Admin") return;

  const isAssigned = (session?.interviewers || []).some((i) => String(i.user_id) === String(actor.userId));
  if (isAssigned) {
    if (exam?.institute_id && actor.instituteId && String(exam.institute_id) !== String(actor.instituteId)) {
      throw new UnauthorizedError("Cross-institute interview evaluation is forbidden");
    }
    return;
  }

  authorizeAptitudeManager(exam || session, actor);
}

export async function createOrConfigureTechnicalInterviewRound(payload = {}, actor) {
  const kind = String(payload.assessment_kind || "TECHNICAL_INTERVIEW").toUpperCase();
  const isHr = kind === "HR_INTERVIEW";
  const baseConfig = validateAptitudeConfigPayload(
    {
      ...payload,
      subject: payload.subject || (isHr ? "HR Interview" : "Technical Interview"),
      duration_minutes: payload.duration_minutes || (isHr ? 30 : 45),
      total_marks: payload.total_marks ?? 100,
      assessment_kind: kind,
    },
    { partial: false },
  );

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

  const defaultCriteria = Array.isArray(payload.criteria) && payload.criteria.length > 0
    ? payload.criteria
    : isHr
      ? [
          { name: "Communication Skills", max_score: 10, weight: 25, is_mandatory: true, scope: "individual", is_active: true },
          { name: "Professionalism", max_score: 10, weight: 20, is_mandatory: true, scope: "individual", is_active: true },
          { name: "Confidence", max_score: 10, weight: 15, is_mandatory: true, scope: "individual", is_active: true },
          { name: "Culture Fit", max_score: 10, weight: 20, is_mandatory: true, scope: "individual", is_active: true },
          { name: "Career Motivation", max_score: 10, weight: 10, is_mandatory: true, scope: "individual", is_active: true },
          { name: "Problem Solving", max_score: 10, weight: 10, is_mandatory: true, scope: "individual", is_active: true },
        ]
      : [
          { name: "Technical Knowledge & CS Fundamentals", max_score: 10, weight: 2, is_mandatory: true, scope: "individual", is_active: true },
          { name: "Problem Solving & DSA", max_score: 10, weight: 2, is_mandatory: true, scope: "individual", is_active: true },
          { name: "Project Depth & Communication", max_score: 10, weight: 1, is_mandatory: true, scope: "individual", is_active: true },
        ];

  const exam = await tbl_exam.create({
    institute_id: resolvedInstituteId,
    company_id: companyId,
    job_id: payload.job_id ? toObjectId(payload.job_id, "job_id") : null,
    placement_drive_id: drive ? drive._id : null,
    stage_id: payload.stage_id ? toObjectId(payload.stage_id, "stage_id") : null,
    round_id: payload.round_id ? toObjectId(payload.round_id, "round_id") : null,
    is_aptitude_round: false,
    assessment_kind: kind,
    created_by: actor.userId ? toObjectId(actor.userId, "actorId") : null,
    ...baseConfig,
    hr_config: {
      allow_manual_override: Boolean(payload.allow_manual_override),
      required_interviewers_count: Number(payload.required_interviewers_count || 1),
      require_all_panel_evaluations: Boolean(payload.require_all_panel_evaluations),
      max_candidates_per_slot: Number(payload.max_candidates_per_slot || 1),
    },
    gd_criteria: defaultCriteria,
    noOfQuestion: 0,
    status: EXAM_STATUS.DRAFT,
    lifecycle_status: APTITUDE_LIFECYCLE_STATUS.CONFIGURED,
  });

  await writeAptitudeAudit({
    actor,
    targetId: exam._id,
    instituteId: resolvedInstituteId,
    companyId,
    action: `${kind}_ROUND_CREATED`,
    changedFields: ["title", "gd_criteria", "timeLimit"],
  });

  return exam;
}

async function detectSchedulingConflicts({
  examId,
  studentId,
  interviewerIds = [],
  scheduledAt,
  durationMinutes,
  excludeSessionId = null,
}) {
  const existingSessions = await tbl_interview
    .find({
      session_lifecycle: { $nin: ["CANCELLED"] },
      status: { $ne: INTERVIEW_STATUS.CANCELLED },
    })
    .lean();

  for (const s of existingSessions || []) {
    if (excludeSessionId && String(s._id) === String(excludeSessionId)) continue;

    // Duplicate session for same exam + candidate
    if (examId && String(s.exam_id) === String(examId) && String(s.student_id) === String(studentId) && !excludeSessionId) {
      throw new ConflictError("Candidate already has an active technical interview session for this round");
    }

    if (!s.scheduled_at || !intervalsOverlap(scheduledAt, durationMinutes, s.scheduled_at, s.duration_minutes)) {
      continue;
    }

    if (String(s.student_id) === String(studentId)) {
      throw new ConflictError("Candidate has an overlapping interview scheduled during this time slot");
    }

    const existingInterviewerSet = new Set((s.interviewers || []).map((i) => String(i.user_id)));
    for (const intId of interviewerIds) {
      if (existingInterviewerSet.has(String(intId))) {
        throw new ConflictError("Interviewer is already booked for an overlapping interview session");
      }
    }
  }
}

export async function scheduleTechnicalInterviewSession(examId, payload = {}, actor) {
  const exam = await tbl_exam.findById(toObjectId(examId, "examId")).lean();
  if (!exam) throw new NotFoundError("Technical interview round not found");
  authorizeAptitudeManager(exam, actor);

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
      throw new UnauthorizedError("Candidate is withdrawn, rejected, eliminated in a previous stage, or ineligible");
    }
  }

  const scheduledAt = new Date(payload.scheduled_at);
  if (Number.isNaN(scheduledAt.getTime())) throw new BadRequestError("Valid scheduled_at date is required");
  if (scheduledAt.getTime() < Date.now() - 60000) {
    throw new BadRequestError("Cannot schedule interview in the past");
  }
  const durationMinutes = Number(payload.duration_minutes ?? exam.timeLimit ?? 45);
  if (!Number.isFinite(durationMinutes) || durationMinutes <= 0 || durationMinutes > 240) {
    throw new BadRequestError("duration_minutes must be between 1 and 240");
  }

  const format = String(payload.interview_format || INTERVIEW_FORMAT.ONLINE).toLowerCase();
  if (!VALID_FORMATS.has(format)) throw new BadRequestError(`Invalid interview_format '${format}'`);

  const evalMode = String(payload.evaluation_mode || INTERVIEW_EVALUATION_MODE.PANEL).toLowerCase();
  if (!VALID_EVAL_MODES.has(evalMode)) throw new BadRequestError(`Invalid evaluation_mode '${evalMode}'`);

  const interviewers = (Array.isArray(payload.interviewers) ? payload.interviewers : []).map((ev, idx) => ({
    user_id: toObjectId(ev.user_id || ev, "interviewer user_id"),
    role: ev.role || "Recruiter",
    is_primary: ev.is_primary !== undefined ? Boolean(ev.is_primary) : idx === 0,
    weight: Number(ev.weight ?? 1),
  }));

  await detectSchedulingConflicts({
    examId: exam._id,
    studentId,
    interviewerIds: interviewers.map((i) => i.user_id),
    scheduledAt,
    durationMinutes,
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
    interview_format: format,
    interview_mode: format === INTERVIEW_FORMAT.OFFLINE ? "in_person" : "video_conference",
    scheduled_at: scheduledAt,
    duration_minutes: Math.round(durationMinutes),
    venue: String(payload.venue || "").trim(),
    meeting_link: String(payload.meeting_link || "").trim(),
    meeting_platform: String(payload.meeting_platform || "").trim(),
    joining_instructions: String(payload.joining_instructions || "").trim(),
    evaluation_mode: evalMode,
    interviewers,
    session_lifecycle: "SCHEDULED",
    status: INTERVIEW_STATUS.SCHEDULED,
    max_score: exam.total_marks || 100,
  });

  try {
    if (applicationId && typeof dispatchApplicationNotification === "function") {
      await dispatchApplicationNotification({
        eventType: "APPLICATION_STAGE_CHANGED",
        studentId,
        applicationId,
        driveId: exam.placement_drive_id || null,
        instituteId: exam.institute_id || null,
        title: `Technical Interview Scheduled: ${exam.title}`,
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
    companyId: exam.company_id,
    action: "TECHNICAL_INTERVIEW_SCHEDULED",
    metadata: { student_id: String(studentId), scheduled_at: scheduledAt },
  });

  return session;
}

export async function rescheduleOrCancelInterviewSession(sessionId, payload = {}, actor) {
  const session = await tbl_interview.findById(toObjectId(sessionId, "sessionId"));
  if (!session) throw new NotFoundError("Interview session not found");

  const exam = session.exam_id ? await tbl_exam.findById(session.exam_id).lean() : null;
  authorizeAptitudeManager(exam || session, actor);

  if (payload.action === "cancel") {
    session.session_lifecycle = "CANCELLED";
    session.status = INTERVIEW_STATUS.CANCELLED;
    session.session_version = (session.session_version || 1) + 1;
    await session.save();
    await writeAptitudeAudit({
      actor,
      targetId: session._id,
      targetModel: "tbl_interview",
      instituteId: session.institute_id,
      action: "TECHNICAL_INTERVIEW_CANCELLED",
    });
    return session;
  }

  const nextScheduledAt = payload.scheduled_at ? new Date(payload.scheduled_at) : session.scheduled_at;
  if (Number.isNaN(new Date(nextScheduledAt).getTime())) throw new BadRequestError("Invalid scheduled_at date");
  const nextDur = Number(payload.duration_minutes ?? session.duration_minutes ?? 45);

  await detectSchedulingConflicts({
    examId: session.exam_id,
    studentId: session.student_id,
    interviewerIds: (session.interviewers || []).map((i) => i.user_id),
    scheduledAt: nextScheduledAt,
    durationMinutes: nextDur,
    excludeSessionId: session._id,
  });

  session.scheduled_at = nextScheduledAt;
  session.duration_minutes = nextDur;
  if (payload.venue !== undefined) session.venue = String(payload.venue || "").trim();
  if (payload.meeting_link !== undefined) session.meeting_link = String(payload.meeting_link || "").trim();
  if (payload.interview_format !== undefined) session.interview_format = String(payload.interview_format).toLowerCase();
  session.session_lifecycle = "SCHEDULED";
  session.session_version = (session.session_version || 1) + 1;
  await session.save();

  await writeAptitudeAudit({
    actor,
    targetId: session._id,
    targetModel: "tbl_interview",
    instituteId: session.institute_id,
    action: "TECHNICAL_INTERVIEW_RESCHEDULED",
    metadata: { scheduled_at: nextScheduledAt },
  });
  return session;
}

export async function markInterviewAttendance(sessionId, { attendance_status } = {}, actor) {
  const session = await tbl_interview.findById(toObjectId(sessionId, "sessionId"));
  if (!session) throw new NotFoundError("Interview session not found");
  const exam = session.exam_id ? await tbl_exam.findById(session.exam_id).lean() : null;
  authorizeSessionInterviewer(exam, session, actor);

  const normalized = String(attendance_status || "").toLowerCase();
  if (!VALID_ATTENDANCE.has(normalized) || normalized === GD_ATTENDANCE_STATUS.PENDING) {
    throw new BadRequestError(`Invalid attendance_status '${attendance_status}'`);
  }

  session.attendance_status = normalized;
  session.attendance_marked_at = new Date();
  session.attendance_marked_by = actor.userId ? toObjectId(actor.userId, "actorId") : null;
  if (normalized === GD_ATTENDANCE_STATUS.ABSENT) {
    session.status = INTERVIEW_STATUS.NO_SHOW;
    session.session_lifecycle = "COMPLETED";
    if (session.application_id && typeof tbl_application.findByIdAndUpdate === "function") {
      await tbl_application.findByIdAndUpdate(session.application_id, {
        $set: { round_status: "eliminated", application_status: "Rejected", final_result: "rejected" },
      });
      if (typeof tbl_application_status_history.create === "function") {
        await tbl_application_status_history.create({
          application_id: session.application_id,
          student_id: session.student_id,
          institute_id: session.institute_id || null,
          previous_status: "SCHEDULED",
          new_status: exam?.assessment_kind === "HR_INTERVIEW" ? "HR_INTERVIEW_ABSENT" : "TECHNICAL_INTERVIEW_ABSENT",
          changed_by: toObjectId(actor.userId, "actorId"),
          changed_by_role: actor.role,
          reason: `Marked absent for ${exam?.assessment_kind === "HR_INTERVIEW" ? "HR" : "technical"} interview`,
        });
      }
    }
  }
  await session.save();

  await writeAptitudeAudit({
    actor,
    targetId: session._id,
    targetModel: "tbl_interview",
    instituteId: session.institute_id,
    action: "TECHNICAL_INTERVIEW_ATTENDANCE_MARKED",
    metadata: { attendance_status: normalized },
  });
  return session;
}

export async function submitTechnicalEvaluation(
  sessionId,
  {
    criterion_scores = [],
    observations = "",
    topics_covered = [],
    strengths = "",
    weaknesses = "",
    comments = "",
    private_notes = "",
    recommendation = INTERVIEW_RECOMMENDATION.HIRE,
    reopen = false,
  } = {},
  actor,
) {
  const session = await tbl_interview.findById(toObjectId(sessionId, "sessionId"));
  if (!session) throw new NotFoundError("Interview session not found");

  const exam = session.exam_id ? await tbl_exam.findById(session.exam_id).lean() : null;
  authorizeSessionInterviewer(exam, session, actor);

  if (session.session_lifecycle === "CANCELLED" || session.status === INTERVIEW_STATUS.CANCELLED) {
    throw new BadRequestError("Cancelled interview session cannot be evaluated");
  }
  if (session.attendance_status === GD_ATTENDANCE_STATUS.ABSENT) {
    throw new BadRequestError("Cannot evaluate or pass an absent candidate");
  }

  const recUpper = String(recommendation || "").toUpperCase();
  if (!VALID_RECOMMENDATIONS.has(recUpper)) {
    throw new BadRequestError(`Invalid recommendation '${recommendation}'`);
  }

  const existingEvalIdx = (session.evaluations || []).findIndex(
    (e) => String(e.interviewer_id) === String(actor.userId),
  );
  if (existingEvalIdx !== -1 && !reopen) {
    throw new ConflictError("Evaluation already submitted by this interviewer; reopen explicitly to edit");
  }

  const scoreRes = calculateGdWeightedScore(exam, criterion_scores);
  const evalEntry = {
    interviewer_id: toObjectId(actor.userId, "interviewerId"),
    criterion_scores,
    observations: String(observations || "").trim(),
    topics_covered: Array.isArray(topics_covered) ? topics_covered.map(String) : [],
    strengths: String(strengths || "").trim(),
    weaknesses: String(weaknesses || "").trim(),
    comments: String(comments || "").trim(),
    private_notes: String(private_notes || "").trim(),
    score: scoreRes.final_score,
    percentage: scoreRes.percentage,
    recommendation: recUpper,
    evaluation_status: GD_EVALUATION_STATUS.EVALUATED,
    submitted_at: new Date(),
  };

  if (existingEvalIdx !== -1) session.evaluations[existingEvalIdx] = evalEntry;
  else session.evaluations.push(evalEntry);

  // Aggregate final score across interviewers for combined mode, or latest for panel/independent
  let finalScore = scoreRes.final_score;
  if (session.evaluation_mode === INTERVIEW_EVALUATION_MODE.COMBINED && session.evaluations.length > 1) {
    const interviewerWeightMap = new Map(
      (session.interviewers || []).map((i) => [String(i.user_id), Number(i.weight || 1)]),
    );
    let weightedTotal = 0;
    let totalWeight = 0;
    for (const ev of session.evaluations) {
      const w = interviewerWeightMap.get(String(ev.interviewer_id)) || 1;
      weightedTotal += Number(ev.score || 0) * w;
      totalWeight += w;
    }
    finalScore = totalWeight > 0 ? Math.round((weightedTotal / totalWeight) * 100) / 100 : finalScore;
  }

  const maxScore = Number(exam?.total_marks || session.max_score || 100);
  const finalPercentage = maxScore > 0 ? Math.round((finalScore / maxScore) * 10000) / 100 : 0;
  const isNegativeRec = recUpper === INTERVIEW_RECOMMENDATION.REJECT || recUpper === HR_RECOMMENDATION.NOT_RECOMMEND;
  const isHoldRec = recUpper === INTERVIEW_RECOMMENDATION.HOLD;
  const passed =
    !isNegativeRec &&
    !isHoldRec &&
    finalScore >= Number(exam?.passing_marks || 0) &&
    finalPercentage >= Number(exam?.passing_percentage || 0);

  const requireAllPanel = Boolean(exam?.hr_config?.require_all_panel_evaluations);
  const requiredCount = Math.max(
    Number(exam?.hr_config?.required_interviewers_count || 1),
    requireAllPanel ? (session.interviewers || []).length : 1,
  );
  const allPanelSubmitted = session.evaluations.length >= requiredCount;

  session.final_score = finalScore;
  session.max_score = maxScore;
  session.percentage = finalPercentage;
  session.passed = allPanelSubmitted ? passed : null;
  session.hr_outcome = !allPanelSubmitted
    ? HR_OUTCOME.REQUIRES_REVIEW
    : isHoldRec
      ? HR_OUTCOME.HOLD
      : passed
        ? HR_OUTCOME.PASSED
        : HR_OUTCOME.FAILED;
  session.final_recommendation = recUpper;
  session.session_lifecycle = allPanelSubmitted ? "EVALUATED" : "IN_PROGRESS";
  session.status = allPanelSubmitted ? INTERVIEW_STATUS.COMPLETED : INTERVIEW_STATUS.IN_PROGRESS;
  session.result_published = allPanelSubmitted && exam?.result_visibility === APTITUDE_RESULT_VISIBILITY.IMMEDIATE;
  if (session.result_published) session.result_published_at = new Date();
  session.session_version = (session.session_version || 1) + 1;
  await session.save();

  if (!allPanelSubmitted) {
    return session;
  }

  const stagePrefix = exam?.assessment_kind === "HR_INTERVIEW" ? "HR_INTERVIEW" : "TECHNICAL_INTERVIEW";

  // Dynamic S7-01 stage progression & ApplicationStatusHistory
  try {
    if (session.application_id && typeof tbl_application.findByIdAndUpdate === "function") {
      await tbl_application.findByIdAndUpdate(session.application_id, {
        $set: {
          round_status: passed ? "in_progress" : "eliminated",
          application_status: passed ? "Interview" : "Rejected",
          final_result: passed ? "pending" : "rejected",
        },
      });
      if (typeof tbl_application_status_history.create === "function") {
        await tbl_application_status_history.create({
          application_id: session.application_id,
          student_id: session.student_id,
          institute_id: session.institute_id || null,
          previous_status: "IN_PROGRESS",
          new_status: passed ? `${stagePrefix}_COMPLETED` : `${stagePrefix}_FAILED`,
          changed_by: toObjectId(actor.userId, "actorId"),
          changed_by_role: actor.role,
          reason: `${stagePrefix} evaluation: ${finalScore}/${maxScore} (${finalPercentage}%) - ${recUpper}`,
        });
      }
    }

    if (session.placement_drive_id && session.stage_id && typeof PlacementDrive.updateOne === "function") {
      const setPayload = { "registrations.$.outcome": passed ? "PENDING" : "REJECTED" };
      if (passed && typeof PlacementDrive.findById === "function") {
        const driveDoc = await PlacementDrive.findById(session.placement_drive_id).select("recruitment_stages").lean();
        const activeStages = (driveDoc?.recruitment_stages || [])
          .filter((s) => s.active !== false && !s.is_archived)
          .sort((a, b) => (a.order || 0) - (b.order || 0));
        const idx = activeStages.findIndex((s) => String(s.stage_id) === String(session.stage_id));
        if (idx !== -1 && idx + 1 < activeStages.length) {
          setPayload["registrations.$.current_stage_id"] = activeStages[idx + 1].stage_id;
          setPayload["registrations.$.current_stage"] = activeStages[idx + 1].name;
        }
      }
      await PlacementDrive.updateOne(
        { _id: session.placement_drive_id, "registrations.student_id": session.student_id },
        {
          $set: setPayload,
          $push: {
            "registrations.$.stage_history": {
              stage_id: session.stage_id,
              stage_name: exam?.title || "Technical Interview",
              status: passed ? "PASSED" : "FAILED",
              updated_at: new Date(),
              notes: `Score ${finalScore}/${maxScore} (${finalPercentage}%) - ${recUpper}`,
            },
          },
        },
      );
    }
  } catch {
    // Non-fatal sync
  }

  await writeAptitudeAudit({
    actor,
    targetId: session._id,
    targetModel: "tbl_interview",
    instituteId: session.institute_id,
    action: "TECHNICAL_INTERVIEW_EVALUATED",
    metadata: { finalScore, passed, recommendation: recUpper },
  });

  return session;
}

export async function publishTechnicalInterviewResults(examId, actor) {
  const exam = await tbl_exam.findById(toObjectId(examId, "examId"));
  if (!exam) throw new NotFoundError("Technical interview round not found");
  authorizeAptitudeManager(exam, actor);

  if (exam.lifecycle_status === APTITUDE_LIFECYCLE_STATUS.RESULT_PUBLISHED) {
    throw new ConflictError("Technical interview results have already been published");
  }

  const now = new Date();
  exam.lifecycle_status = APTITUDE_LIFECYCLE_STATUS.RESULT_PUBLISHED;
  exam.results_published_at = now;
  exam.results_published_by = actor.userId ? toObjectId(actor.userId, "actorId") : null;
  await exam.save();

  await tbl_interview.updateMany(
    { exam_id: exam._id, session_lifecycle: "EVALUATED" },
    { $set: { result_published: true, result_published_at: now, session_lifecycle: "RESULT_PUBLISHED" } },
  );

  try {
    if (exam.placement_drive_id && typeof dispatchDriveNotification === "function") {
      await dispatchDriveNotification({
        eventType: "DRIVE_STAGE_UPDATED",
        driveId: exam.placement_drive_id,
        instituteId: exam.institute_id || null,
        title: `Technical Interview Results Published: ${exam.title}`,
        message: "Your technical interview results are now available.",
      });
    }
  } catch {
    // Non-fatal
  }

  await writeAptitudeAudit({
    actor,
    targetId: exam._id,
    instituteId: exam.institute_id,
    action: "TECHNICAL_INTERVIEW_RESULTS_PUBLISHED",
  });
  return { published: true, published_at: now };
}

export async function getStudentTechnicalInterviewOverview(examId, { applicationId } = {}, actor) {
  const exam = await tbl_exam.findById(toObjectId(examId, "examId")).lean();
  if (!exam) throw new NotFoundError("Technical interview round not found");
  await verifyStudentEligibilityForExam(exam, actor.userId, applicationId, actor);

  const session = await tbl_interview
    .findOne({ exam_id: exam._id, student_id: toObjectId(actor.userId, "studentId") })
    .sort({ createdAt: -1 })
    .lean();

  const canShowResult =
    session &&
    (exam.result_visibility === APTITUDE_RESULT_VISIBILITY.IMMEDIATE ||
      session.result_published ||
      exam.lifecycle_status === APTITUDE_LIFECYCLE_STATUS.RESULT_PUBLISHED);

  return {
    round: {
      _id: exam._id,
      title: exam.title,
      instructions: exam.instructions,
      lifecycle_status: exam.lifecycle_status,
    },
    session: session
      ? {
          _id: session._id,
          scheduled_at: session.scheduled_at,
          duration_minutes: session.duration_minutes,
          interview_format: session.interview_format,
          venue: session.venue,
          meeting_link: session.meeting_link,
          meeting_platform: session.meeting_platform,
          joining_instructions: session.joining_instructions,
          session_lifecycle: session.session_lifecycle,
          attendance_status: session.attendance_status,
          // Private interviewer notes & internal observations NEVER exposed!
          result: canShowResult
            ? {
                final_score: session.final_score,
                max_score: session.max_score,
                percentage: session.percentage,
                passed: session.passed,
              }
            : null,
        }
      : null,
  };
}

export async function getTechnicalInterviewDashboardStats(examId, actor) {
  const exam = await tbl_exam.findById(toObjectId(examId, "examId")).lean();
  if (!exam) throw new NotFoundError("Technical interview round not found");
  authorizeAptitudeManager(exam, actor);

  const sessions = await tbl_interview
    .find({ exam_id: exam._id })
    .populate("student_id", "student_name email")
    .sort({ scheduled_at: 1 })
    .lean();

  const evaluated = sessions.filter((s) => s.final_score !== null && s.final_score !== undefined);
  const passed = evaluated.filter((s) => s.passed === true);
  const failed = evaluated.filter((s) => s.passed === false);
  const absent = sessions.filter((s) => s.attendance_status === GD_ATTENDANCE_STATUS.ABSENT);
  const scores = evaluated.map((s) => Number(s.final_score));

  return {
    exam,
    stats: {
      scheduled: sessions.filter((s) => s.session_lifecycle === "SCHEDULED").length,
      completed: sessions.filter((s) => ["EVALUATED", "RESULT_PUBLISHED", "COMPLETED"].includes(s.session_lifecycle)).length,
      pendingEvaluation: sessions.filter((s) => s.session_lifecycle === "SCHEDULED" || s.session_lifecycle === "IN_PROGRESS").length,
      evaluated: evaluated.length,
      passed: passed.length,
      failed: failed.length,
      absent: absent.length,
      averageScore: scores.length > 0 ? Math.round((scores.reduce((a, b) => a + b, 0) / scores.length) * 100) / 100 : 0,
      highestScore: scores.length > 0 ? Math.max(...scores) : 0,
      lowestScore: scores.length > 0 ? Math.min(...scores) : 0,
      passPercentage: evaluated.length > 0 ? Math.round((passed.length / evaluated.length) * 10000) / 100 : 0,
    },
    sessions,
  };
}

export async function manualOverrideInterviewResult(sessionId, { passed, hr_outcome, reason = "" } = {}, actor) {
  const session = await tbl_interview.findById(toObjectId(sessionId, "sessionId"));
  if (!session) throw new NotFoundError("Interview session not found");
  const exam = session.exam_id ? await tbl_exam.findById(session.exam_id).lean() : null;
  authorizeAptitudeManager(exam || session, actor);

  if (!exam?.hr_config?.allow_manual_override) {
    throw new UnauthorizedError("Manual result override is not enabled for this interview round");
  }
  if (!reason || !String(reason).trim()) {
    throw new BadRequestError("A reason is required for manual result override");
  }

  session.passed = Boolean(passed);
  session.hr_outcome = hr_outcome || (session.passed ? HR_OUTCOME.PASSED : HR_OUTCOME.FAILED);
  session.session_lifecycle = "EVALUATED";
  session.session_version = (session.session_version || 1) + 1;
  await session.save();

  await writeAptitudeAudit({
    actor,
    targetId: session._id,
    targetModel: "tbl_interview",
    instituteId: session.institute_id,
    action: "INTERVIEW_MANUAL_OVERRIDE",
    metadata: { passed: session.passed, hr_outcome: session.hr_outcome, reason: String(reason).trim() },
  });
  return session;
}
