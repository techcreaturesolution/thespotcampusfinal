import { StatusCodes } from "http-status-codes";
import {
  cancelCalendarEvent,
  createCalendarEvent,
  listUnifiedCalendarEvents,
  rescheduleCalendarEvent,
} from "./careerCalendar.service.js";

export const listCareerCalendarHandler = async (req, res) => {
  const events = await listUnifiedCalendarEvents(req.user, req.query || {});
  res.status(StatusCodes.OK).json({ events });
};

export const createCareerCalendarEventHandler = async (req, res) => {
  const event = await createCalendarEvent(req.body || {}, req.user);
  res.status(StatusCodes.CREATED).json({ msg: "Calendar event created", event });
};

export const rescheduleCareerCalendarEventHandler = async (req, res) => {
  const event = await rescheduleCalendarEvent(req.params.id, req.body || {}, req.user);
  res.status(StatusCodes.OK).json({ msg: "Calendar event rescheduled", event });
};

export const cancelCareerCalendarEventHandler = async (req, res) => {
  const event = await cancelCalendarEvent(req.params.id, req.body || {}, req.user);
  res.status(StatusCodes.OK).json({ msg: "Calendar event cancelled", event });
};
