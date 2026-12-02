import { StatusCodes } from "http-status-codes";
import {
  addAptitudeQuestion,
  createOrConfigureAptitudeRound,
  deleteAptitudeQuestion,
  evaluateAptitudeAttempt,
  getAptitudeDashboardStats,
  getStudentAptitudeOverview,
  importQuestionsFromExistingTest,
  publishAptitudeResults,
  reorderAptitudeQuestions,
  saveAptitudeAnswers,
  startAptitudeAttempt,
  submitAptitudeAttempt,
  toggleAptitudeQuestionActive,
  transitionAptitudeLifecycle,
  updateAptitudeQuestion,
  updateAptitudeRoundConfig,
} from "./aptitude.service.js";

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
  return res.status(status).json({ error: error?.message || "Aptitude operation failed", msg: error?.message });
}

export async function createAptitudeRoundHandler(req, res) {
  try {
    const exam = await createOrConfigureAptitudeRound(req.body || {}, buildActor(req));
    res.status(StatusCodes.CREATED).json({ msg: "Aptitude round configured", exam });
  } catch (error) {
    handleError(res, error);
  }
}

export async function addQuestionHandler(req, res) {
  try {
    const exam = await addAptitudeQuestion(req.params.examId, req.body || {}, buildActor(req));
    res.status(StatusCodes.CREATED).json({ msg: "Question added", exam });
  } catch (error) {
    handleError(res, error);
  }
}

export async function updateQuestionHandler(req, res) {
  try {
    const exam = await updateAptitudeQuestion(
      req.params.examId,
      req.params.questionId,
      req.body || {},
      buildActor(req),
    );
    res.status(StatusCodes.OK).json({ msg: "Question updated", exam });
  } catch (error) {
    handleError(res, error);
  }
}

export async function deleteQuestionHandler(req, res) {
  try {
    const exam = await deleteAptitudeQuestion(req.params.examId, req.params.questionId, buildActor(req));
    res.status(StatusCodes.OK).json({ msg: "Question deleted", exam });
  } catch (error) {
    handleError(res, error);
  }
}

export async function lifecycleTransitionHandler(req, res) {
  try {
    const exam = await transitionAptitudeLifecycle(req.params.examId, req.body || {}, buildActor(req));
    res.status(StatusCodes.OK).json({ msg: "Aptitude round status updated", exam });
  } catch (error) {
    handleError(res, error);
  }
}

export async function publishResultsHandler(req, res) {
  try {
    const result = await publishAptitudeResults(req.params.examId, buildActor(req));
    res.status(StatusCodes.OK).json({ msg: "Results published", ...result });
  } catch (error) {
    handleError(res, error);
  }
}

export async function evaluateAttemptHandler(req, res) {
  try {
    const result = await evaluateAptitudeAttempt(req.params.attemptId, buildActor(req));
    res.status(StatusCodes.OK).json({ msg: "Attempt evaluated", ...result });
  } catch (error) {
    handleError(res, error);
  }
}

export async function getAptitudeStatsHandler(req, res) {
  try {
    const data = await getAptitudeDashboardStats(req.params.examId, buildActor(req));
    res.status(StatusCodes.OK).json(data);
  } catch (error) {
    handleError(res, error);
  }
}

export async function getStudentOverviewHandler(req, res) {
  try {
    const data = await getStudentAptitudeOverview(
      req.params.examId,
      { applicationId: req.query?.applicationId || null },
      buildActor(req),
    );
    res.status(StatusCodes.OK).json(data);
  } catch (error) {
    handleError(res, error);
  }
}

export async function startAttemptHandler(req, res) {
  try {
    const data = await startAptitudeAttempt(
      req.params.examId,
      { applicationId: req.body?.application_id || req.body?.applicationId || null },
      buildActor(req),
    );
    res.status(StatusCodes.CREATED).json(data);
  } catch (error) {
    handleError(res, error);
  }
}

export async function saveAnswersHandler(req, res) {
  try {
    const data = await saveAptitudeAnswers(req.params.attemptId, req.body?.answers || [], buildActor(req));
    res.status(StatusCodes.OK).json(data);
  } catch (error) {
    handleError(res, error);
  }
}

export async function submitAttemptHandler(req, res) {
  try {
    const data = await submitAptitudeAttempt(req.params.attemptId, req.body || {}, buildActor(req));
    res.status(StatusCodes.OK).json(data);
  } catch (error) {
    handleError(res, error);
  }
}

export async function updateConfigHandler(req, res) {
  try {
    const exam = await updateAptitudeRoundConfig(req.params.examId, req.body || {}, buildActor(req));
    res.status(StatusCodes.OK).json({ msg: "Assessment configuration updated", exam });
  } catch (error) {
    handleError(res, error);
  }
}

export async function reorderQuestionsHandler(req, res) {
  try {
    const exam = await reorderAptitudeQuestions(
      req.params.examId,
      req.body?.ordered_question_ids || [],
      buildActor(req),
    );
    res.status(StatusCodes.OK).json({ msg: "Questions reordered", exam });
  } catch (error) {
    handleError(res, error);
  }
}

export async function toggleQuestionActiveHandler(req, res) {
  try {
    const exam = await toggleAptitudeQuestionActive(
      req.params.examId,
      req.params.questionId,
      req.body?.is_active,
      buildActor(req),
    );
    res.status(StatusCodes.OK).json({ msg: "Question status updated", exam });
  } catch (error) {
    handleError(res, error);
  }
}

export async function importQuestionsHandler(req, res) {
  try {
    const exam = await importQuestionsFromExistingTest(
      req.params.examId,
      req.body?.source_exam_id,
      req.body?.question_ids || [],
      buildActor(req),
    );
    res.status(StatusCodes.OK).json({ msg: "Questions imported", exam });
  } catch (error) {
    handleError(res, error);
  }
}
