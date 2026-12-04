import { StatusCodes } from "http-status-codes";
import {
  getScheduleNotificationStatus,
  getStudentNotificationPreferences,
  getStudentTestNotifications,
  markTestNotificationRead,
  processDueTestNotificationJobs,
  retryFailedTestNotificationJobs,
  updateStudentNotificationPreferences,
} from "./testSchedulingNotification.service.js";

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
    msg: err.message || "Unexpected test notification error",
    code: err.code || null,
  });
}

// Student handlers
export async function getStudentTestNotificationsHandler(req, res) {
  try {
    const data = await getStudentTestNotifications(req.query || {}, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, ...data });
  } catch (err) {
    handleError(res, err);
  }
}

export async function markTestNotificationReadHandler(req, res) {
  try {
    const notification = await markTestNotificationRead(req.params.id, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, notification });
  } catch (err) {
    handleError(res, err);
  }
}

export async function getStudentPreferencesHandler(req, res) {
  try {
    const preferences = await getStudentNotificationPreferences(actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, preferences });
  } catch (err) {
    handleError(res, err);
  }
}

export async function updateStudentPreferencesHandler(req, res) {
  try {
    const preferences = await updateStudentNotificationPreferences(req.body || {}, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, preferences });
  } catch (err) {
    handleError(res, err);
  }
}

// Admin / TPO handlers
export async function getScheduleNotificationStatusHandler(req, res) {
  try {
    const status = await getScheduleNotificationStatus(req.params.scheduleId, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, ...status });
  } catch (err) {
    handleError(res, err);
  }
}

export async function retryScheduleNotificationsHandler(req, res) {
  try {
    const data = await retryFailedTestNotificationJobs(req.params.scheduleId, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, ...data });
  } catch (err) {
    handleError(res, err);
  }
}

export async function processDueJobsHandler(req, res) {
  try {
    const data = await processDueTestNotificationJobs(new Date());
    res.status(StatusCodes.OK).json({ success: true, ...data });
  } catch (err) {
    handleError(res, err);
  }
}
