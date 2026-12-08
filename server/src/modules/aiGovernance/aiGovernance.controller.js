import { StatusCodes } from "http-status-codes";
import {
  getEffectivePolicy,
  getGovernanceOverview,
  getMyAiUsage,
  upsertGovernancePolicy,
} from "./aiGovernance.service.js";
import { AI_FEATURE_KEYS } from "./aiGovernance.model.js";

function actorFromReq(req) {
  return {
    userId: req.user?.userId || null,
    role: req.user?.role || null,
    instituteId: req.user?.instituteId || req.user?.collegeId || null,
    collegeId: req.user?.collegeId || req.user?.instituteId || null,
  };
}

export const getFeaturesHandler = async (req, res) => {
  const actor = actorFromReq(req);
  const policy = await getEffectivePolicy(actor.instituteId);
  return res.status(StatusCodes.OK).json({ feature_keys: AI_FEATURE_KEYS, features: policy.features, maintenance_mode: policy.maintenance_mode });
};

export const getPoliciesHandler = async (req, res) => {
  const actor = actorFromReq(req);
  const policy = await getEffectivePolicy(actor.instituteId);
  return res.status(StatusCodes.OK).json({ policy });
};

export const upsertPoliciesHandler = async (req, res) => {
  const data = await upsertGovernancePolicy(req.body, actorFromReq(req));
  return res.status(StatusCodes.OK).json(data);
};

export const getMyAiUsageHandler = async (req, res) => {
  const data = await getMyAiUsage(actorFromReq(req));
  return res.status(StatusCodes.OK).json(data);
};

export const getGovernanceAnalyticsHandler = async (req, res) => {
  const data = await getGovernanceOverview(actorFromReq(req), req.query);
  return res.status(StatusCodes.OK).json(data);
};
