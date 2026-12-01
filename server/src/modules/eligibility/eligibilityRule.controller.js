import { StatusCodes } from "http-status-codes";
import {
  calculateEligibleStudentsForJob,
  deleteSingleEligibilityRule,
  evaluateStudentEligibilityForJob,
  getEligibilityRegistryMeta,
  getJobEligibilityRules,
  getOpportunityEligibilityResults,
  getStudentOpportunityEligibilityResult,
  upsertJobEligibilityRules,
  upsertSingleEligibilityRule,
} from "./eligibilityRule.service.js";
import { sanitizeEligibilityResultForStudent } from "./rejectionReason.service.js";
import {
  createEligibilityOverride,
  getEligibilityWithOverride,
  revertEligibilityOverride,
} from "./eligibilityOverride.service.js";
import {
  getEligibilityHistory,
  getOpportunityEligibilityHistory,
} from "./eligibilityHistory.service.js";

export const getEligibilityRegistryHandler = async (_req, res) => {
  try {
    const ruleTypes = getEligibilityRegistryMeta();
    res.status(StatusCodes.OK).json({ ruleTypes });
  } catch (error) {
    res
      .status(error.statusCode || StatusCodes.INTERNAL_SERVER_ERROR)
      .json({ error: error.message });
  }
};

export const getJobEligibilityRulesHandler = async (req, res) => {
  try {
    const ruleSet = await getJobEligibilityRules(req.params.id, req.user);
    res.status(StatusCodes.OK).json({ ruleSet });
  } catch (error) {
    res
      .status(error.statusCode || StatusCodes.INTERNAL_SERVER_ERROR)
      .json({ error: error.message });
  }
};

export const upsertJobEligibilityRulesHandler = async (req, res) => {
  try {
    const ruleSet = await upsertJobEligibilityRules(req.params.id, req.body || {}, req.user);
    res.status(StatusCodes.OK).json({ msg: "Eligibility rules saved", ruleSet });
  } catch (error) {
    res
      .status(error.statusCode || StatusCodes.INTERNAL_SERVER_ERROR)
      .json({ error: error.message });
  }
};

export const upsertSingleEligibilityRuleHandler = async (req, res) => {
  try {
    const ruleSet = await upsertSingleEligibilityRule(
      req.params.id,
      req.params.ruleId,
      req.body || {},
      req.user,
    );
    res.status(StatusCodes.OK).json({ msg: "Eligibility rule updated", ruleSet });
  } catch (error) {
    res
      .status(error.statusCode || StatusCodes.INTERNAL_SERVER_ERROR)
      .json({ error: error.message });
  }
};

export const deleteSingleEligibilityRuleHandler = async (req, res) => {
  try {
    const ruleSet = await deleteSingleEligibilityRule(req.params.id, req.params.ruleId, req.user);
    res.status(StatusCodes.OK).json({ msg: "Eligibility rule deleted", ruleSet });
  } catch (error) {
    res
      .status(error.statusCode || StatusCodes.INTERNAL_SERVER_ERROR)
      .json({ error: error.message });
  }
};

export const evaluateEligibilityHandler = async (req, res) => {
  try {
    const studentId = req.body?.studentId || req.query?.studentId || null;
    const evaluation = await evaluateStudentEligibilityForJob(req.params.id, studentId, req.user);
    const payload =
      req.user?.role === "Student" ? sanitizeEligibilityResultForStudent(evaluation) : evaluation;
    res.status(StatusCodes.OK).json({ evaluation: payload });
  } catch (error) {
    res
      .status(error.statusCode || StatusCodes.INTERNAL_SERVER_ERROR)
      .json({ error: error.message });
  }
};

export const evaluateBulkEligibilityHandler = async (req, res) => {
  try {
    const studentIds = Array.isArray(req.body?.studentIds) ? req.body.studentIds : null;
    const onlyEligible = req.body?.onlyEligible === true || req.query?.onlyEligible === "true";
    const summary = await calculateEligibleStudentsForJob(req.params.id, req.user, {
      studentIds,
      onlyEligible,
    });
    res.status(StatusCodes.OK).json({ eligibility: summary });
  } catch (error) {
    res
      .status(error.statusCode || StatusCodes.INTERNAL_SERVER_ERROR)
      .json({ error: error.message });
  }
};

export const getEligibilityResultsHandler = async (req, res) => {
  try {
    const data = await getOpportunityEligibilityResults(req.params.id, req.user, req.query || {});
    res.status(StatusCodes.OK).json(data);
  } catch (error) {
    res
      .status(error.statusCode || StatusCodes.INTERNAL_SERVER_ERROR)
      .json({ error: error.message });
  }
};

export const getStudentEligibilityResultHandler = async (req, res) => {
  try {
    const result = await getStudentOpportunityEligibilityResult(
      req.params.id,
      req.params.studentId,
      req.user,
    );
    res.status(StatusCodes.OK).json({ result });
  } catch (error) {
    res
      .status(error.statusCode || StatusCodes.INTERNAL_SERVER_ERROR)
      .json({ error: error.message });
  }
};

export const createEligibilityOverrideHandler = async (req, res) => {
  try {
    const body = req.body || {};
    const decision =
      body.decision !== undefined
        ? body.decision
        : body.eligible !== undefined
          ? body.eligible
          : body.status;
    const result = await createEligibilityOverride({
      opportunityId: req.params.id,
      studentId: req.params.studentId,
      decision,
      reason: body.reason,
      actor: req.user,
      body,
    });
    res.status(StatusCodes.OK).json({ msg: "Eligibility override applied", result });
  } catch (error) {
    res
      .status(error.statusCode || StatusCodes.INTERNAL_SERVER_ERROR)
      .json({ error: error.message });
  }
};

export const revertEligibilityOverrideHandler = async (req, res) => {
  try {
    const body = req.body || {};
    const result = await revertEligibilityOverride({
      opportunityId: req.params.id,
      studentId: req.params.studentId,
      reason: body.reason || "Override reverted by authorized user",
      actor: req.user,
      body,
    });
    res.status(StatusCodes.OK).json({ msg: "Eligibility override reverted", result });
  } catch (error) {
    res
      .status(error.statusCode || StatusCodes.INTERNAL_SERVER_ERROR)
      .json({ error: error.message });
  }
};

export const getEligibilityWithOverrideHandler = async (req, res) => {
  try {
    const result = await getEligibilityWithOverride(
      req.params.id,
      req.params.studentId,
      req.user,
    );
    res.status(StatusCodes.OK).json({ result });
  } catch (error) {
    res
      .status(error.statusCode || StatusCodes.INTERNAL_SERVER_ERROR)
      .json({ error: error.message });
  }
};

export const getOpportunityEligibilityHistoryHandler = async (req, res) => {
  try {
    const history = await getOpportunityEligibilityHistory(
      req.params.id,
      req.user,
      req.query || {},
    );
    res.status(StatusCodes.OK).json(history);
  } catch (error) {
    res
      .status(error.statusCode || StatusCodes.INTERNAL_SERVER_ERROR)
      .json({ error: error.message });
  }
};

export const getStudentEligibilityHistoryHandler = async (req, res) => {
  try {
    const history = await getEligibilityHistory(
      req.params.id,
      req.params.studentId,
      req.user,
      req.query || {},
    );
    res.status(StatusCodes.OK).json(history);
  } catch (error) {
    res
      .status(error.statusCode || StatusCodes.INTERNAL_SERVER_ERROR)
      .json({ error: error.message });
  }
};
