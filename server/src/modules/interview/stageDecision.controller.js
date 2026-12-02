import { StatusCodes } from "http-status-codes";
import {
  activateDecisionConfig,
  approveStageDecision,
  bulkCalculateStageDecisions,
  calculateStageDecision,
  createDecisionConfig,
  finalizeStageDecision,
  getApplicationDecision,
  getApplicationDecisionHistory,
  getStageDecisionsDashboard,
  overrideStageDecision,
  reopenStageDecision,
} from "./stageDecision.service.js";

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
    error: error?.message || "Decision operation failed",
    msg: error?.message,
  });
}

export async function createDecisionConfigHandler(req, res) {
  try {
    const config = await createDecisionConfig(req.params.stageId, req.body || {}, buildActor(req));
    res.status(StatusCodes.CREATED).json({ msg: "Decision configuration created", config });
  } catch (error) {
    handleError(res, error);
  }
}

export async function activateDecisionConfigHandler(req, res) {
  try {
    const config = await activateDecisionConfig(req.params.configId, buildActor(req));
    res.status(StatusCodes.OK).json({ msg: "Decision configuration activated", config });
  } catch (error) {
    handleError(res, error);
  }
}

export async function getApplicationDecisionHandler(req, res) {
  try {
    const decision = await getApplicationDecision(req.params.applicationId, req.query || {}, buildActor(req));
    res.status(StatusCodes.OK).json({ decision });
  } catch (error) {
    handleError(res, error);
  }
}

export async function calculateStageDecisionHandler(req, res) {
  try {
    const result = await calculateStageDecision(req.params.applicationId, req.body || {}, buildActor(req));
    res.status(result.idempotent_replay ? StatusCodes.OK : StatusCodes.CREATED).json({
      msg: result.idempotent_replay ? "Decision retrieved (idempotent replay)" : "Decision calculated",
      ...result,
    });
  } catch (error) {
    handleError(res, error);
  }
}

export async function approveStageDecisionHandler(req, res) {
  try {
    const decision = await approveStageDecision(req.params.applicationId, req.body || {}, buildActor(req));
    res.status(StatusCodes.OK).json({ msg: "Decision approved", decision });
  } catch (error) {
    handleError(res, error);
  }
}

export async function finalizeStageDecisionHandler(req, res) {
  try {
    const result = await finalizeStageDecision(req.params.applicationId, req.body || {}, buildActor(req));
    res.status(StatusCodes.OK).json({
      msg: result.idempotent_replay ? "Decision already finalized" : "Decision finalized",
      ...result,
    });
  } catch (error) {
    handleError(res, error);
  }
}

export async function overrideStageDecisionHandler(req, res) {
  try {
    const decision = await overrideStageDecision(req.params.applicationId, req.body || {}, buildActor(req));
    res.status(StatusCodes.OK).json({ msg: "Decision overridden", decision });
  } catch (error) {
    handleError(res, error);
  }
}

export async function reopenStageDecisionHandler(req, res) {
  try {
    const decision = await reopenStageDecision(req.params.applicationId, req.body || {}, buildActor(req));
    res.status(StatusCodes.OK).json({ msg: "Decision reopened", decision });
  } catch (error) {
    handleError(res, error);
  }
}

export async function getApplicationDecisionHistoryHandler(req, res) {
  try {
    const result = await getApplicationDecisionHistory(
      req.params.applicationId,
      req.query || {},
      buildActor(req),
    );
    res.status(StatusCodes.OK).json(result);
  } catch (error) {
    handleError(res, error);
  }
}

export async function getStageDecisionsDashboardHandler(req, res) {
  try {
    const result = await getStageDecisionsDashboard(req.params.stageId, req.query || {}, buildActor(req));
    res.status(StatusCodes.OK).json(result);
  } catch (error) {
    handleError(res, error);
  }
}

export async function bulkCalculateStageDecisionsHandler(req, res) {
  try {
    const result = await bulkCalculateStageDecisions(req.params.stageId, req.body || {}, buildActor(req));
    res.status(StatusCodes.OK).json({ msg: "Bulk decision calculation completed", ...result });
  } catch (error) {
    handleError(res, error);
  }
}
