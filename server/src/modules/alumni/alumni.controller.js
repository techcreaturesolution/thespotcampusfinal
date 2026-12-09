import { StatusCodes } from "http-status-codes";
import {
  getAlumniAnalytics,
  registerAlumni,
  requestMentorship,
  reviewJobReferral,
  searchAlumniDirectory,
  submitJobReferral,
  verifyAlumniProfile,
} from "./alumni.service.js";

function actorFromReq(req) {
  return {
    userId: req.user?.userId || null,
    role: req.user?.role || null,
    instituteId: req.user?.instituteId || req.user?.collegeId || null,
    collegeId: req.user?.collegeId || req.user?.instituteId || null,
  };
}

export const registerAlumniHandler = async (req, res) => {
  const data = await registerAlumni(req.body, actorFromReq(req));
  return res.status(StatusCodes.CREATED).json(data);
};

export const verifyAlumniHandler = async (req, res) => {
  const data = await verifyAlumniProfile(req.params.id, req.body, actorFromReq(req));
  return res.status(StatusCodes.OK).json(data);
};

export const searchDirectoryHandler = async (req, res) => {
  const data = await searchAlumniDirectory(req.query, actorFromReq(req));
  return res.status(StatusCodes.OK).json(data);
};

export const requestMentorshipHandler = async (req, res) => {
  const data = await requestMentorship(req.body?.mentor_alumni_id, req.body, actorFromReq(req));
  return res.status(StatusCodes.CREATED).json(data);
};

export const submitReferralHandler = async (req, res) => {
  const data = await submitJobReferral(req.body, actorFromReq(req));
  return res.status(StatusCodes.CREATED).json(data);
};

export const reviewReferralHandler = async (req, res) => {
  const data = await reviewJobReferral(req.params.id, req.body?.status, actorFromReq(req));
  return res.status(StatusCodes.OK).json(data);
};

export const getAlumniAnalyticsHandler = async (req, res) => {
  const data = await getAlumniAnalytics(actorFromReq(req));
  return res.status(StatusCodes.OK).json(data);
};
