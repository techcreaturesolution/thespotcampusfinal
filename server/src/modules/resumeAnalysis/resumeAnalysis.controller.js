import { StatusCodes } from "http-status-codes";
import {
  analyzeResume,
  approveSectionRewrite,
  deleteMyResume,
  generateSectionRewrite,
  getMyResumes,
  uploadOrReplaceResume,
} from "./resumeAnalysis.service.js";
import {
  compareFeedbackVersions,
  generateOrGetFeedbackForAnalysis,
  getMyFeedbackReports,
  updateFeedbackItemStatus,
} from "./resumeFeedback.service.js";

function actorFromReq(req) {
  return {
    userId: req.user?.userId || null,
    role: req.user?.role || null,
    instituteId: req.user?.instituteId || req.user?.collegeId || null,
    collegeId: req.user?.collegeId || req.user?.instituteId || null,
  };
}

export const uploadResumeHandler = async (req, res) => {
  const data = await uploadOrReplaceResume(actorFromReq(req), req.file);
  return res.status(StatusCodes.CREATED).json(data);
};

export const getMyResumesHandler = async (req, res) => {
  const data = await getMyResumes(actorFromReq(req));
  return res.status(StatusCodes.OK).json(data);
};

export const deleteMyResumeHandler = async (req, res) => {
  const data = await deleteMyResume(req.params.resumeId, actorFromReq(req));
  return res.status(StatusCodes.OK).json(data);
};

export const analyzeResumeHandler = async (req, res) => {
  const data = await analyzeResume(req.params.resumeId, actorFromReq(req), req.body);
  return res.status(StatusCodes.OK).json(data);
};

export const generateSectionRewriteHandler = async (req, res) => {
  const data = await generateSectionRewrite(req.params.resumeId, actorFromReq(req), req.body);
  return res.status(StatusCodes.CREATED).json(data);
};

export const approveSectionRewriteHandler = async (req, res) => {
  const data = await approveSectionRewrite(req.params.rewriteId, actorFromReq(req));
  return res.status(StatusCodes.OK).json(data);
};

export const generateFeedbackHandler = async (req, res) => {
  const data = await generateOrGetFeedbackForAnalysis(req.params.analysisId, actorFromReq(req), req.body);
  return res.status(StatusCodes.OK).json(data);
};

export const getMyFeedbackReportsHandler = async (req, res) => {
  const data = await getMyFeedbackReports(actorFromReq(req));
  return res.status(StatusCodes.OK).json(data);
};

export const updateFeedbackItemStatusHandler = async (req, res) => {
  const data = await updateFeedbackItemStatus(
    req.params.feedbackId,
    req.params.itemId,
    req.body?.status,
    actorFromReq(req),
  );
  return res.status(StatusCodes.OK).json(data);
};

export const compareFeedbackVersionsHandler = async (req, res) => {
  const data = await compareFeedbackVersions(req.query.feedbackIdA, req.query.feedbackIdB, actorFromReq(req));
  return res.status(StatusCodes.OK).json(data);
};
