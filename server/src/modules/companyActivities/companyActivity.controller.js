import { StatusCodes } from "http-status-codes";
import { companyActivityService } from "./companyActivity.service.js";

export const getCompanyActivityMeta = async (_req, res) => {
  res.status(StatusCodes.OK).json(companyActivityService.getActivityMeta());
};

export const listCompanyActivities = async (req, res) => {
  const data = await companyActivityService.listCompanyActivities(
    req.user,
    req.params.companyId,
    req.query,
  );
  res.status(StatusCodes.OK).json(data);
};

export const createCompanyActivity = async (req, res) => {
  const activity = await companyActivityService.createCompanyActivity(
    req.user,
    req.params.companyId,
    req.body,
  );
  res.status(StatusCodes.CREATED).json({ msg: "Company activity logged", activity });
};
