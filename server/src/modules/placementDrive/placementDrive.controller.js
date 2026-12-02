import { StatusCodes } from "http-status-codes";
import {
  addDriveStage,
  bulkInviteStudentsToDrive,
  bulkMarkDriveAttendance,
  cancelDriveCalendarEvent,
  createPlacementDrive,
  deleteDriveStage,
  exportCalendarFeedIcs,
  exportDriveCalendarIcs,
  getCandidateStageHistory,
  getDriveCalendarEvents,
  getDriveCandidatePool,
  getDriveStages,
  getPlacementDriveById,
  getStudentDriveAttendance,
  getStudentDriveRegistration,
  getVirtualDriveAccess,
  inviteStudentsToDrive,
  listCalendarFeed,
  listDriveAttendance,
  listDriveInvitations,
  listLinkableJobsForCompany,
  listPlacementDrives,
  listStudentDriveInvitations,
  listStudentDriveRegistrations,
  markDriveAttendance,
  publishPlacementDrive,
  recordVirtualParticipation,
  registerForPlacementDrive,
  reorderDriveStages,
  resendDriveInvitation,
  respondToDriveInvitation,
  revokeDriveInvitation,
  syncPlacementDriveCalendar,
  updateDriveAttendance,
  updateDriveCalendarEvent,
  updateDriveCandidateStage,
  updateDriveStage,
  updatePlacementDrive,
  withdrawFromPlacementDrive,
} from "./placementDrive.service.js";

export const createPlacementDriveHandler = async (req, res) => {
  const drive = await createPlacementDrive(req.body || {}, req.user);
  res.status(StatusCodes.CREATED).json({
    msg: "Placement drive created successfully",
    drive,
  });
};

export const updatePlacementDriveHandler = async (req, res) => {
  const drive = await updatePlacementDrive(req.params.id, req.body || {}, req.user);
  res.status(StatusCodes.OK).json({
    msg: "Placement drive updated successfully",
    drive,
  });
};

export const publishPlacementDriveHandler = async (req, res) => {
  const drive = await publishPlacementDrive(req.params.id, req.user);
  res.status(StatusCodes.OK).json({
    msg: "Placement drive published successfully",
    drive,
  });
};

export const listPlacementDrivesHandler = async (req, res) => {
  const data = await listPlacementDrives(req.user, req.query || {});
  res.status(StatusCodes.OK).json(data);
};

export const getPlacementDriveHandler = async (req, res) => {
  const drive = await getPlacementDriveById(req.params.id, req.user);
  res.status(StatusCodes.OK).json({ drive });
};

export const registerForPlacementDriveHandler = async (req, res) => {
  const registration = await registerForPlacementDrive(req.params.id, req.user, req.body || {});
  res.status(StatusCodes.CREATED).json({
    msg: "Registered for placement drive",
    registration,
  });
};

export const withdrawFromPlacementDriveHandler = async (req, res) => {
  const registration = await withdrawFromPlacementDrive(req.params.id, req.user, req.body || {});
  res.status(StatusCodes.OK).json({
    msg: "Placement drive registration withdrawn",
    registration,
  });
};

export const getStudentDriveRegistrationHandler = async (req, res) => {
  const data = await getStudentDriveRegistration(req.params.id, req.user);
  res.status(StatusCodes.OK).json(data);
};

export const listStudentDriveRegistrationsHandler = async (req, res) => {
  const data = await listStudentDriveRegistrations(req.user, req.query || {});
  res.status(StatusCodes.OK).json(data);
};

export const getVirtualDriveAccessHandler = async (req, res) => {
  const virtualAccess = await getVirtualDriveAccess(req.params.id, req.user);
  res.status(StatusCodes.OK).json({ virtualAccess });
};

export const recordVirtualParticipationHandler = async (req, res) => {
  const participation = await recordVirtualParticipation(req.params.id, req.user);
  res.status(StatusCodes.OK).json({
    msg: "Virtual participation recorded",
    participation,
  });
};

