import { StatusCodes } from "http-status-codes";
import { companyReminderService } from "./companyReminder.service.js";

const buildRequestMeta = (req) => ({
  ipAddress: req.ip || req.headers?.["x-forwarded-for"] || "",
  userAgent: req.get?.("user-agent") || "",
});

export const getReminderMeta = async (_req, res) => {
  res.status(StatusCodes.OK).json(companyReminderService.getReminderMeta());
};

export const createCompanyReminder = async (req, res) => {
  const reminder = await companyReminderService.createReminder(
    req.user,
    req.params.companyId,
    req.body,
    buildRequestMeta(req),
  );
  res.status(StatusCodes.CREATED).json({ reminder });
};

export const listCompanyReminders = async (req, res) => {
  const data = await companyReminderService.listCompanyReminders(
    req.user,
    req.params.companyId,
    req.query,
  );
  res.status(StatusCodes.OK).json(data);
};

export const listMyReminders = async (req, res) => {
  const data = await companyReminderService.listMyReminders(req.user, req.query);
  res.status(StatusCodes.OK).json(data);
};

export const getReminderById = async (req, res) => {
  const reminder = await companyReminderService.getReminderById(
    req.user,
    req.params.reminderId,
  );
  res.status(StatusCodes.OK).json({ reminder });
};

export const updateReminder = async (req, res) => {
  const reminder = await companyReminderService.updateReminder(
    req.user,
    req.params.reminderId,
    req.body,
    buildRequestMeta(req),
  );
  res.status(StatusCodes.OK).json({ reminder });
};

export const completeReminder = async (req, res) => {
  const reminder = await companyReminderService.completeReminder(
    req.user,
    req.params.reminderId,
    req.body,
    buildRequestMeta(req),
  );
  res.status(StatusCodes.OK).json({ reminder });
};

export const cancelReminder = async (req, res) => {
  const reminder = await companyReminderService.cancelReminder(
    req.user,
    req.params.reminderId,
    req.body,
    buildRequestMeta(req),
  );
  res.status(StatusCodes.OK).json({ reminder });
};

export const rescheduleReminder = async (req, res) => {
  const reminder = await companyReminderService.rescheduleReminder(
    req.user,
    req.params.reminderId,
    req.body,
    buildRequestMeta(req),
  );
  res.status(StatusCodes.OK).json({ reminder });
};

export const reassignReminder = async (req, res) => {
  const reminder = await companyReminderService.reassignReminder(
    req.user,
    req.params.reminderId,
    req.body,
    buildRequestMeta(req),
  );
  res.status(StatusCodes.OK).json({ reminder });
};

export const listMyNotifications = async (req, res) => {
  const data = await companyReminderService.listMyInAppNotifications(req.user, req.query);
  res.status(StatusCodes.OK).json(data);
};

export const markNotificationRead = async (req, res) => {
  const notification = await companyReminderService.markNotificationRead(
    req.user,
    req.params.notificationId,
  );
  res.status(StatusCodes.OK).json({ notification });
};
