import { StatusCodes } from "http-status-codes";
import {
  getUnifiedAttemptResult,
  getUnifiedAttemptState,
  launchUnifiedAssessment,
  saveUnifiedAnswers,
  submitUnifiedAttempt,
} from "./examIntegration.service.js";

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
    msg: err.message || "Unexpected exam integration error",
    code: err.code || null,
  });
}

export async function launchUnifiedAssessmentHandler(req, res) {
  try {
    const data = await launchUnifiedAssessment(
      req.params.sourceType,
      req.params.sourceId,
      req.body || {},
      actorFromReq(req),
    );
    res.status(StatusCodes.OK).json({ success: true, ...data });
  } catch (err) {
    handleError(res, err);
  }
}

export async function getUnifiedAttemptStateHandler(req, res) {
  try {
    const data = await getUnifiedAttemptState(req.params.attemptId, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, ...data });
  } catch (err) {
    handleError(res, err);
  }
}

export async function saveUnifiedAnswersHandler(req, res) {
  try {
    const data = await saveUnifiedAnswers(
      req.params.attemptId,
      req.body?.answers || [],
      actorFromReq(req),
    );
    res.status(StatusCodes.OK).json({ success: true, ...data });
  } catch (err) {
    handleError(res, err);
  }
}

export async function submitUnifiedAttemptHandler(req, res) {
  try {
    const data = await submitUnifiedAttempt(
      req.params.attemptId,
      req.body?.answers || [],
      actorFromReq(req),
    );
    res.status(StatusCodes.OK).json({ success: true, ...data });
  } catch (err) {
    handleError(res, err);
  }
}

export async function getUnifiedAttemptResultHandler(req, res) {
  try {
    const data = await getUnifiedAttemptResult(req.params.attemptId, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, result: data });
  } catch (err) {
    handleError(res, err);
  }
}
