import { StatusCodes } from "http-status-codes";
import {
  approvePreparationPlan,
  createConversation,
  deleteConversation,
  generatePreparationPlan,
  getConversationDetail,
  getStudentCareerOverview,
  getTpoCareerAssistantAnalytics,
  listConversations,
  listPreparationPlans,
  sendCareerAssistantMessage,
  updatePlanActivityStatus,
  upsertCareerPreferences,
} from "./careerAssistant.service.js";
import {
  generateCareerRoadmap,
  getCareerRecommendations,
  getTpoCareerRecommendationAnalytics,
} from "./careerRecommendations.service.js";

function actorFromReq(req) {
  return {
    userId: req.user?.userId || null,
    role: req.user?.role || null,
    instituteId: req.user?.instituteId || req.user?.collegeId || null,
    collegeId: req.user?.collegeId || req.user?.instituteId || null,
  };
}

export const getCareerOverviewHandler = async (req, res) => {
  const data = await getStudentCareerOverview(actorFromReq(req), req.query);
  return res.status(StatusCodes.OK).json(data);
};

export const upsertCareerPreferencesHandler = async (req, res) => {
  const data = await upsertCareerPreferences(actorFromReq(req), req.body);
  return res.status(StatusCodes.OK).json(data);
};

export const listConversationsHandler = async (req, res) => {
  const data = await listConversations(actorFromReq(req), req.query);
  return res.status(StatusCodes.OK).json(data);
};

export const createConversationHandler = async (req, res) => {
  const conversation = await createConversation(actorFromReq(req), req.body);
  return res.status(StatusCodes.CREATED).json({ conversation });
};

export const getConversationDetailHandler = async (req, res) => {
  const data = await getConversationDetail(req.params.conversationId, actorFromReq(req));
  return res.status(StatusCodes.OK).json(data);
};

export const deleteConversationHandler = async (req, res) => {
  const data = await deleteConversation(req.params.conversationId, actorFromReq(req));
  return res.status(StatusCodes.OK).json(data);
};

export const sendCareerMessageHandler = async (req, res) => {
  const data = await sendCareerAssistantMessage(actorFromReq(req), req.body);
  return res.status(StatusCodes.OK).json(data);
};

export const listPreparationPlansHandler = async (req, res) => {
  const data = await listPreparationPlans(actorFromReq(req));
  return res.status(StatusCodes.OK).json(data);
};

export const generatePreparationPlanHandler = async (req, res) => {
  const data = await generatePreparationPlan(actorFromReq(req), req.body);
  return res.status(StatusCodes.CREATED).json(data);
};

export const approvePreparationPlanHandler = async (req, res) => {
  const data = await approvePreparationPlan(req.params.planId, actorFromReq(req));
  return res.status(StatusCodes.OK).json(data);
};

export const updatePlanActivityStatusHandler = async (req, res) => {
  const data = await updatePlanActivityStatus(
    req.params.planId,
    req.params.activityId,
    req.body?.status,
    actorFromReq(req),
  );
  return res.status(StatusCodes.OK).json(data);
};

export const getTpoCareerAssistantAnalyticsHandler = async (req, res) => {
  const data = await getTpoCareerAssistantAnalytics(actorFromReq(req), req.query);
  return res.status(StatusCodes.OK).json(data);
};

export const getCareerRecommendationsHandler = async (req, res) => {
  const data = await getCareerRecommendations(actorFromReq(req), req.query);
  return res.status(StatusCodes.OK).json(data);
};

export const generateCareerRoadmapHandler = async (req, res) => {
  const data = await generateCareerRoadmap(actorFromReq(req), req.body);
  return res.status(StatusCodes.CREATED).json(data);
};

export const getTpoCareerRecommendationsHandler = async (req, res) => {
  const data = await getTpoCareerRecommendationAnalytics(actorFromReq(req));
  return res.status(StatusCodes.OK).json(data);
};
