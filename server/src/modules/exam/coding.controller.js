import { StatusCodes } from "http-status-codes";
import { publishAptitudeResults } from "./aptitude.service.js";
import {
  addCodingProblem,
  addProblemTestCase,
  assignCandidatesToCodingRound,
  assignLibraryProblemsToCodingRound,
  createOrConfigureCodingRound,
  exportCodingRoundReport,
  finalizeCodingAttempt,
  getCodingDashboardStats,
  getEligibleCandidatesForCodingRound,
  getStudentCodingOverview,
  listCodingRoundCandidates,
  overrideCandidateCodingOutcome,
  recalculateCodingRoundResults,
  removeCandidateFromCodingRound,
  runSampleTests,
  saveCodingDraft,
  startCodingAttempt,
  submitCodingSolution,
  transitionCodingLifecycle,
} from "./coding.service.js";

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
  return res.status(status).json({ error: error?.message || "Coding operation failed", msg: error?.message });
}

export async function createCodingRoundHandler(req, res) {
  try {
    const exam = await createOrConfigureCodingRound(req.body || {}, buildActor(req));
    res.status(StatusCodes.CREATED).json({ msg: "Coding round configured", exam });
  } catch (error) {
    handleError(res, error);
  }
}

export async function addProblemHandler(req, res) {
  try {
    const exam = await addCodingProblem(req.params.examId, req.body || {}, buildActor(req));
    res.status(StatusCodes.CREATED).json({ msg: "Coding problem added", exam });
  } catch (error) {
    handleError(res, error);
  }
}

export async function addTestCaseHandler(req, res) {
  try {
    const exam = await addProblemTestCase(
      req.params.examId,
      req.params.problemId,
      req.body || {},
      buildActor(req),
    );
    res.status(StatusCodes.CREATED).json({ msg: "Test case added", exam });
  } catch (error) {
    handleError(res, error);
  }
}

export async function codingLifecycleHandler(req, res) {
  try {
    const exam = await transitionCodingLifecycle(req.params.examId, req.body || {}, buildActor(req));
    res.status(StatusCodes.OK).json({ msg: "Coding round status updated", exam });
  } catch (error) {
    handleError(res, error);
  }
}

export async function publishCodingResultsHandler(req, res) {
  try {
    const result = await publishAptitudeResults(req.params.examId, buildActor(req));
    res.status(StatusCodes.OK).json({ msg: "Coding results published", ...result });
  } catch (error) {
    handleError(res, error);
  }
}

export async function getCodingStatsHandler(req, res) {
  try {
    const data = await getCodingDashboardStats(req.params.examId, buildActor(req));
    res.status(StatusCodes.OK).json(data);
  } catch (error) {
    handleError(res, error);
  }
}

export async function getStudentCodingOverviewHandler(req, res) {
  try {
    const data = await getStudentCodingOverview(
      req.params.examId,
      { applicationId: req.query?.applicationId || null },
      buildActor(req),
    );
    res.status(StatusCodes.OK).json(data);
  } catch (error) {
    handleError(res, error);
  }
}

export async function startCodingAttemptHandler(req, res) {
  try {
    const data = await startCodingAttempt(
      req.params.examId,
      { applicationId: req.body?.application_id || req.body?.applicationId || null },
      buildActor(req),
    );
    res.status(StatusCodes.CREATED).json(data);
  } catch (error) {
    handleError(res, error);
  }
}

export async function saveCodingDraftHandler(req, res) {
  try {
    const data = await saveCodingDraft(req.params.attemptId, req.body || {}, buildActor(req));
    res.status(StatusCodes.OK).json(data);
  } catch (error) {
    handleError(res, error);
  }
}

export async function runSampleTestsHandler(req, res) {
  try {
    const data = await runSampleTests(req.params.attemptId, req.body || {}, buildActor(req));
    res.status(StatusCodes.OK).json(data);
  } catch (error) {
    handleError(res, error);
  }
}

export async function submitCodingSolutionHandler(req, res) {
  try {
    const data = await submitCodingSolution(req.params.attemptId, req.body || {}, buildActor(req));
    res.status(StatusCodes.OK).json(data);
  } catch (error) {
    handleError(res, error);
  }
}

export async function finalizeCodingAttemptHandler(req, res) {
  try {
    const data = await finalizeCodingAttempt(req.params.attemptId, req.body || {}, buildActor(req));
    res.status(StatusCodes.OK).json(data);
  } catch (error) {
    handleError(res, error);
  }
}

export async function assignLibraryProblemsHandler(req, res) {
  try {
    const exam = await assignLibraryProblemsToCodingRound(req.params.examId, req.body || {}, buildActor(req));
    res.status(StatusCodes.OK).json({ msg: "Library problems assigned to coding round", exam });
  } catch (error) {
    handleError(res, error);
  }
}

export async function assignCandidatesHandler(req, res) {
  try {
    const data = await assignCandidatesToCodingRound(req.params.examId, req.body || {}, buildActor(req));
    res.status(StatusCodes.OK).json(data);
  } catch (error) {
    handleError(res, error);
  }
}

export async function removeCandidateHandler(req, res) {
  try {
    const data = await removeCandidateFromCodingRound(req.params.examId, req.params.studentId, buildActor(req));
    res.status(StatusCodes.OK).json(data);
  } catch (error) {
    handleError(res, error);
  }
}

export async function listCandidatesHandler(req, res) {
  try {
    const data = await listCodingRoundCandidates(req.params.examId, buildActor(req));
    res.status(StatusCodes.OK).json(data);
  } catch (error) {
    handleError(res, error);
  }
}

export async function recalculateResultsHandler(req, res) {
  try {
    const data = await recalculateCodingRoundResults(req.params.examId, buildActor(req));
    res.status(StatusCodes.OK).json(data);
  } catch (error) {
    handleError(res, error);
  }
}

export async function overrideCandidateOutcomeHandler(req, res) {
  try {
    const data = await overrideCandidateCodingOutcome(
      req.params.examId,
      req.params.studentId,
      req.body || {},
      buildActor(req)
    );
    res.status(StatusCodes.OK).json(data);
  } catch (error) {
    handleError(res, error);
  }
}

export async function exportCodingRoundReportHandler(req, res) {
  try {
    const data = await exportCodingRoundReport(req.params.examId, req.query || {}, buildActor(req));
    res.status(StatusCodes.OK).json(data);
  } catch (error) {
    handleError(res, error);
  }
}

export async function getEligibleCandidatesHandler(req, res) {
  try {
    const data = await getEligibleCandidatesForCodingRound(req.params.examId, buildActor(req));
    res.status(StatusCodes.OK).json(data);
  } catch (error) {
    handleError(res, error);
  }
}
