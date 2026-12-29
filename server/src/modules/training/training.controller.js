import { StatusCodes } from "http-status-codes";
import {
  addTrainerQualification,
  addTrainingMaterial,
  assignTrainerToBatch,
  assignTrainerToProgram,
  bulkEnrollStudentsInBatch,
  createTrainerProfile,
  createTrainingBatch,
  createTrainingModule,
  createTrainingProgram,
  createTrainingSession,
  deleteTrainingModule,
  deleteTrainingProgram,
  enrollStudentInBatch,
  exportBatchAttendanceReport,
  generateSessionQrToken,
  getBatchAttendanceSummary,
  getBatchDashboardDetails,
  getEligibleStudentsForProgram,
  getMyTrainerDashboard,
  getSessionAttendanceRoster,
  getStudentAssignmentsHistory,
  getStudentAttendanceHistory,
  getStudentBatchAssignmentDashboard,
  getStudentTrainingDashboard,
  getTrainerDashboardOverview,
  getTrainerProfileById,
  getTrainerWorkload,
  getTrainingBatchById,
  getTrainingDashboardStats,
  getTrainingProgramById,
  listAllTrainingBatches,
  listBatchSessions,
  listBatchStudents,
  listBatchFeedback,
  listProgramBatches,
  listProgramMaterials,
  listProgramModules,
  listProgramTrainers,
  listTrainers,
  listTrainingPrograms,
  markSessionAttendance,
  qrCheckInAttendance,
  removeStudentFromBatch,
  requestAttendanceCorrection,
  reviewAttendanceCorrection,
  searchTrainersWithMatch,
  submitBatchFeedback,
  transferStudentBetweenBatches,
  updateAssignmentStatus,
  updateTrainerAvailability,
  updateTrainerProfile,
  updateTrainerStatus,
  updateTrainingBatch,
  updateTrainingBatchStatus,
  updateTrainingModule,
  updateTrainingProgram,
  updateTrainingProgramStatus,
  updateTrainingSessionStatus,
  upsertTrainerSkills,
  verifyTrainerQualification,
} from "./training.service.js";

export async function createTrainingProgramHandler(req, res) {
  const result = await createTrainingProgram(req.body, req.user);
  res.status(StatusCodes.CREATED).json(result);
}

export async function listTrainingProgramsHandler(req, res) {
  const result = await listTrainingPrograms(req.query, req.user);
  res.status(StatusCodes.OK).json(result);
}

export async function getTrainingProgramByIdHandler(req, res) {
  const result = await getTrainingProgramById(req.params.id, req.user);
  res.status(StatusCodes.OK).json(result);
}

export async function updateTrainingProgramHandler(req, res) {
  const result = await updateTrainingProgram(req.params.id, req.body, req.user);
  res.status(StatusCodes.OK).json(result);
}

export async function updateTrainingProgramStatusHandler(req, res) {
  const result = await updateTrainingProgramStatus(req.params.id, req.body, req.user);
  res.status(StatusCodes.OK).json(result);
}

export async function deleteTrainingProgramHandler(req, res) {
  const result = await deleteTrainingProgram(req.params.id, req.user);
  res.status(StatusCodes.OK).json(result);
}

export async function createTrainingBatchHandler(req, res) {
  const result = await createTrainingBatch(req.params.id, req.body, req.user);
  res.status(StatusCodes.CREATED).json(result);
}

export async function listProgramBatchesHandler(req, res) {
  const result = await listProgramBatches(req.params.id, req.user);
  res.status(StatusCodes.OK).json(result);
}

export async function getTrainingBatchByIdHandler(req, res) {
  const result = await getTrainingBatchById(req.params.batchId, req.user);
  res.status(StatusCodes.OK).json(result);
}

export async function updateTrainingBatchHandler(req, res) {
  const result = await updateTrainingBatch(req.params.batchId, req.body, req.user);
  res.status(StatusCodes.OK).json(result);
}

export async function enrollStudentInBatchHandler(req, res) {
  const result = await enrollStudentInBatch(req.params.batchId, req.body, req.user);
  res.status(StatusCodes.CREATED).json(result);
}

export async function bulkEnrollStudentsInBatchHandler(req, res) {
  const result = await bulkEnrollStudentsInBatch(req.params.batchId, req.body, req.user);
  res.status(StatusCodes.OK).json(result);
}

export async function listBatchStudentsHandler(req, res) {
  const result = await listBatchStudents(req.params.batchId, req.user);
  res.status(StatusCodes.OK).json(result);
}

