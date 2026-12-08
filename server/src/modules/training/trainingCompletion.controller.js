import { StatusCodes } from "http-status-codes";
import {
  addTrainerProgressRemark,
  approveOrRejectCompletion,
  calculateAndPersistStudentProgress,
  getCompletionDashboardAndReports,
  getCompletionRule,
  getMyTrainingProgress,
  updateModuleProgress,
  upsertCompletionRule,
} from "./trainingCompletion.service.js";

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
    msg: err.message || "Unexpected training completion error",
    code: err.code || null,
  });
}

export async function getCompletionRuleHandler(req, res) {
  try {
    const rule = await getCompletionRule(req.params.programId, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, rule });
  } catch (err) {
    handleError(res, err);
  }
}

export async function upsertCompletionRuleHandler(req, res) {
  try {
    const rule = await upsertCompletionRule(req.params.programId, req.body || {}, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, rule });
  } catch (err) {
    handleError(res, err);
  }
}

export async function updateModuleProgressHandler(req, res) {
  try {
    const data = await updateModuleProgress(
      req.params.studentId,
      req.params.moduleId,
      req.body || {},
      actorFromReq(req),
    );
    res.status(StatusCodes.OK).json({ success: true, ...data });
  } catch (err) {
    handleError(res, err);
  }
}

export async function recalculateStudentProgressHandler(req, res) {
  try {
    const progress = await calculateAndPersistStudentProgress({
      studentId: req.body?.student_id,
      programId: req.body?.program_id,
      batchId: req.body?.batch_id,
      actor: actorFromReq(req),
    });
    res.status(StatusCodes.OK).json({ success: true, progress });
  } catch (err) {
    handleError(res, err);
  }
}

export async function approveOrRejectCompletionHandler(req, res) {
  try {
    const progress = await approveOrRejectCompletion(req.params.id, req.body || {}, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, progress });
  } catch (err) {
    handleError(res, err);
  }
}

export async function addTrainerRemarkHandler(req, res) {
  try {
    const progress = await addTrainerProgressRemark(
      req.params.id,
      req.body?.remark || "",
      actorFromReq(req),
    );
    res.status(StatusCodes.OK).json({ success: true, progress });
  } catch (err) {
    handleError(res, err);
  }
}

export async function getMyTrainingProgressHandler(req, res) {
  try {
    const data = await getMyTrainingProgress(actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, ...data });
  } catch (err) {
    handleError(res, err);
  }
}

export async function getCompletionDashboardHandler(req, res) {
  try {
    const data = await getCompletionDashboardAndReports(req.query || {}, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, ...data });
  } catch (err) {
    handleError(res, err);
  }
}
