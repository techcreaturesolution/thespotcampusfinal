import { StatusCodes } from "http-status-codes";
import {
  assignEvaluator,
  autoAssignEvaluators,
  bulkAssignEvaluators,
  getEvaluatorAssignmentsForActor,
  getManagerAssignmentDashboard,
  reassignEvaluator,
  respondToEvaluatorAssignment,
} from "./evaluatorAssignment.service.js";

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
  return res.status(status).json({ error: error?.message || "Evaluator assignment failed", msg: error?.message });
}

export async function assignEvaluatorHandler(req, res) {
  try {
    const assignment = await assignEvaluator(req.params.examId, req.body || {}, buildActor(req));
    res.status(StatusCodes.CREATED).json({ msg: "Evaluator assigned", assignment });
  } catch (error) {
    handleError(res, error);
  }
}

export async function bulkAssignEvaluatorsHandler(req, res) {
  try {
    const result = await bulkAssignEvaluators(req.params.examId, req.body || {}, buildActor(req));
    res.status(StatusCodes.OK).json({ msg: "Bulk evaluator assignment completed", ...result });
  } catch (error) {
    handleError(res, error);
  }
}

export async function autoAssignEvaluatorsHandler(req, res) {
  try {
    const result = await autoAssignEvaluators(req.params.examId, req.body || {}, buildActor(req));
    res.status(StatusCodes.OK).json({ msg: "Auto evaluator assignment completed", ...result });
  } catch (error) {
    handleError(res, error);
  }
}

export async function getManagerAssignmentDashboardHandler(req, res) {
  try {
    const data = await getManagerAssignmentDashboard(req.params.examId, buildActor(req));
    res.status(StatusCodes.OK).json(data);
  } catch (error) {
    handleError(res, error);
  }
}

export async function getMyEvaluatorAssignmentsHandler(req, res) {
  try {
    const data = await getEvaluatorAssignmentsForActor(buildActor(req), {
      status: req.query?.status || null,
      examId: req.query?.examId || null,
    });
    res.status(StatusCodes.OK).json(data);
  } catch (error) {
    handleError(res, error);
  }
}

export async function respondAssignmentHandler(req, res) {
  try {
    const assignment = await respondToEvaluatorAssignment(req.params.assignmentId, req.body || {}, buildActor(req));
    res.status(StatusCodes.OK).json({ msg: "Assignment response recorded", assignment });
  } catch (error) {
    handleError(res, error);
  }
}

export async function reassignEvaluatorHandler(req, res) {
  try {
    const result = await reassignEvaluator(req.params.assignmentId, req.body || {}, buildActor(req));
    res.status(StatusCodes.OK).json({ msg: "Evaluator reassigned", ...result });
  } catch (error) {
    handleError(res, error);
  }
}
