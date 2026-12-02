import { StatusCodes } from "http-status-codes";
import {
  activateScoringConfig,
  archiveScoringConfig,
  createScoringConfig,
  finalizeScorecard,
  getActiveScoringConfig,
  getApplicationScoreSummary,
  getSessionScorecards,
  reopenScorecard,
  saveOrSubmitScorecard,
} from "./interviewScoring.service.js";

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
  return res.status(status).json({
    error: error?.message || "Interview scoring operation failed",
    msg: error?.message,
  });
}

export async function createScoringConfigHandler(req, res) {
  try {
    const config = await createScoringConfig(req.params.examId, req.body || {}, buildActor(req));
    res.status(StatusCodes.CREATED).json({ msg: "Scoring configuration created", config });
  } catch (error) {
    handleError(res, error);
  }
}

export async function activateScoringConfigHandler(req, res) {
  try {
    const config = await activateScoringConfig(req.params.configId, buildActor(req));
    res.status(StatusCodes.OK).json({ msg: "Scoring configuration activated", config });
  } catch (error) {
    handleError(res, error);
  }
}

export async function archiveScoringConfigHandler(req, res) {
  try {
    const config = await archiveScoringConfig(req.params.configId, buildActor(req));
    res.status(StatusCodes.OK).json({ msg: "Scoring configuration archived", config });
  } catch (error) {
    handleError(res, error);
  }
}

export async function getActiveScoringConfigHandler(req, res) {
  try {
    const config = await getActiveScoringConfig(req.params.examId, buildActor(req));
    res.status(StatusCodes.OK).json({ config });
  } catch (error) {
    handleError(res, error);
  }
}

export async function saveOrSubmitScorecardHandler(req, res) {
  try {
    const result = await saveOrSubmitScorecard(req.params.sessionId, req.body || {}, buildActor(req));
    res.status(result.idempotent_replay ? StatusCodes.OK : StatusCodes.CREATED).json({
      msg: result.idempotent_replay ? "Scorecard retrieved (idempotent replay)" : "Scorecard saved",
      ...result,
    });
  } catch (error) {
    handleError(res, error);
  }
}

export async function finalizeScorecardHandler(req, res) {
  try {
    const result = await finalizeScorecard(req.params.scorecardId, req.body || {}, buildActor(req));
    res.status(StatusCodes.OK).json({
      msg: result.idempotent_replay ? "Scorecard already finalized" : "Scorecard finalized",
      ...result,
    });
  } catch (error) {
    handleError(res, error);
  }
}

export async function reopenScorecardHandler(req, res) {
  try {
    const scorecard = await reopenScorecard(req.params.scorecardId, req.body || {}, buildActor(req));
    res.status(StatusCodes.OK).json({ msg: "Scorecard reopened", scorecard });
  } catch (error) {
    handleError(res, error);
  }
}

export async function getSessionScorecardsHandler(req, res) {
  try {
    const result = await getSessionScorecards(req.params.sessionId, buildActor(req));
    res.status(StatusCodes.OK).json(result);
  } catch (error) {
    handleError(res, error);
  }
}

export async function getApplicationScoreSummaryHandler(req, res) {
  try {
    const result = await getApplicationScoreSummary(req.params.applicationId, buildActor(req));
    res.status(StatusCodes.OK).json(result);
  } catch (error) {
    handleError(res, error);
  }
}
