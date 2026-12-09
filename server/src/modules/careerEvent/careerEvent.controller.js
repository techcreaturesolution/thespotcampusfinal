import { StatusCodes } from "http-status-codes";
import {
  cancelCareerEventRegistration,
  createCareerEvent,
  getEventOutcomeReport,
  listCareerEvents,
  listEventRegistrations,
  markEventAttendance,
  registerForCareerEvent,
  submitEventFeedback,
  updateCareerEventStatus,
} from "./careerEvent.service.js";

function actorFromReq(req) {
  return {
    userId: req.user?.userId || null,
    role: req.user?.role || null,
    instituteId: req.user?.instituteId || req.user?.collegeId || null,
    collegeId: req.user?.collegeId || req.user?.instituteId || null,
  };
}

export const createCareerEventHandler = async (req, res) => {
  const data = await createCareerEvent(req.body, actorFromReq(req));
  return res.status(StatusCodes.CREATED).json(data);
};

export const listCareerEventsHandler = async (req, res) => {
  const data = await listCareerEvents(req.query, actorFromReq(req));
  return res.status(StatusCodes.OK).json(data);
};

export const updateCareerEventStatusHandler = async (req, res) => {
  const data = await updateCareerEventStatus(req.params.id, req.body?.status, actorFromReq(req));
  return res.status(StatusCodes.OK).json(data);
};

export const registerCareerEventHandler = async (req, res) => {
  const data = await registerForCareerEvent(req.params.id, actorFromReq(req));
  return res.status(StatusCodes.CREATED).json(data);
};

export const cancelCareerEventHandler = async (req, res) => {
  const data = await cancelCareerEventRegistration(req.params.id, actorFromReq(req));
  return res.status(StatusCodes.OK).json(data);
};

export const listEventRegistrationsHandler = async (req, res) => {
  const data = await listEventRegistrations(req.params.id, actorFromReq(req));
  return res.status(StatusCodes.OK).json(data);
};

export const markEventAttendanceHandler = async (req, res) => {
  const data = await markEventAttendance(req.params.id, req.body?.records, actorFromReq(req));
  return res.status(StatusCodes.OK).json(data);
};

export const submitEventFeedbackHandler = async (req, res) => {
  const data = await submitEventFeedback(req.params.id, req.body, actorFromReq(req));
  return res.status(StatusCodes.OK).json(data);
};

export const getEventOutcomeReportHandler = async (req, res) => {
  const data = await getEventOutcomeReport(req.params.id, actorFromReq(req));
  return res.status(StatusCodes.OK).json(data);
};
