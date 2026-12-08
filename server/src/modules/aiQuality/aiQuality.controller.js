import { StatusCodes } from "http-status-codes";
import {
  evaluateAiOutput,
  getQualityAnalytics,
  runQualityBenchmarks,
  submitHumanReviewDecision,
  submitUserQualityFeedback,
} from "./aiQuality.service.js";

function actorFromReq(req) {
  return {
    userId: req.user?.userId || null,
    role: req.user?.role || null,
    instituteId: req.user?.instituteId || req.user?.collegeId || null,
    collegeId: req.user?.collegeId || req.user?.instituteId || null,
  };
}

export const evaluateAiOutputHandler = async (req, res) => {
  const data = await evaluateAiOutput({
    actor: actorFromReq(req),
    featureKey: req.body?.feature_key,
    correlationId: req.body?.correlation_id,
    outputText: req.body?.output_text,
    structuredOutput: req.body?.structured_output,
    requiredKeys: req.body?.required_keys,
  });
  return res.status(StatusCodes.CREATED).json(data);
};

export const getQualityAnalyticsHandler = async (req, res) => {
  const data = await getQualityAnalytics(actorFromReq(req), req.query);
  return res.status(StatusCodes.OK).json(data);
};

export const submitHumanReviewDecisionHandler = async (req, res) => {
  const data = await submitHumanReviewDecision(req.params.id, req.body, actorFromReq(req));
  return res.status(StatusCodes.OK).json(data);
};

export const submitUserQualityFeedbackHandler = async (req, res) => {
  const data = await submitUserQualityFeedback(actorFromReq(req), req.body);
  return res.status(StatusCodes.CREATED).json(data);
};

export const runQualityBenchmarksHandler = async (req, res) => {
  const data = await runQualityBenchmarks(actorFromReq(req));
  return res.status(StatusCodes.OK).json(data);
};
