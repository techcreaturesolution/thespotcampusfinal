import { StatusCodes } from "http-status-codes";
import {
  createOrConfigureTechnicalInterviewRound,
  getStudentTechnicalInterviewOverview,
  getTechnicalInterviewDashboardStats,
  manualOverrideInterviewResult,
  markInterviewAttendance,
  publishTechnicalInterviewResults,
  rescheduleOrCancelInterviewSession,
  scheduleTechnicalInterviewSession,
  submitTechnicalEvaluation,
} from "./technicalInterview.service.js";

function buildActor(req) {
  return {
    userId: req.user?.userId || req.user?.id || null,
    role: req.user?.role || null,
    instituteId: req.user?.instituteId || req.user?.collegeId || req.user?.college_id || null,
    companyId: req.user?.companyId || req.user?.company_id || null,
  };
}

function handleError(res, error) {
  const status = error?.statusCode || StatusCodes.INTERNAL_SERVER_ERROR;
  return res.status(status).json({ error: error?.message || "Technical interview operation failed", msg: error?.message });
}

export async function createTechInterviewRoundHandler(req, res) {
  try {
    const exam = await createOrConfigureTechnicalInterviewRound(req.body || {}, buildActor(req));
    res.status(StatusCodes.CREATED).json({ msg: "Technical interview round configured", exam });
  } catch (error) {
    handleError(res, error);
  }
}

export async function scheduleTechInterviewHandler(req, res) {
  try {
    const session = await scheduleTechnicalInterviewSession(req.params.examId, req.body || {}, buildActor(req));
    res.status(StatusCodes.CREATED).json({ msg: "Technical interview scheduled", session });
  } catch (error) {
    handleError(res, error);
  }
}

export async function rescheduleOrCancelTechInterviewHandler(req, res) {
  try {
    const session = await rescheduleOrCancelInterviewSession(req.params.sessionId, req.body || {}, buildActor(req));
    res.status(StatusCodes.OK).json({ msg: "Technical interview session updated", session });
  } catch (error) {
    handleError(res, error);
  }
}

export async function markTechInterviewAttendanceHandler(req, res) {
  try {
    const session = await markInterviewAttendance(req.params.sessionId, req.body || {}, buildActor(req));
    res.status(StatusCodes.OK).json({ msg: "Attendance marked", session });
  } catch (error) {
    handleError(res, error);
  }
}

export async function submitTechInterviewEvaluationHandler(req, res) {
  try {
    const session = await submitTechnicalEvaluation(req.params.sessionId, req.body || {}, buildActor(req));
    res.status(StatusCodes.OK).json({ msg: "Evaluation submitted", session });
  } catch (error) {
    handleError(res, error);
  }
}

export async function publishTechInterviewResultsHandler(req, res) {
  try {
    const result = await publishTechnicalInterviewResults(req.params.examId, buildActor(req));
    res.status(StatusCodes.OK).json({ msg: "Technical interview results published", ...result });
  } catch (error) {
    handleError(res, error);
  }
}

export async function getTechInterviewStatsHandler(req, res) {
  try {
    const data = await getTechnicalInterviewDashboardStats(req.params.examId, buildActor(req));
    res.status(StatusCodes.OK).json(data);
  } catch (error) {
    handleError(res, error);
  }
}

export async function getStudentTechInterviewOverviewHandler(req, res) {
  try {
    const data = await getStudentTechnicalInterviewOverview(
      req.params.examId,
      { applicationId: req.query?.applicationId || null },
      buildActor(req),
    );
    res.status(StatusCodes.OK).json(data);
  } catch (error) {
    handleError(res, error);
  }
}

export async function manualOverrideInterviewHandler(req, res) {
  try {
    const session = await manualOverrideInterviewResult(req.params.sessionId, req.body || {}, buildActor(req));
    res.status(StatusCodes.OK).json({ msg: "Interview result overridden", session });
  } catch (error) {
    handleError(res, error);
  }
}
