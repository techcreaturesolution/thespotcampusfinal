import { StatusCodes } from "http-status-codes";
import {
  addOrImportQuestionsToTrainingAssessment,
  assignTrainingAssessment,
  cancelTrainingAssessment,
  createTrainingAssessment,
  evaluateTrainingAssessmentAttempt,
  getStudentTrainingAssessments,
  getTrainingAssessmentAnalytics,
  listTrainingAssessments,
  publishTrainingAssessment,
  publishTrainingAssessmentResults,
  saveTrainingAssessmentAnswers,
  scheduleTrainingAssessment,
  startTrainingAssessmentAttempt,
  submitTrainingAssessmentAttempt,
} from "./trainingAssessment.service.js";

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
    msg: err.message || "Unexpected training assessment error",
    code: err.code || null,
  });
}

export async function createTrainingAssessmentHandler(req, res) {
  try {
    const assessment = await createTrainingAssessment(req.body || {}, actorFromReq(req));
    res.status(StatusCodes.CREATED).json({ success: true, assessment });
  } catch (err) {
    handleError(res, err);
  }
}

export async function listTrainingAssessmentsHandler(req, res) {
  try {
    const data = await listTrainingAssessments(req.query || {}, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, ...data });
  } catch (err) {
    handleError(res, err);
  }
}

export async function addOrImportQuestionsHandler(req, res) {
  try {
    const data = await addOrImportQuestionsToTrainingAssessment(
      req.params.examId,
      req.body || {},
      actorFromReq(req),
    );
    res.status(StatusCodes.OK).json({ success: true, ...data });
  } catch (err) {
    handleError(res, err);
  }
}

export async function assignTrainingAssessmentHandler(req, res) {
  try {
    const data = await assignTrainingAssessment(req.params.examId, req.body || {}, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, ...data });
  } catch (err) {
    handleError(res, err);
  }
}

export async function scheduleTrainingAssessmentHandler(req, res) {
  try {
    const assessment = await scheduleTrainingAssessment(req.params.examId, req.body || {}, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, assessment });
  } catch (err) {
    handleError(res, err);
  }
}

export async function publishTrainingAssessmentHandler(req, res) {
  try {
    const assessment = await publishTrainingAssessment(req.params.examId, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, assessment });
  } catch (err) {
    handleError(res, err);
  }
}

export async function cancelTrainingAssessmentHandler(req, res) {
  try {
    const assessment = await cancelTrainingAssessment(
      req.params.examId,
      req.body?.reason || "",
      actorFromReq(req),
    );
    res.status(StatusCodes.OK).json({ success: true, assessment });
  } catch (err) {
    handleError(res, err);
  }
}

export async function getStudentTrainingAssessmentsHandler(req, res) {
  try {
    const data = await getStudentTrainingAssessments(actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, ...data });
  } catch (err) {
    handleError(res, err);
  }
}

export async function startTrainingAssessmentAttemptHandler(req, res) {
  try {
    const data = await startTrainingAssessmentAttempt(req.params.examId, actorFromReq(req));
    res.status(StatusCodes.CREATED).json({ success: true, ...data });
  } catch (err) {
    handleError(res, err);
  }
}

export async function saveTrainingAssessmentAnswersHandler(req, res) {
  try {
    const attempt = await saveTrainingAssessmentAnswers(
      req.params.attemptId,
      req.body?.answers || [],
      actorFromReq(req),
    );
    res.status(StatusCodes.OK).json({ success: true, attempt });
  } catch (err) {
    handleError(res, err);
  }
}

export async function submitTrainingAssessmentAttemptHandler(req, res) {
  try {
    const attempt = await submitTrainingAssessmentAttempt(
      req.params.attemptId,
      req.body || {},
      actorFromReq(req),
    );
    res.status(StatusCodes.OK).json({ success: true, attempt });
  } catch (err) {
    handleError(res, err);
  }
}

export async function evaluateTrainingAssessmentAttemptHandler(req, res) {
  try {
    const attempt = await evaluateTrainingAssessmentAttempt(
      req.params.attemptId,
      req.body || {},
      actorFromReq(req),
    );
    res.status(StatusCodes.OK).json({ success: true, attempt });
  } catch (err) {
    handleError(res, err);
  }
}

export async function publishTrainingAssessmentResultsHandler(req, res) {
  try {
    const data = await publishTrainingAssessmentResults(
      req.params.examId,
      req.body || {},
      actorFromReq(req),
    );
    res.status(StatusCodes.OK).json({ success: true, ...data });
  } catch (err) {
    handleError(res, err);
  }
}

export async function getTrainingAssessmentAnalyticsHandler(req, res) {
  try {
    const data = await getTrainingAssessmentAnalytics(req.query || {}, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, ...data });
  } catch (err) {
    handleError(res, err);
  }
}
