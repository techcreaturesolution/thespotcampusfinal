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
