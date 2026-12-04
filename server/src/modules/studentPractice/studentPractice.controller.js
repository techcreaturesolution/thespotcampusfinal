import { StatusCodes } from "http-status-codes";
import { getConsolidatedStudentPracticeDashboard } from "./studentPractice.service.js";

function actorFromReq(req) {
  return {
    userId: req.user?.userId || req.user?.id || null,
    role: req.user?.role || null,
    instituteId: req.user?.instituteId || req.user?.institute_id || null,
    collegeId: req.user?.collegeId || req.user?.college_id || null,
  };
}

export async function getStudentPracticeDashboardHandler(req, res) {
  try {
    const data = await getConsolidatedStudentPracticeDashboard(req.query || {}, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, ...data });
  } catch (err) {
    res.status(err.statusCode || StatusCodes.INTERNAL_SERVER_ERROR).json({
      success: false,
      msg: err.message || "Failed to load student practice dashboard",
      code: err.code || null,
    });
  }
}
