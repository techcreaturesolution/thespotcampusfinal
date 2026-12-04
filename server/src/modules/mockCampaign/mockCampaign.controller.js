import { StatusCodes } from "http-status-codes";
import {
  advanceStudentStage,
  archiveMockCampaign,
  assignStageAssessment,
  bulkRegisterForMockCampaign,
  cancelMockCampaign,
  configureCampaignStages,
  configureMockCampaignJobs,
  createMockCampaign,
  generateMockOffer,
  getCampaignEligibleStudents,
  getEvaluatorMockAssignments,
  getMockCampaignAnalytics,
  getMockCampaignDetails,
  getStudentMockCampaignDashboard,
  getStudentMockCampaignProgress,
  listMockCampaigns,
  publishMockCampaign,
  recordStageEvaluation,
  registerForMockCampaign,
  respondToMockOffer,
  scheduleMockStageInterview,
  updateMockCampaign,
} from "./mockCampaign.service.js";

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
    msg: err.message || "Unexpected mock campaign error",
    code: err.code || null,
  });
}

// Manager handlers
export async function createCampaignHandler(req, res) {
  try {
    const campaign = await createMockCampaign(req.body || {}, actorFromReq(req));
    res.status(StatusCodes.CREATED).json({ success: true, campaign });
  } catch (err) {
    handleError(res, err);
  }
}

export async function updateCampaignHandler(req, res) {
  try {
    const campaign = await updateMockCampaign(
      req.params.campaignId,
      req.body || {},
      actorFromReq(req),
    );
    res.status(StatusCodes.OK).json({ success: true, campaign });
  } catch (err) {
    handleError(res, err);
  }
}

export async function publishCampaignHandler(req, res) {
  try {
    const campaign = await publishMockCampaign(req.params.campaignId, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, campaign });
  } catch (err) {
    handleError(res, err);
  }
}

export async function cancelCampaignHandler(req, res) {
  try {
    const campaign = await cancelMockCampaign(req.params.campaignId, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, campaign });
  } catch (err) {
    handleError(res, err);
  }
}

export async function archiveCampaignHandler(req, res) {
  try {
    const campaign = await archiveMockCampaign(req.params.campaignId, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, campaign });
  } catch (err) {
    handleError(res, err);
  }
}

export async function listCampaignsHandler(req, res) {
  try {
    const data = await listMockCampaigns(req.query || {}, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, ...data });
  } catch (err) {
    handleError(res, err);
  }
}

export async function getCampaignDetailsHandler(req, res) {
  try {
    const data = await getMockCampaignDetails(req.params.campaignId);
    res.status(StatusCodes.OK).json({ success: true, ...data });
  } catch (err) {
    handleError(res, err);
  }
}

export async function configureJobsHandler(req, res) {
  try {
    const jobs = await configureMockCampaignJobs(
      req.params.campaignId,
      req.body?.jobs || [],
      actorFromReq(req),
    );
    res.status(StatusCodes.OK).json({ success: true, jobs });
  } catch (err) {
    handleError(res, err);
  }
}

export async function getEligibleStudentsHandler(req, res) {
  try {
    const data = await getCampaignEligibleStudents(req.params.campaignId, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, ...data });
  } catch (err) {
    handleError(res, err);
  }
}

export async function bulkRegisterHandler(req, res) {
  try {
    const data = await bulkRegisterForMockCampaign(
      req.params.campaignId,
      req.body || {},
      actorFromReq(req),
    );
    res.status(StatusCodes.OK).json({ success: true, ...data });
  } catch (err) {
    handleError(res, err);
  }
}

export async function configureStagesHandler(req, res) {
  try {
    const stages = await configureCampaignStages(
      req.params.campaignId,
      req.body?.stages || [],
      actorFromReq(req),
    );
    res.status(StatusCodes.OK).json({ success: true, stages });
  } catch (err) {
    handleError(res, err);
  }
}

export async function assignStageAssessmentHandler(req, res) {
  try {
    const stage = await assignStageAssessment(
      req.params.campaignId,
      req.params.stageId,
      req.body || {},
      actorFromReq(req),
    );
    res.status(StatusCodes.OK).json({ success: true, stage });
  } catch (err) {
    handleError(res, err);
  }
}

export async function scheduleInterviewHandler(req, res) {
  try {
    const assignment = await scheduleMockStageInterview(
      req.params.campaignId,
      req.params.stageId,
      req.body || {},
      actorFromReq(req),
    );
    res.status(StatusCodes.CREATED).json({ success: true, assignment });
  } catch (err) {
    handleError(res, err);
  }
}

export async function recordEvaluationHandler(req, res) {
  try {
    const evaluation = await recordStageEvaluation(
      req.params.campaignId,
      req.params.stageId,
      req.body || {},
      actorFromReq(req),
    );
    res.status(StatusCodes.CREATED).json({ success: true, evaluation });
  } catch (err) {
    handleError(res, err);
  }
}

export async function advanceStageHandler(req, res) {
  try {
    const progress = await advanceStudentStage(
      req.params.campaignId,
      req.params.studentId,
      req.body || {},
      actorFromReq(req),
    );
    res.status(StatusCodes.OK).json({ success: true, progress });
  } catch (err) {
    handleError(res, err);
  }
}

export async function generateMockOfferHandler(req, res) {
  try {
    const offer = await generateMockOffer(
      req.params.campaignId,
      req.body || {},
      actorFromReq(req),
    );
    res.status(StatusCodes.CREATED).json({ success: true, offer });
  } catch (err) {
    handleError(res, err);
  }
}

export async function getCampaignAnalyticsHandler(req, res) {
  try {
    const analytics = await getMockCampaignAnalytics(req.params.campaignId, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, analytics });
  } catch (err) {
    handleError(res, err);
  }
}

// Evaluator handlers
export async function getEvaluatorAssignmentsHandler(req, res) {
  try {
    const data = await getEvaluatorMockAssignments(actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, ...data });
  } catch (err) {
    handleError(res, err);
  }
}

// Student handlers
export async function getStudentDashboardHandler(req, res) {
  try {
    const data = await getStudentMockCampaignDashboard(req.query || {}, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, ...data });
  } catch (err) {
    handleError(res, err);
  }
}

export async function registerStudentHandler(req, res) {
  try {
    const registration = await registerForMockCampaign(
      req.params.campaignId,
      req.body || {},
      actorFromReq(req),
    );
    res.status(StatusCodes.CREATED).json({ success: true, registration });
  } catch (err) {
    handleError(res, err);
  }
}

export async function getStudentProgressHandler(req, res) {
  try {
    const data = await getStudentMockCampaignProgress(req.params.campaignId, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, ...data });
  } catch (err) {
    handleError(res, err);
  }
}

export async function respondMockOfferHandler(req, res) {
  try {
    const offer = await respondToMockOffer(
      req.params.campaignId,
      req.body?.action,
      actorFromReq(req),
    );
    res.status(StatusCodes.OK).json({ success: true, offer });
  } catch (err) {
    handleError(res, err);
  }
}
