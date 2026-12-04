import { StatusCodes } from "http-status-codes";
import {
  compareStudentAttempts,
  exportSectionPerformanceCsv,
  getAdminSectionPerformance,
  getStudentSectionPerformance,
} from "./sectionPerformance.service.js";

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
    msg: err.message || "Unexpected section performance error",
    code: err.code || null,
  });
}

export async function getStudentSectionPerformanceHandler(req, res) {
  try {
    const data = await getStudentSectionPerformance(req.query || {}, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, ...data });
  } catch (err) {
    handleError(res, err);
  }
}

export async function compareStudentAttemptsHandler(req, res) {
  try {
    const data = await compareStudentAttempts(req.body?.attempt_ids || [], actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, ...data });
  } catch (err) {
    handleError(res, err);
  }
}

export async function getAdminSectionPerformanceHandler(req, res) {
  try {
    const data = await getAdminSectionPerformance(req.query || {}, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, ...data });
  } catch (err) {
    handleError(res, err);
  }
}

export async function exportSectionPerformanceHandler(req, res) {
  try {
    const csv = await exportSectionPerformanceCsv(req.query || {}, actorFromReq(req));
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", 'attachment; filename="section-performance-report.csv"');
    res.status(StatusCodes.OK).send(csv);
  } catch (err) {
    handleError(res, err);
  }
}
