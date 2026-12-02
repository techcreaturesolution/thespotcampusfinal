import { StatusCodes } from "http-status-codes";
import {
  getNotificationPreferences,
  getUnreadNotificationCount,
  listUserNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  updateNotificationPreferences,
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
