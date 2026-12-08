import { StatusCodes } from "http-status-codes";
import {
  exportTrainingAnalyticsReport,
  getBatchAnalytics,
  getProgramAnalytics,
  getStudentTrainingAnalytics,
  getTrainerWorkloadAnalytics,
  getTrainingAnalyticsOverview,
  getTrainingTrendsAndInsights,
} from "./trainingAnalytics.service.js";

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
    msg: err.message || "Unexpected training analytics error",
    code: err.code || null,
  });
}

export async function getTrainingAnalyticsOverviewHandler(req, res) {
  try {
    const data = await getTrainingAnalyticsOverview(req.query || {}, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, ...data });
  } catch (err) {
    handleError(res, err);
  }
}

export async function getProgramAnalyticsHandler(req, res) {
  try {
    const data = await getProgramAnalytics(req.query || {}, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, ...data });
  } catch (err) {
    handleError(res, err);
  }
}

export async function getBatchAnalyticsHandler(req, res) {
  try {
    const data = await getBatchAnalytics(req.query || {}, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, ...data });
  } catch (err) {
    handleError(res, err);
  }
}

export async function getStudentTrainingAnalyticsHandler(req, res) {
  try {
    const data = await getStudentTrainingAnalytics(req.query || {}, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, ...data });
  } catch (err) {
    handleError(res, err);
  }
}

export async function getTrainerWorkloadAnalyticsHandler(req, res) {
  try {
    const data = await getTrainerWorkloadAnalytics(req.query || {}, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, ...data });
  } catch (err) {
    handleError(res, err);
  }
}

export async function getTrainingTrendsAndInsightsHandler(req, res) {
  try {
    const data = await getTrainingTrendsAndInsights(req.query || {}, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, ...data });
  } catch (err) {
    handleError(res, err);
  }
}

export async function exportTrainingAnalyticsReportHandler(req, res) {
  try {
    const { filename, csv } = await exportTrainingAnalyticsReport(req.query || {}, actorFromReq(req));
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    res.status(StatusCodes.OK).send(csv);
  } catch (err) {
    handleError(res, err);
  }
}
