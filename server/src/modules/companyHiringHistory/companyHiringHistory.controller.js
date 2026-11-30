import { StatusCodes } from "http-status-codes";
import { companyHiringHistoryService } from "./companyHiringHistory.service.js";

const buildRequestMeta = (req) => ({
  ipAddress: req.ip || req.headers?.["x-forwarded-for"] || "",
  userAgent: req.get?.("user-agent") || "",
});

export const getHiringHistoryMeta = async (_req, res) => {
  res.status(StatusCodes.OK).json(companyHiringHistoryService.getHiringHistoryMeta());
};

export const listCompanyHiringHistory = async (req, res) => {
  const data = await companyHiringHistoryService.listCompanyHiringHistory(
    req.user,
    req.params.companyId,
    req.query,
  );
  res.status(StatusCodes.OK).json(data);
};

export const getCompanyHiringSummary = async (req, res) => {
  const summary = await companyHiringHistoryService.getCompanyHiringSummary(
    req.user,
    req.params.companyId,
  );
  res.status(StatusCodes.OK).json(summary);
};

export const finalizeFromJob = async (req, res) => {
  const history = await companyHiringHistoryService.finalizeFromJob(
    req.user,
    req.params.companyId,
    req.params.jobId,
    req.body,
    buildRequestMeta(req),
  );
  res.status(StatusCodes.CREATED).json({ history });
};

export const recordHiringHistory = async (req, res) => {
  const history = await companyHiringHistoryService.recordHiringHistory(
    req.user,
    req.params.companyId,
    req.body,
    buildRequestMeta(req),
  );
  res.status(StatusCodes.CREATED).json({ history });
};

export const getHiringHistoryDetail = async (req, res) => {
  const history = await companyHiringHistoryService.getHiringHistoryDetail(
    req.user,
    req.params.historyId,
    req.params.companyId || null,
  );
  res.status(StatusCodes.OK).json({ history });
};

export const correctHiringHistory = async (req, res) => {
  const history = await companyHiringHistoryService.correctHiringHistory(
    req.user,
    req.params.historyId,
    req.body,
    buildRequestMeta(req),
  );
  res.status(StatusCodes.OK).json({ history });
};

export const archiveHiringHistory = async (req, res) => {
  const result = await companyHiringHistoryService.archiveHiringHistory(
    req.user,
    req.params.historyId,
    req.body,
    buildRequestMeta(req),
  );
  res.status(StatusCodes.OK).json(result);
};
