import { StatusCodes } from "http-status-codes";
import {
  bulkRegisterForPracticeSchedule,
  cancelPracticeRegistration,
  cancelPracticeSchedule,
  checkScheduleAvailability,
  createPracticeSchedule,
  detectScheduleConflicts,
  dispatchDueReminders,
  duplicatePracticeSchedule,
  getScheduleAnalytics,
  getScheduleCalendar,
  getStudentScheduledDashboard,
  listPracticeSchedules,
  publishPracticeSchedule,
  registerForPracticeSchedule,
  startScheduledPracticeTest,
  updatePracticeSchedule,
} from "./scheduledPractice.service.js";
import tbl_practice_schedule from "./scheduledPractice.model.js";
import { toObjectId } from "../exam/aptitude.service.js";

function actorFromReq(req) {
  return {
    userId: req.user?.userId || req.user?.id || null,
    role: req.user?.role || null,
    instituteId: req.user?.instituteId || req.user?.institute_id || null,
    collegeId: req.user?.collegeId || req.user?.college_id || null,
  };
}

function handleError(res, err) {
  return res.status(err.statusCode || StatusCodes.INTERNAL_SERVER_ERROR).json({
    success: false,
    msg: err.message || "Unexpected scheduled practice error",
    code: err.code || null,
  });
}

// Manager handlers
export async function createPracticeScheduleHandler(req, res) {
  try {
    const schedule = await createPracticeSchedule(req.body || {}, actorFromReq(req));
    res.status(StatusCodes.CREATED).json({ success: true, schedule });
  } catch (err) {
    handleError(res, err);
  }
}

export async function updatePracticeScheduleHandler(req, res) {
  try {
    const schedule = await updatePracticeSchedule(
      req.params.scheduleId,
      req.body || {},
      actorFromReq(req),
    );
    res.status(StatusCodes.OK).json({ success: true, schedule });
  } catch (err) {
    handleError(res, err);
  }
}

export async function publishPracticeScheduleHandler(req, res) {
  try {
    const schedule = await publishPracticeSchedule(req.params.scheduleId, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, schedule });
  } catch (err) {
    handleError(res, err);
  }
}

export async function cancelPracticeScheduleHandler(req, res) {
  try {
    const schedule = await cancelPracticeSchedule(
      req.params.scheduleId,
      req.body?.reason || "",
      actorFromReq(req),
    );
    res.status(StatusCodes.OK).json({ success: true, schedule });
  } catch (err) {
    handleError(res, err);
  }
}

export async function duplicatePracticeScheduleHandler(req, res) {
  try {
    const schedule = await duplicatePracticeSchedule(req.params.scheduleId, actorFromReq(req));
    res.status(StatusCodes.CREATED).json({ success: true, schedule });
  } catch (err) {
    handleError(res, err);
  }
}

export async function listPracticeSchedulesHandler(req, res) {
  try {
    const data = await listPracticeSchedules(req.query || {}, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, ...data });
  } catch (err) {
    handleError(res, err);
  }
}

export async function getScheduleCalendarHandler(req, res) {
  try {
    const data = await getScheduleCalendar(req.query || {}, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, ...data });
  } catch (err) {
    handleError(res, err);
  }
}

export async function detectScheduleConflictsHandler(req, res) {
  try {
    const data = await detectScheduleConflicts(req.body || {}, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, ...data });
  } catch (err) {
    handleError(res, err);
  }
}

export async function bulkRegisterHandler(req, res) {
  try {
    const data = await bulkRegisterForPracticeSchedule(
      req.params.scheduleId,
      req.body || {},
      actorFromReq(req),
    );
    res.status(StatusCodes.OK).json({ success: true, ...data });
  } catch (err) {
    handleError(res, err);
  }
}

export async function dispatchRemindersHandler(req, res) {
  try {
    const data = await dispatchDueReminders(req.params.scheduleId, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, ...data });
  } catch (err) {
    handleError(res, err);
  }
}

export async function getScheduleAnalyticsHandler(req, res) {
  try {
    const analytics = await getScheduleAnalytics(req.params.scheduleId, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, analytics });
  } catch (err) {
    handleError(res, err);
  }
}

// Student handlers
export async function getStudentScheduledDashboardHandler(req, res) {
  try {
    const data = await getStudentScheduledDashboard(req.query || {}, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, ...data });
  } catch (err) {
    handleError(res, err);
  }
}

export async function registerStudentHandler(req, res) {
  try {
    const registration = await registerForPracticeSchedule(
      req.params.scheduleId,
      req.body?.student_id || null,
      actorFromReq(req),
    );
    res.status(StatusCodes.CREATED).json({ success: true, registration });
  } catch (err) {
    handleError(res, err);
  }
}

export async function cancelStudentRegistrationHandler(req, res) {
  try {
    const registration = await cancelPracticeRegistration(
      req.params.scheduleId,
      actorFromReq(req),
    );
    res.status(StatusCodes.OK).json({ success: true, registration });
  } catch (err) {
    handleError(res, err);
  }
}

export async function checkAvailabilityHandler(req, res) {
  try {
    const schedule = await tbl_practice_schedule.findById(
      toObjectId(req.params.scheduleId, "scheduleId"),
    );
    const availability = checkScheduleAvailability(schedule);
    res.status(StatusCodes.OK).json({ success: true, availability });
  } catch (err) {
    handleError(res, err);
  }
}

export async function startScheduledTestHandler(req, res) {
  try {
    const data = await startScheduledPracticeTest(req.params.scheduleId, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, ...data });
  } catch (err) {
    handleError(res, err);
  }
}
