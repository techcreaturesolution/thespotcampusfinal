import { StatusCodes } from "http-status-codes";
import {
  createNotificationTemplate,
  deleteNotificationTemplate,
  getNotificationPreferences,
  getUnreadNotificationCount,
  listNotificationTemplates,
  listUserNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  sendCustomNotification,
  updateNotificationPreferences,
  updateNotificationTemplate,
} from "./notification.service.js";

export const listUserNotificationsHandler = async (req, res) => {
  const data = await listUserNotifications(req.user, req.query || {});
  res.status(StatusCodes.OK).json(data);
};

export const getUnreadNotificationCountHandler = async (req, res) => {
  const data = await getUnreadNotificationCount(req.user);
  res.status(StatusCodes.OK).json(data);
};

export const markNotificationReadHandler = async (req, res) => {
  const notification = await markNotificationRead(req.params.id, req.user);
  res.status(StatusCodes.OK).json({ msg: "Notification marked as read", notification });
};

export const markAllNotificationsReadHandler = async (req, res) => {
  const result = await markAllNotificationsRead(req.user);
  res.status(StatusCodes.OK).json({ msg: "All notifications marked as read", ...result });
};

export const getNotificationPreferencesHandler = async (req, res) => {
  const preferences = await getNotificationPreferences(req.user);
  res.status(StatusCodes.OK).json({ preferences });
};

export const updateNotificationPreferencesHandler = async (req, res) => {
  const preferences = await updateNotificationPreferences(req.body || {}, req.user);
  res.status(StatusCodes.OK).json({ msg: "Notification preferences updated", preferences });
};

export const listNotificationTemplatesHandler = async (req, res) => {
  const templates = await listNotificationTemplates(req.user);
  res.status(StatusCodes.OK).json({ templates });
};

export const createNotificationTemplateHandler = async (req, res) => {
  const template = await createNotificationTemplate(req.body || {}, req.user);
  res.status(StatusCodes.CREATED).json({ msg: "Notification template created", template });
};

export const updateNotificationTemplateHandler = async (req, res) => {
  const template = await updateNotificationTemplate(req.params.id, req.body || {}, req.user);
  res.status(StatusCodes.OK).json({ msg: "Notification template updated", template });
};

export const deleteNotificationTemplateHandler = async (req, res) => {
  const result = await deleteNotificationTemplate(req.params.id, req.user);
  res.status(StatusCodes.OK).json({ msg: "Notification template deleted", ...result });
};

export const sendNotificationHandler = async (req, res) => {
  const io = req.app?.get("io") || null;
  const result = await sendCustomNotification(req.body || {}, req.user, { io });
  res.status(StatusCodes.OK).json({ msg: "Notifications dispatched", ...result });
};