export const getDriveCandidatePoolHandler = async (req, res) => {
  const pool = await getDriveCandidatePool(req.params.id, req.user, req.query || {});
  res.status(StatusCodes.OK).json(pool);
};

export const inviteStudentsToDriveHandler = async (req, res) => {
  const rawIds = req.body?.studentIds || req.body?.student_ids || (req.body?.studentId ? [req.body.studentId] : []);
  const result = await inviteStudentsToDrive(req.params.id, rawIds, req.user);
  res.status(StatusCodes.OK).json({
    msg: "Students invited to placement drive",
    ...result,
  });
};

export const bulkInviteStudentsToDriveHandler = async (req, res) => {
  const rawIds = req.body?.studentIds || req.body?.student_ids || [];
  const result = await bulkInviteStudentsToDrive(req.params.id, rawIds, req.user);
  res.status(StatusCodes.OK).json({
    msg: "Bulk invitation processed",
    ...result,
  });
};

export const listDriveInvitationsHandler = async (req, res) => {
  const data = await listDriveInvitations(req.params.id, req.user, req.query || {});
  res.status(StatusCodes.OK).json(data);
};

export const resendDriveInvitationHandler = async (req, res) => {
  const result = await resendDriveInvitation(req.params.id, req.params.studentId, req.user);
  res.status(StatusCodes.OK).json({
    msg: "Invitation resent",
    invitation: result,
  });
};

export const revokeDriveInvitationHandler = async (req, res) => {
  const result = await revokeDriveInvitation(
    req.params.id,
    req.params.studentId,
    req.user,
    req.body || {},
  );
  res.status(StatusCodes.OK).json({
    msg: "Invitation revoked",
    invitation: result,
  });
};

export const listStudentDriveInvitationsHandler = async (req, res) => {
  const data = await listStudentDriveInvitations(req.user, req.query || {});
  res.status(StatusCodes.OK).json(data);
};

export const acceptDriveInvitationHandler = async (req, res) => {
  const result = await respondToDriveInvitation(req.params.id, "ACCEPT", req.user, req.body || {});
  res.status(StatusCodes.OK).json({
    msg: "Invitation accepted and registered",
    invitation: result,
  });
};

export const declineDriveInvitationHandler = async (req, res) => {
  const result = await respondToDriveInvitation(req.params.id, "DECLINE", req.user, req.body || {});
  res.status(StatusCodes.OK).json({
    msg: "Invitation declined",
    invitation: result,
  });
};

export const updateDriveCandidateStageHandler = async (req, res) => {
  const result = await updateDriveCandidateStage(
    req.params.id,
    req.params.studentId,
    req.body || {},
    req.user,
  );
  res.status(StatusCodes.OK).json({
    msg: "Candidate stage updated",
    candidate: result,
  });
};

export const listLinkableJobsForCompanyHandler = async (req, res) => {
  const data = await listLinkableJobsForCompany(req.params.companyId, req.user, req.query || {});
  res.status(StatusCodes.OK).json(data);
};

export const markDriveAttendanceHandler = async (req, res) => {
  const studentId = req.body?.studentId || req.body?.student_id;
  const result = await markDriveAttendance(req.params.id, studentId, req.body || {}, req.user);
  res.status(StatusCodes.CREATED).json({
    msg: "Drive attendance recorded",
    attendance: result,
  });
};

export const updateDriveAttendanceHandler = async (req, res) => {
  const result = await updateDriveAttendance(
    req.params.id,
    req.params.studentId,
    req.body || {},
    req.user,
  );
  res.status(StatusCodes.OK).json({
    msg: "Drive attendance updated",
    attendance: result,
  });
};

