import { StatusCodes } from "http-status-codes";
import { generate, generateStructured, getProviderHealth } from "./aiGateway.service.js";
import { listPromptTemplates } from "./promptTemplates.service.js";

function actorFromReq(req) {
  return {
    userId: req.user?.userId || null,
    role: req.user?.role || null,
    instituteId: req.user?.instituteId || req.user?.collegeId || null,
    collegeId: req.user?.collegeId || req.user?.instituteId || null,
  };
}

export const generateHandler = async (req, res) => {
  const data = await generate({
    actor: actorFromReq(req),
    featureKey: req.body?.feature_key || "S14_01_CAREER_ASSISTANT",
    message: req.body?.message || "",
    history: req.body?.history || [],
    contextSummary: req.body?.context_summary || {},
    topic: req.body?.topic || "GENERAL",
    correlationId: req.headers["x-correlation-id"] || null,
  });
  return res.status(StatusCodes.OK).json(data);
};

export const generateStructuredHandler = async (req, res) => {
  const data = await generateStructured({
    actor: actorFromReq(req),
    featureKey: req.body?.feature_key || "S14_03_RESUME_FEEDBACK",
    message: req.body?.message || "",
    contextSummary: req.body?.context_summary || {},
    requiredKeys: req.body?.required_keys || [],
    correlationId: req.headers["x-correlation-id"] || null,
  });
  return res.status(StatusCodes.OK).json(data);
};

export const getProviderHealthHandler = async (req, res) => {
  return res.status(StatusCodes.OK).json(getProviderHealth());
};

export const getTemplatesHandler = async (req, res) => {
  return res.status(StatusCodes.OK).json({ templates: listPromptTemplates() });
};
