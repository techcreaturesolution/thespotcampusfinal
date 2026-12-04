import { StatusCodes } from "http-status-codes";
import {
  exportStudentPracticeHistory,
  getStudentPracticeHistory,
} from "./practiceHistory.service.js";

function actorFromReq(req) {
  return {
    userId: req.user?.userId || req.user?.id || null,
    role: req.user?.role || null,
    instituteId: req.user?.instituteId || req.user?.institute_id || null,
    collegeId: req.user?.collegeId || req.user?.college_id || null,
  };
}

export async function getStudentPracticeHistoryHandler(req, res) {
  try {
    const data = await getStudentPracticeHistory(req.query || {}, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, ...data });
  } catch (err) {
    res.status(err.statusCode || StatusCodes.INTERNAL_SERVER_ERROR).json({
      success: false,
      msg: err.message || "Failed to load practice history",
      code: err.code || null,
    });
  }
}

export async function exportStudentPracticeHistoryHandler(req, res) {
  try {
    const exported = await exportStudentPracticeHistory(req.query || {}, actorFromReq(req));
    res.setHeader("Content-Type", exported.contentType);
    res.setHeader("Content-Disposition", `attachment; filename="${exported.filename}"`);
    res.status(StatusCodes.OK).send(exported.buffer);
  } catch (err) {
    res.status(err.statusCode || StatusCodes.INTERNAL_SERVER_ERROR).json({
      success: false,
      msg: err.message || "Failed to export practice history",
      code: err.code || null,
    });
  }
}
