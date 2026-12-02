import { Router } from "express";
import {
  acceptDriveInvitationHandler,
  addDriveStageHandler,
  bulkInviteStudentsToDriveHandler,
  bulkMarkDriveAttendanceHandler,
  cancelDriveCalendarEventHandler,
  createPlacementDriveHandler,
  declineDriveInvitationHandler,
  deleteDriveStageHandler,
  exportCalendarFeedIcsHandler,
  exportDriveCalendarIcsHandler,
  getCandidateStageHistoryHandler,
  getDriveCalendarEventsHandler,
  getDriveCandidatePoolHandler,
  getDriveStagesHandler,
  getPlacementDriveHandler,
  getStudentDriveAttendanceHandler,
  getStudentDriveRegistrationHandler,
  getVirtualDriveAccessHandler,
  inviteStudentsToDriveHandler,
  listCalendarFeedHandler,
  listDriveAttendanceHandler,
  listDriveInvitationsHandler,
  listLinkableJobsForCompanyHandler,
  listPlacementDrivesHandler,
  listStudentDriveInvitationsHandler,
  listStudentDriveRegistrationsHandler,
  markDriveAttendanceHandler,
  publishPlacementDriveHandler,
  recordVirtualParticipationHandler,
  registerForPlacementDriveHandler,
  reorderDriveStagesHandler,
  resendDriveInvitationHandler,
  revokeDriveInvitationHandler,
  syncPlacementDriveCalendarHandler,
  updateDriveAttendanceHandler,
  updateDriveCalendarEventHandler,
  updateDriveCandidateStageHandler,
  updateDriveStageHandler,
  updatePlacementDriveHandler,
  withdrawFromPlacementDriveHandler,
} from "./placementDrive.controller.js";
import { validateIdParam } from "../../middleware/validationMiddleware.js";

const router = Router();

router
  .route("/")
  .get(listPlacementDrivesHandler)
  .post(createPlacementDriveHandler);

router.route("/companies/:companyId/jobs").get(listLinkableJobsForCompanyHandler);
router.route("/my-registrations").get(listStudentDriveRegistrationsHandler);
router.route("/my-invitations").get(listStudentDriveInvitationsHandler);
router.route("/calendar/feed").get(listCalendarFeedHandler);
router.route("/calendar/export").get(exportCalendarFeedIcsHandler);

router
  .route("/:id")
  .get(validateIdParam, getPlacementDriveHandler)
  .patch(validateIdParam, updatePlacementDriveHandler);

router.route("/:id/publish").post(validateIdParam, publishPlacementDriveHandler);
router.route("/:id/register").post(validateIdParam, registerForPlacementDriveHandler);
router.route("/:id/withdraw").post(validateIdParam, withdrawFromPlacementDriveHandler);
router.route("/:id/registration").get(validateIdParam, getStudentDriveRegistrationHandler);
router.route("/:id/virtual-access").get(validateIdParam, getVirtualDriveAccessHandler);
router.route("/:id/virtual-join").post(validateIdParam, recordVirtualParticipationHandler);
router.route("/:id/candidates").get(validateIdParam, getDriveCandidatePoolHandler);
router
  .route("/:id/invitations")
  .get(validateIdParam, listDriveInvitationsHandler)
  .post(validateIdParam, inviteStudentsToDriveHandler);
router.route("/:id/invitations/bulk").post(validateIdParam, bulkInviteStudentsToDriveHandler);
router.route("/:id/invitations/accept").post(validateIdParam, acceptDriveInvitationHandler);
router.route("/:id/invitations/decline").post(validateIdParam, declineDriveInvitationHandler);
router
  .route("/:id/invitations/:studentId/resend")
  .post(validateIdParam, resendDriveInvitationHandler);
router
  .route("/:id/invitations/:studentId/revoke")
  .post(validateIdParam, revokeDriveInvitationHandler);
router
  .route("/:id/candidates/:studentId/stage")
  .post(validateIdParam, updateDriveCandidateStageHandler)
  .patch(validateIdParam, updateDriveCandidateStageHandler);
router
  .route("/:id/candidates/:studentId/history")
  .get(validateIdParam, getCandidateStageHistoryHandler);
router
  .route("/:id/stages")
  .get(validateIdParam, getDriveStagesHandler)
  .post(validateIdParam, addDriveStageHandler);
router.route("/:id/stages/reorder").patch(validateIdParam, reorderDriveStagesHandler);
router
  .route("/:id/stages/:stageId")
  .patch(validateIdParam, updateDriveStageHandler)
  .delete(validateIdParam, deleteDriveStageHandler);
router
  .route("/:id/calendar")
  .get(validateIdParam, getDriveCalendarEventsHandler)
  .post(validateIdParam, syncPlacementDriveCalendarHandler);
router.route("/:id/calendar/export").get(validateIdParam, exportDriveCalendarIcsHandler);
router
  .route("/:id/calendar/:eventId")
  .patch(validateIdParam, updateDriveCalendarEventHandler)
  .delete(validateIdParam, cancelDriveCalendarEventHandler);
router
  .route("/:id/attendance")
  .get(validateIdParam, listDriveAttendanceHandler)
  .post(validateIdParam, markDriveAttendanceHandler);
router.route("/:id/attendance/bulk").post(validateIdParam, bulkMarkDriveAttendanceHandler);
router
  .route("/:id/attendance/:studentId")
  .get(validateIdParam, getStudentDriveAttendanceHandler)
  .patch(validateIdParam, updateDriveAttendanceHandler);

export default router;
