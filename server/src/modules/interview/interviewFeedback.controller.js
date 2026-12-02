import { StatusCodes } from "http-status-codes";
import {
  configureFeedbackTemplate,
  consolidatePanelFeedback,
  getManagerFeedbackDashboard,
  getStudentPublishedFeedback,
  publishFeedback,
  reviewFeedback,
  saveOrSubmitFeedback,
} from "./interviewFeedback.service.js";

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
  return res.status(status).json({ error: error?.message || "Feedback operation failed", msg: error?.message });
}

export async function configureFeedbackTemplateHandler(req, res) {
  try {
    const template = await configureFeedbackTemplate(req.params.examId, req.body || {}, buildActor(req));
    res.status(StatusCodes.OK).json({ msg: "Feedback template updated", feedback_template: template });
  } catch (error) {
    handleError(res, error);
  }
}

export async function saveOrSubmitFeedbackHandler(req, res) {
  try {
    const result = await saveOrSubmitFeedback(req.params.sessionId, req.body || {}, buildActor(req));
    res.status(result.idempotent_replay ? StatusCodes.OK : StatusCodes.CREATED).json({
      msg: result.idempotent_replay ? "Feedback retrieved (idempotent replay)" : "Feedback saved",
      ...result,
    });
  } catch (error) {
    handleError(res, error);
  }
}

export async function reviewFeedbackHandler(req, res) {
  try {
    const feedback = await reviewFeedback(req.params.feedbackId, req.body || {}, buildActor(req));
    res.status(StatusCodes.OK).json({ msg: "Feedback reviewed", feedback });
  } catch (error) {
    handleError(res, error);
  }
}

export async function publishFeedbackHandler(req, res) {
  try {
    const feedback = await publishFeedback(req.params.feedbackId, req.body || {}, buildActor(req));
    res.status(StatusCodes.OK).json({ msg: "Feedback published", feedback });
  } catch (error) {
    handleError(res, error);
  }
}

export async function consolidatePanelFeedbackHandler(req, res) {
  try {
    const feedback = await consolidatePanelFeedback(req.params.sessionId, req.body || {}, buildActor(req));
    res.status(StatusCodes.CREATED).json({ msg: "Panel feedback consolidated", feedback });
  } catch (error) {
    handleError(res, error);
  }
}

export async function getManagerFeedbackDashboardHandler(req, res) {
  try {
    const data = await getManagerFeedbackDashboard(req.params.examId, buildActor(req));
    res.status(StatusCodes.OK).json(data);
  } catch (error) {
    handleError(res, error);
  }
}

export async function getStudentPublishedFeedbackHandler(req, res) {
  try {
    const data = await getStudentPublishedFeedback(req.params.sessionId, buildActor(req));
    res.status(StatusCodes.OK).json(data);
  } catch (error) {
    handleError(res, error);
  }
}
