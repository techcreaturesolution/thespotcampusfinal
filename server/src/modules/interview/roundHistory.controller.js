import { StatusCodes } from "http-status-codes";
import {
  exportApplicationRoundHistoryCsv,
  getApplicationRoundHistory,
  getStageRoundHistory,
} from "./roundHistory.service.js";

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
    error: error?.message || "Round history operation failed",
    msg: error?.message,
  });
}

export async function getApplicationRoundHistoryHandler(req, res) {
  try {
    const result = await getApplicationRoundHistory(
      req.params.applicationId,
      req.query || {},
      buildActor(req),
    );
    res.status(StatusCodes.OK).json(result);
  } catch (error) {
    handleError(res, error);
  }
}

export async function getStageRoundHistoryHandler(req, res) {
  try {
    const result = await getStageRoundHistory(req.params.stageId, req.query || {}, buildActor(req));
    res.status(StatusCodes.OK).json(result);
  } catch (error) {
    handleError(res, error);
  }
}

export async function exportApplicationRoundHistoryHandler(req, res) {
  try {
    const { filename, csv } = await exportApplicationRoundHistoryCsv(
      req.params.applicationId,
      req.query || {},
      buildActor(req),
    );
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    res.status(StatusCodes.OK).send(csv);
  } catch (error) {
    handleError(res, error);
  }
}