export const bulkMarkDriveAttendanceHandler = async (req, res) => {
  const entries = req.body?.entries || req.body?.attendance || [];
  const result = await bulkMarkDriveAttendance(req.params.id, entries, req.user);
  res.status(StatusCodes.OK).json({
    msg: "Bulk drive attendance processed",
    ...result,
  });
};

export const listDriveAttendanceHandler = async (req, res) => {
  const data = await listDriveAttendance(req.params.id, req.user, req.query || {});
  res.status(StatusCodes.OK).json(data);
};

export const getStudentDriveAttendanceHandler = async (req, res) => {
  const data = await getStudentDriveAttendance(req.params.id, req.params.studentId, req.user);
  res.status(StatusCodes.OK).json({ attendance: data });
};

export const getDriveStagesHandler = async (req, res) => {
  const data = await getDriveStages(req.params.id, req.user);
  res.status(StatusCodes.OK).json(data);
};

export const addDriveStageHandler = async (req, res) => {
  const data = await addDriveStage(req.params.id, req.body || {}, req.user);
  res.status(StatusCodes.CREATED).json({ msg: "Recruitment stage added", ...data });
};

export const updateDriveStageHandler = async (req, res) => {
  const data = await updateDriveStage(req.params.id, req.params.stageId, req.body || {}, req.user);
  res.status(StatusCodes.OK).json({ msg: "Recruitment stage updated", ...data });
};

export const reorderDriveStagesHandler = async (req, res) => {
  const stageIds = req.body?.stageIds || req.body?.stage_ids || [];
  const data = await reorderDriveStages(req.params.id, stageIds, req.user);
  res.status(StatusCodes.OK).json({ msg: "Recruitment stages reordered", ...data });
};

export const deleteDriveStageHandler = async (req, res) => {
  const data = await deleteDriveStage(req.params.id, req.params.stageId, req.user);
  res.status(StatusCodes.OK).json({ msg: "Recruitment stage updated", ...data });
};

export const getCandidateStageHistoryHandler = async (req, res) => {
  const data = await getCandidateStageHistory(req.params.id, req.params.studentId, req.user);
  res.status(StatusCodes.OK).json(data);
};

export const syncPlacementDriveCalendarHandler = async (req, res) => {
  const data = await syncPlacementDriveCalendar(req.params.id, req.user);
  res.status(StatusCodes.OK).json({ msg: "Drive calendar synchronized", ...data });
};

export const getDriveCalendarEventsHandler = async (req, res) => {
  const data = await getDriveCalendarEvents(req.params.id, req.user);
  res.status(StatusCodes.OK).json(data);
};

export const updateDriveCalendarEventHandler = async (req, res) => {
  const data = await updateDriveCalendarEvent(
    req.params.id,
    req.params.eventId,
    req.body || {},
    req.user,
  );
  res.status(StatusCodes.OK).json({ msg: "Calendar event updated", ...data });
};

export const cancelDriveCalendarEventHandler = async (req, res) => {
  const data = await cancelDriveCalendarEvent(req.params.id, req.params.eventId, req.user);
  res.status(StatusCodes.OK).json({ msg: "Calendar event cancelled", ...data });
};

export const listCalendarFeedHandler = async (req, res) => {
  const data = await listCalendarFeed(req.user, req.query || {});
  res.status(StatusCodes.OK).json(data);
};

export const exportDriveCalendarIcsHandler = async (req, res) => {
  const ics = await exportDriveCalendarIcs(req.params.id, req.user);
  res.setHeader("Content-Type", "text/calendar; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="drive-${req.params.id}.ics"`);
  res.status(StatusCodes.OK).send(ics);
};

export const exportCalendarFeedIcsHandler = async (req, res) => {
  const ics = await exportCalendarFeedIcs(req.user, req.query || {});
  res.setHeader("Content-Type", "text/calendar; charset=utf-8");
  res.setHeader("Content-Disposition", 'attachment; filename="placement-drives.ics"');
  res.status(StatusCodes.OK).send(ics);
};
