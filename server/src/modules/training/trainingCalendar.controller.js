import { StatusCodes } from "http-status-codes";
import {
  cancelCalendarEvent,
  checkCalendarConflicts,
  completeCalendarEvent,
  createTrainingCalendarEvent,
  getUnifiedTrainingCalendar,
  rescheduleCalendarEvent,
} from "./trainingCalendar.service.js";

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
    msg: err.message || "Unexpected training calendar error",
    code: err.code || null,
    details: err.details || null,
  });
}

export async function getCalendarEventsHandler(req, res) {
  try {
    const data = await getUnifiedTrainingCalendar(req.query || {}, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, ...data });
  } catch (err) {
    handleError(res, err);
  }
}

export async function createCalendarEventHandler(req, res) {
  try {
    const result = await createTrainingCalendarEvent(req.body || {}, actorFromReq(req));
    res.status(StatusCodes.CREATED).json({ success: true, ...result, event: result._id ? result : undefined });
  } catch (err) {
    handleError(res, err);
  }
}

export async function checkCalendarConflictsHandler(req, res) {
  try {
    const actor = actorFromReq(req);
    const data = await checkCalendarConflicts({
      instituteId: actor.instituteId || actor.collegeId,
      trainerId: req.body?.trainer_id || null,
      batchId: req.body?.batch_id || null,
      venue: req.body?.venue || "",
      startDatetime: req.body?.start_datetime,
      endDatetime: req.body?.end_datetime,
      excludeEventId: req.body?.exclude_event_id || null,
    });
    res.status(StatusCodes.OK).json({ success: true, ...data });
  } catch (err) {
    handleError(res, err);
  }
}

export async function rescheduleCalendarEventHandler(req, res) {
  try {
    const event = await rescheduleCalendarEvent(req.params.id, req.body || {}, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, event });
  } catch (err) {
    handleError(res, err);
  }
}

export async function cancelCalendarEventHandler(req, res) {
  try {
    const event = await cancelCalendarEvent(req.params.id, req.body?.reason || "", actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, event });
  } catch (err) {
    handleError(res, err);
  }
}

export async function completeCalendarEventHandler(req, res) {
  try {
    const event = await completeCalendarEvent(req.params.id, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, event });
  } catch (err) {
    handleError(res, err);
  }
}
