import { StatusCodes } from "http-status-codes";
import {
  advanceCandidate,
  approveAdvancement,
  bulkAdvanceStageCandidates,
  getApplicationAdvancement,
  getApplicationStageHistory,
  getStageAdvancementStatus,
  rejectAdvancement,
  reopenAdvancement,
} from "./candidateAdvancement.service.js";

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
    error: error?.message || "Candidate advancement operation failed",
    msg: error?.message,
  });
}

export async function getApplicationAdvancementHandler(req, res) {
  try {
    const advancement = await getApplicationAdvancement(
      req.params.applicationId,
      req.query || {},
      buildActor(req),
    );
    res.status(StatusCodes.OK).json({ advancement });
  } catch (error) {
    handleError(res, error);
  }
}

export async function advanceCandidateHandler(req, res) {
  try {
    const result = await advanceCandidate(req.params.applicationId, req.body || {}, buildActor(req));
    res.status(result.idempotent_replay || result.blocked ? StatusCodes.OK : StatusCodes.CREATED).json({
      msg: result.blocked
        ? "Candidate advancement blocked"
        : result.idempotent_replay
          ? "Advancement retrieved (idempotent replay)"
          : "Candidate advancement processed",
      ...result,
    });
  } catch (error) {
    handleError(res, error);
  }
}

export async function approveAdvancementHandler(req, res) {
  try {
    const result = await approveAdvancement(req.params.applicationId, req.body || {}, buildActor(req));
    res.status(StatusCodes.OK).json({ msg: "Advancement approved", ...result });
  } catch (error) {
    handleError(res, error);
  }
}

export async function rejectAdvancementHandler(req, res) {
  try {
    const advancement = await rejectAdvancement(req.params.applicationId, req.body || {}, buildActor(req));
    res.status(StatusCodes.OK).json({ msg: "Advancement rejected", advancement });
  } catch (error) {
    handleError(res, error);
  }
}

export async function reopenAdvancementHandler(req, res) {
  try {
    const advancement = await reopenAdvancement(req.params.applicationId, req.body || {}, buildActor(req));
    res.status(StatusCodes.OK).json({ msg: "Advancement reopened", advancement });
  } catch (error) {
    handleError(res, error);
  }
}

export async function getApplicationStageHistoryHandler(req, res) {
  try {
    const result = await getApplicationStageHistory(req.params.applicationId, buildActor(req));
    res.status(StatusCodes.OK).json(result);
  } catch (error) {
    handleError(res, error);
  }
}

export async function getStageAdvancementStatusHandler(req, res) {
  try {
    const result = await getStageAdvancementStatus(req.params.stageId, req.query || {}, buildActor(req));
    res.status(StatusCodes.OK).json(result);
  } catch (error) {
    handleError(res, error);
  }
}

export async function bulkAdvanceStageCandidatesHandler(req, res) {
  try {
    const result = await bulkAdvanceStageCandidates(req.params.stageId, req.body || {}, buildActor(req));
    res.status(StatusCodes.OK).json({ msg: "Bulk advancement completed", ...result });
  } catch (error) {
    handleError(res, error);
  }
}