export async function removeStudentFromBatchHandler(req, res) {
  const result = await removeStudentFromBatch(req.params.batchId, req.params.studentId, req.user);
  res.status(StatusCodes.OK).json(result);
}

export async function assignTrainerToProgramHandler(req, res) {
  const result = await assignTrainerToProgram(req.params.id, req.body, req.user);
  res.status(StatusCodes.CREATED).json(result);
}

export async function listProgramTrainersHandler(req, res) {
  const result = await listProgramTrainers(req.params.id, req.user);
  res.status(StatusCodes.OK).json(result);
}

export async function createTrainingModuleHandler(req, res) {
  const result = await createTrainingModule(req.params.id, req.body, req.user);
  res.status(StatusCodes.CREATED).json(result);
}

export async function listProgramModulesHandler(req, res) {
  const result = await listProgramModules(req.params.id, req.user);
  res.status(StatusCodes.OK).json(result);
}

export async function updateTrainingModuleHandler(req, res) {
  const result = await updateTrainingModule(req.params.moduleId, req.body, req.user);
  res.status(StatusCodes.OK).json(result);
}

export async function deleteTrainingModuleHandler(req, res) {
  const result = await deleteTrainingModule(req.params.moduleId, req.user);
  res.status(StatusCodes.OK).json(result);
}

export async function createTrainingSessionHandler(req, res) {
  const result = await createTrainingSession(req.params.batchId, req.body, req.user);
  res.status(StatusCodes.CREATED).json(result);
}

export async function listBatchSessionsHandler(req, res) {
  const result = await listBatchSessions(req.params.batchId, req.user);
  res.status(StatusCodes.OK).json(result);
}

export async function updateTrainingSessionStatusHandler(req, res) {
  const result = await updateTrainingSessionStatus(req.params.sessionId, req.body, req.user);
  res.status(StatusCodes.OK).json(result);
}

export async function addTrainingMaterialHandler(req, res) {
  const result = await addTrainingMaterial(req.params.id, req.body, req.user);
  res.status(StatusCodes.CREATED).json(result);
}

export async function listProgramMaterialsHandler(req, res) {
  const result = await listProgramMaterials(req.params.id, req.user);
  res.status(StatusCodes.OK).json(result);
}

export async function getTrainingDashboardStatsHandler(req, res) {
  const result = await getTrainingDashboardStats(req.query, req.user);
  res.status(StatusCodes.OK).json(result);
}

export async function getStudentTrainingDashboardHandler(req, res) {
  const result = await getStudentTrainingDashboard(req.user);
  res.status(StatusCodes.OK).json(result);
}

// S12-02 Trainer Handlers
export async function createTrainerProfileHandler(req, res) {
  const result = await createTrainerProfile(req.body, req.user);
  res.status(StatusCodes.CREATED).json(result);
}

export async function listTrainersHandler(req, res) {
  const result = await listTrainers(req.query, req.user);
  res.status(StatusCodes.OK).json(result);
}

export async function getTrainerProfileByIdHandler(req, res) {
  const result = await getTrainerProfileById(req.params.id, req.user);
  res.status(StatusCodes.OK).json(result);
}

export async function updateTrainerProfileHandler(req, res) {
  const result = await updateTrainerProfile(req.params.id, req.body, req.user);
  res.status(StatusCodes.OK).json(result);
}

export async function updateTrainerStatusHandler(req, res) {
  const result = await updateTrainerStatus(req.params.id, req.body, req.user);
  res.status(StatusCodes.OK).json(result);
}

export async function addTrainerQualificationHandler(req, res) {
  const result = await addTrainerQualification(req.params.id, req.body, req.user);
  res.status(StatusCodes.CREATED).json(result);
}

export async function verifyTrainerQualificationHandler(req, res) {
  const result = await verifyTrainerQualification(req.params.id, req.params.qualificationId, req.body, req.user);
  res.status(StatusCodes.OK).json(result);
}

export async function upsertTrainerSkillsHandler(req, res) {
  const result = await upsertTrainerSkills(req.params.id, req.body, req.user);
  res.status(StatusCodes.OK).json(result);
}

export async function updateTrainerAvailabilityHandler(req, res) {
  const result = await updateTrainerAvailability(req.params.id, req.body, req.user);
  res.status(StatusCodes.OK).json(result);
}

export async function getTrainerWorkloadHandler(req, res) {
  const result = await getTrainerWorkload(req.params.id, req.user);
  res.status(StatusCodes.OK).json(result);
}

export async function getTrainerDashboardOverviewHandler(req, res) {
  const result = await getTrainerDashboardOverview(req.query, req.user);
  res.status(StatusCodes.OK).json(result);
}

