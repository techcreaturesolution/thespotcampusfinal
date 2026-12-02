import { StatusCodes } from "http-status-codes";
import {
  autoScheduleInterviews,
  confirmCandidateSchedule,
  createInterviewSchedule,
  generateAvailableSlots,
  getSchedulingDashboardAndCalendar,
  rescheduleInterviewSchedule,
} from "./interviewScheduling.service.js";
import { rescheduleOrCancelInterviewSession } from "./technicalInterview.service.js";

function buildActor(req) {
  return {
    userId: req.user?.userId || req.user?.id || null,
    role: req.user?.role || null,
    instituteId: req.user?.instituteId || req.user?.collegeId || req.user?.college_id || null,
    companyId: req.user?.companyId || req.user?.company_id || null,
  };
}

function handleError(res, error) {
  const status = error?.statusCode || StatusCodes.INTERNAL_SERVER_ERROR;
  return res.status(status).json({ error: error?.message || "Scheduling failed", msg: error?.message });
}

export async function generateSlotsHandler(req, res) {
  try {
    const slots = generateAvailableSlots(req.body || req.query || {});
    res.status(StatusCodes.OK).json({ slots });
  } catch (error) {
    handleError(res, error);
  }
}

export async function createScheduleHandler(req, res) {
  try {
    const result = await createInterviewSchedule(req.params.examId, req.body || {}, buildActor(req));
    res.status(result.idempotent_replay ? StatusCodes.OK : StatusCodes.CREATED).json({
      msg: result.idempotent_replay ? "Schedule retrieved (idempotent replay)" : "Interview scheduled",
      ...result,
    });
  } catch (error) {
    handleError(res, error);
  }
}

export async function autoScheduleHandler(req, res) {
  try {
    const result = await autoScheduleInterviews(req.params.examId, req.body || {}, buildActor(req));
    res.status(StatusCodes.OK).json({ msg: "Auto-scheduling completed", ...result });
  } catch (error) {
    handleError(res, error);
  }
}

export async function rescheduleHandler(req, res) {
  try {
    const session = await rescheduleInterviewSchedule(req.params.sessionId, req.body || {}, buildActor(req));
    res.status(StatusCodes.OK).json({ msg: "Interview rescheduled", session });
  } catch (error) {
    handleError(res, error);
  }
}

export async function cancelScheduleHandler(req, res) {
  try {
    const session = await rescheduleOrCancelInterviewSession(req.params.sessionId, { action: "cancel" }, buildActor(req));
    res.status(StatusCodes.OK).json({ msg: "Interview cancelled", session });
  } catch (error) {
    handleError(res, error);
  }
}

export async function confirmCandidateScheduleHandler(req, res) {
  try {
    const session = await confirmCandidateSchedule(req.params.sessionId, req.body || {}, buildActor(req));
    res.status(StatusCodes.OK).json({ msg: "Confirmation updated", session });
  } catch (error) {
    handleError(res, error);
  }
}

export async function getSchedulingCalendarHandler(req, res) {
  try {
    const data = await getSchedulingDashboardAndCalendar(req.params.examId, buildActor(req));
    res.status(StatusCodes.OK).json(data);
  } catch (error) {
    handleError(res, error);
  }
}
