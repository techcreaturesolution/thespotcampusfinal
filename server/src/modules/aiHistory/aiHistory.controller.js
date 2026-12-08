import { StatusCodes } from "http-status-codes";
import {
  exportMyAiHistoryCsv,
  getAdminAiHistoryAnalytics,
  getMyAiHistory,
  getMyAiUsageHistory,
} from "./aiHistory.service.js";

function actorFromReq(req) {
  return {
    userId: req.user?.userId || null,
    role: req.user?.role || null,
    instituteId: req.user?.instituteId || req.user?.collegeId || null,
    collegeId: req.user?.collegeId || req.user?.instituteId || null,
  };
}

export const getMyAiHistoryHandler = async (req, res) => {
  const data = await getMyAiHistory(actorFromReq(req), req.query);
  return res.status(StatusCodes.OK).json(data);
};

export const getMyAiUsageHistoryHandler = async (req, res) => {
  const data = await getMyAiUsageHistory(actorFromReq(req), req.query);
  return res.status(StatusCodes.OK).json(data);
};

export const exportMyAiHistoryHandler = async (req, res) => {
  const csv = await exportMyAiHistoryCsv(actorFromReq(req));
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", 'attachment; filename="my-ai-history.csv"');
  return res.status(StatusCodes.OK).send(csv);
};

export const getAdminAiHistoryAnalyticsHandler = async (req, res) => {
  const data = await getAdminAiHistoryAnalytics(actorFromReq(req), req.query);
  return res.status(StatusCodes.OK).json(data);
};