export async function searchTrainersWithMatchHandler(req, res) {
  const result = await searchTrainersWithMatch(req.query, req.user);
  res.status(StatusCodes.OK).json(result);
}

export async function getMyTrainerDashboardHandler(req, res) {
  const result = await getMyTrainerDashboard(req.user);
  res.status(StatusCodes.OK).json(result);
}

// S12-03 Batch Management Handlers
export async function listAllTrainingBatchesHandler(req, res) {
  const result = await listAllTrainingBatches(req.query, req.user);
  res.status(StatusCodes.OK).json(result);
}

export async function updateTrainingBatchStatusHandler(req, res) {
  const result = await updateTrainingBatchStatus(req.params.batchId, req.body, req.user);
  res.status(StatusCodes.OK).json(result);
}

export async function transferStudentBetweenBatchesHandler(req, res) {
  const result = await transferStudentBetweenBatches(req.params.batchId, req.body, req.user);
  res.status(StatusCodes.OK).json(result);
}

export async function getEligibleStudentsForProgramHandler(req, res) {
  const result = await getEligibleStudentsForProgram(req.params.id, req.query, req.user);
  res.status(StatusCodes.OK).json(result);
}

export async function assignTrainerToBatchHandler(req, res) {
  const result = await assignTrainerToBatch(req.params.batchId, req.body, req.user);
  res.status(StatusCodes.CREATED).json(result);
}

export async function getBatchDashboardDetailsHandler(req, res) {
  const result = await getBatchDashboardDetails(req.params.batchId, req.user);
  res.status(StatusCodes.OK).json(result);
}

// S12-04 Student Batch Assignment Handlers
export async function getStudentBatchAssignmentDashboardHandler(req, res) {
  const result = await getStudentBatchAssignmentDashboard(req.query, req.user);
  res.status(StatusCodes.OK).json(result);
}

export async function getStudentAssignmentsHistoryHandler(req, res) {
  const result = await getStudentAssignmentsHistory(req.params.studentId, req.user);
  res.status(StatusCodes.OK).json(result);
}

export async function updateAssignmentStatusHandler(req, res) {
  const result = await updateAssignmentStatus(req.params.enrollmentId, req.body, req.user);
  res.status(StatusCodes.OK).json(result);
}

// S12-05 Training Attendance Handlers
export async function getSessionAttendanceRosterHandler(req, res) {
  const result = await getSessionAttendanceRoster(req.params.sessionId, req.user);
  res.status(StatusCodes.OK).json(result);
}

export async function markSessionAttendanceHandler(req, res) {
  const result = await markSessionAttendance(req.params.sessionId, req.body, req.user);
  res.status(StatusCodes.OK).json(result);
}

export async function requestAttendanceCorrectionHandler(req, res) {
  const result = await requestAttendanceCorrection(req.params.attendanceId, req.body, req.user);
  res.status(StatusCodes.CREATED).json(result);
}

export async function reviewAttendanceCorrectionHandler(req, res) {
  const result = await reviewAttendanceCorrection(
    req.params.attendanceId,
    req.params.correctionId,
    req.body,
    req.user
  );
  res.status(StatusCodes.OK).json(result);
}

export async function getBatchAttendanceSummaryHandler(req, res) {
  const result = await getBatchAttendanceSummary(req.params.batchId, req.query, req.user);
  res.status(StatusCodes.OK).json(result);
}

export async function getStudentAttendanceHistoryHandler(req, res) {
  const result = await getStudentAttendanceHistory(req.params.studentId, req.query, req.user);
  res.status(StatusCodes.OK).json(result);
}

export async function exportBatchAttendanceReportHandler(req, res) {
  const result = await exportBatchAttendanceReport(req.params.batchId, req.query, req.user);
  res.status(StatusCodes.OK).json(result);
}

export async function generateSessionQrTokenHandler(req, res) {
  const result = await generateSessionQrToken(req.params.sessionId, req.body, req.user);
  res.status(StatusCodes.OK).json(result);
}

export async function qrCheckInAttendanceHandler(req, res) {
  const result = await qrCheckInAttendance(req.body, req.user);
  res.status(StatusCodes.OK).json(result);
}

export async function submitBatchFeedbackHandler(req, res) {
  const result = await submitBatchFeedback(req.params.batchId, req.body, req.user);
  res.status(StatusCodes.CREATED).json(result);
}

export async function listBatchFeedbackHandler(req, res) {
  const result = await listBatchFeedback(req.params.batchId, req.user);
  res.status(StatusCodes.OK).json(result);
}
