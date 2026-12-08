import { StatusCodes } from "http-status-codes";
import {
  completeMockInterview,
  createMockInterviewSession,
  getMockInterviewSession,
  getMockInterviewTemplates,
  getTpoMockInterviewAnalytics,
  listMyMockInterviews,
  pauseOrResumeMockInterview,
  submitMockAnswer,
} from "./mockInterview.service.js";
import {
  generateMockInterviewFeedbackReport,
  generateRecruitmentFeedbackDraft,
  getEvaluatorFeedbackDrafts,
  getMyInterviewFeedbackReports,
  reviewRecruitmentFeedbackDraft,
} from "./interviewFeedbackGen.service.js";

function actorFromReq(req) {
  return {
    userId: req.user?.userId || null,
    role: req.user?.role || null,
    instituteId: req.user?.instituteId || req.user?.collegeId || null,
    collegeId: req.user?.collegeId || req.user?.instituteId || null,
  };
}

export const getTemplatesHandler = async (req, res) => {
  return res.status(StatusCodes.OK).json(getMockInterviewTemplates());
};

export const createSessionHandler = async (req, res) => {
  const data = await createMockInterviewSession(actorFromReq(req), req.body);
  return res.status(StatusCodes.CREATED).json(data);
};

export const listMySessionsHandler = async (req, res) => {
  const data = await listMyMockInterviews(actorFromReq(req));
  return res.status(StatusCodes.OK).json(data);
};

export const getSessionHandler = async (req, res) => {
  const data = await getMockInterviewSession(req.params.sessionId, actorFromReq(req));
  return res.status(StatusCodes.OK).json(data);
};

export const submitAnswerHandler = async (req, res) => {
  const data = await submitMockAnswer(
    req.params.sessionId,
    req.params.questionId,
    req.body?.answer_text,
    actorFromReq(req),
  );
  return res.status(StatusCodes.OK).json(data);
};

export const pauseSessionHandler = async (req, res) => {
  const data = await pauseOrResumeMockInterview(req.params.sessionId, "PAUSE", actorFromReq(req));
  return res.status(StatusCodes.OK).json(data);
};

export const resumeSessionHandler = async (req, res) => {
  const data = await pauseOrResumeMockInterview(req.params.sessionId, "RESUME", actorFromReq(req));
  return res.status(StatusCodes.OK).json(data);
};

export const completeSessionHandler = async (req, res) => {
  const data = await completeMockInterview(req.params.sessionId, actorFromReq(req));
  return res.status(StatusCodes.OK).json(data);
};

export const getTpoAnalyticsHandler = async (req, res) => {
  const data = await getTpoMockInterviewAnalytics(actorFromReq(req));
  return res.status(StatusCodes.OK).json(data);
};

export const generateMockFeedbackReportHandler = async (req, res) => {
  const data = await generateMockInterviewFeedbackReport(req.params.sessionId, actorFromReq(req), req.body);
  return res.status(StatusCodes.OK).json(data);
};

export const getMyInterviewFeedbackReportsHandler = async (req, res) => {
  const data = await getMyInterviewFeedbackReports(actorFromReq(req));
  return res.status(StatusCodes.OK).json(data);
};

export const generateRecruitmentDraftHandler = async (req, res) => {
  const data = await generateRecruitmentFeedbackDraft(req.params.interviewFeedbackId, actorFromReq(req));
  return res.status(StatusCodes.CREATED).json(data);
};

export const reviewRecruitmentDraftHandler = async (req, res) => {
  const data = await reviewRecruitmentFeedbackDraft(req.params.reportId, req.body, actorFromReq(req));
  return res.status(StatusCodes.OK).json(data);
};

export const getEvaluatorDraftsHandler = async (req, res) => {
  const data = await getEvaluatorFeedbackDrafts(actorFromReq(req));
  return res.status(StatusCodes.OK).json(data);
};
