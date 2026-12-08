import { StatusCodes } from "http-status-codes";
import {
  cancelObsoleteEventReminders,
  createTrainingNotificationTemplate,
  getMyTrainingNotificationPreferences,
  getNotificationDeliveryStatus,
  listMyTrainingNotifications,
  listTrainingNotificationTemplates,
  markAllTrainingNotificationsRead,
  markTrainingNotificationRead,
  resolveAnnouncementRecipients,
  scheduleTrainingEventReminders,
  sendBulkTrainingAnnouncement,
  toggleTrainingNotificationTemplateStatus,
  updateMyTrainingNotificationPreferences,
} from "./trainingNotification.service.js";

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
    msg: err.message || "Unexpected training notification error",
    code: err.code || null,
  });
}

export async function listMyNotificationsHandler(req, res) {
  try {
    const data = await listMyTrainingNotifications(req.query || {}, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, ...data });
  } catch (err) {
    handleError(res, err);
  }
}

export async function markNotificationReadHandler(req, res) {
  try {
    const notification = await markTrainingNotificationRead(req.params.id, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, notification });
  } catch (err) {
    handleError(res, err);
  }
}

export async function markAllNotificationsReadHandler(req, res) {
  try {
    const data = await markAllTrainingNotificationsRead(actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, ...data });
  } catch (err) {
    handleError(res, err);
  }
}

export async function getPreferencesHandler(req, res) {
  try {
    const preferences = await getMyTrainingNotificationPreferences(actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, preferences });
  } catch (err) {
    handleError(res, err);
  }
}

export async function updatePreferencesHandler(req, res) {
  try {
    const preferences = await updateMyTrainingNotificationPreferences(req.body || {}, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, preferences });
  } catch (err) {
    handleError(res, err);
  }
}

export async function listTemplatesHandler(req, res) {
  try {
    const data = await listTrainingNotificationTemplates(req.query || {}, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, ...data });
  } catch (err) {
    handleError(res, err);
  }
}

export async function createTemplateHandler(req, res) {
  try {
    const template = await createTrainingNotificationTemplate(req.body || {}, actorFromReq(req));
    res.status(StatusCodes.CREATED).json({ success: true, template });
  } catch (err) {
    handleError(res, err);
  }
}

export async function toggleTemplateHandler(req, res) {
  try {
    const template = await toggleTrainingNotificationTemplateStatus(
      req.params.id,
      req.body?.is_active,
      actorFromReq(req),
    );
    res.status(StatusCodes.OK).json({ success: true, template });
  } catch (err) {
    handleError(res, err);
  }
}

export async function previewAnnouncementHandler(req, res) {
  try {
    const data = await resolveAnnouncementRecipients(req.body || {}, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, recipient_count: data.recipient_count });
  } catch (err) {
    handleError(res, err);
  }
}

export async function sendAnnouncementHandler(req, res) {
  try {
    const data = await sendBulkTrainingAnnouncement(req.body || {}, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, ...data });
  } catch (err) {
    handleError(res, err);
  }
}

export async function getDeliveryStatusHandler(req, res) {
  try {
    const data = await getNotificationDeliveryStatus(req.query || {}, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, ...data });
  } catch (err) {
    handleError(res, err);
  }
}

export async function scheduleRemindersHandler(req, res) {
  try {
    const data = await scheduleTrainingEventReminders(
      req.params.eventId,
      req.body?.offsets_minutes || [1440, 60],
      actorFromReq(req),
    );
    res.status(StatusCodes.OK).json({ success: true, ...data });
  } catch (err) {
    handleError(res, err);
  }
}

export async function cancelRemindersHandler(req, res) {
  try {
    const data = await cancelObsoleteEventReminders(req.params.eventId, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, ...data });
  } catch (err) {
    handleError(res, err);
  }
}
