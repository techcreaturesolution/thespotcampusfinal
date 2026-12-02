import { StatusCodes } from "http-status-codes";
import {
  addGdTopic,
  assignGdEvaluators,
  assignStudentToGdGroup,
  autoAssignGdGroups,
  createGdGroup,
  createOrConfigureGdRound,
  evaluateGdParticipant,
  getGdDashboardStats,
  getStudentGdOverview,
  markGdAttendance,
  publishGdResults,
  scheduleOrUpdateGdSession,
} from "./gd.service.js";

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
  return res.status(status).json({ error: error?.message || "GD operation failed", msg: error?.message });
}

export async function createGdRoundHandler(req, res) {
  try {
    const exam = await createOrConfigureGdRound(req.body || {}, buildActor(req));
    res.status(StatusCodes.CREATED).json({ msg: "GD round configured", exam });
  } catch (error) {
    handleError(res, error);
  }
}

export async function addGdTopicHandler(req, res) {
  try {
    const exam = await addGdTopic(req.params.examId, req.body || {}, buildActor(req));
    res.status(StatusCodes.CREATED).json({ msg: "GD topic added", exam });
  } catch (error) {
    handleError(res, error);
  }
}

export async function createGdGroupHandler(req, res) {
  try {
    const exam = await createGdGroup(req.params.examId, req.body || {}, buildActor(req));
    res.status(StatusCodes.CREATED).json({ msg: "GD group created", exam });
  } catch (error) {
    handleError(res, error);
  }
}

export async function assignStudentGdHandler(req, res) {
  try {
    const exam = await assignStudentToGdGroup(req.params.examId, req.params.groupId, req.body || {}, buildActor(req));
    res.status(StatusCodes.OK).json({ msg: "Student assigned to GD group", exam });
  } catch (error) {
    handleError(res, error);
  }
}

export async function autoAssignGdGroupsHandler(req, res) {
  try {
    const exam = await autoAssignGdGroups(req.params.examId, req.body || {}, buildActor(req));
    res.status(StatusCodes.OK).json({ msg: "GD groups generated", exam });
  } catch (error) {
    handleError(res, error);
  }
}

export async function assignEvaluatorsGdHandler(req, res) {
  try {
    const exam = await assignGdEvaluators(req.params.examId, req.params.groupId, req.body?.evaluators || [], buildActor(req));
    res.status(StatusCodes.OK).json({ msg: "Evaluators assigned", exam });
  } catch (error) {
    handleError(res, error);
  }
}

export async function scheduleGdSessionHandler(req, res) {
  try {
    const group = await scheduleOrUpdateGdSession(req.params.examId, req.params.groupId, req.body || {}, buildActor(req));
    res.status(StatusCodes.OK).json({ msg: "GD session updated", group });
  } catch (error) {
    handleError(res, error);
  }
}

export async function markGdAttendanceHandler(req, res) {
  try {
    const participant = await markGdAttendance(req.params.examId, req.params.groupId, req.body || {}, buildActor(req));
    res.status(StatusCodes.OK).json({ msg: "Attendance marked", participant });
  } catch (error) {
    handleError(res, error);
  }
}

export async function evaluateGdParticipantHandler(req, res) {
  try {
    const participant = await evaluateGdParticipant(req.params.examId, req.params.groupId, req.body || {}, buildActor(req));
    res.status(StatusCodes.OK).json({ msg: "Participant evaluated", participant });
  } catch (error) {
    handleError(res, error);
  }
}

export async function publishGdResultsHandler(req, res) {
  try {
    const result = await publishGdResults(req.params.examId, buildActor(req));
    res.status(StatusCodes.OK).json({ msg: "GD results published", ...result });
  } catch (error) {
    handleError(res, error);
  }
}

export async function getGdStatsHandler(req, res) {
  try {
    const data = await getGdDashboardStats(req.params.examId, buildActor(req));
    res.status(StatusCodes.OK).json(data);
  } catch (error) {
    handleError(res, error);
  }
}

export async function getStudentGdOverviewHandler(req, res) {
  try {
    const data = await getStudentGdOverview(
      req.params.examId,
      { applicationId: req.query?.applicationId || null },
      buildActor(req),
    );
    res.status(StatusCodes.OK).json(data);
  } catch (error) {
    handleError(res, error);
  }
}
