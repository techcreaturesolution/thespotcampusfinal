import { StatusCodes } from "http-status-codes";
import {
  exportStudentImprovementReport,
  getStudentImprovementReport,
} from "./improvementReport.service.js";

function actorFromReq(req) {
  return {
    userId: req.user?.userId || req.user?.id || null,
    role: req.user?.role || null,
    instituteId: req.user?.instituteId || req.user?.institute_id || null,
    collegeId: req.user?.collegeId || req.user?.college_id || null,
  };
}

export async function getStudentImprovementReportHandler(req, res) {
  try {
    const data = await getStudentImprovementReport(req.query || {}, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, ...data });
  } catch (err) {
    res.status(err.statusCode || StatusCodes.INTERNAL_SERVER_ERROR).json({
      success: false,
      msg: err.message || "Failed to load student improvement report",
      code: err.code || null,
    });
  }
}

export async function exportStudentImprovementReportHandler(req, res) {
  try {
    const exported = await exportStudentImprovementReport(req.query || {}, actorFromReq(req));
    res.setHeader("Content-Type", exported.contentType);
    res.setHeader("Content-Disposition", `attachment; filename="${exported.filename}"`);
    res.status(StatusCodes.OK).send(exported.buffer);
  } catch (err) {
    res.status(err.statusCode || StatusCodes.INTERNAL_SERVER_ERROR).json({
      success: false,
      msg: err.message || "Failed to export student improvement report",
      code: err.code || null,
    });
  }
}
