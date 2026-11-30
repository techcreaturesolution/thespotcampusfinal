import { StatusCodes } from "http-status-codes";
import { COMPANY_LIFECYCLE_ACTIONS } from "../../utils/constants.js";
import { companyMasterService } from "./company.master.service.js";

const getReqMeta = (req) => ({
  ip: req.ip || "",
  userAgent: req.get("user-agent") || "",
  rawBody: req.body || {},
});

export const getCompanyMasterMeta = async (_req, res) => {
  res.status(StatusCodes.OK).json(companyMasterService.getCompanyMasterMeta());
};

export const createCompanyMaster = async (req, res) => {
  const data = await companyMasterService.createCompanyMaster(
    req.user,
    req.body,
    req.file || null,
    getReqMeta(req),
  );
  res.status(StatusCodes.CREATED).json({ msg: "Company created successfully", ...data });
};

export const listCompanies = async (req, res) => {
  const data = await companyMasterService.listCompanies(req.user, req.query);
  res.status(StatusCodes.OK).json(data);
};

export const getCompanyById = async (req, res) => {
  const data = await companyMasterService.getCompanyById(req.user, req.params.id);
  res.status(StatusCodes.OK).json(data);
};

export const updateCompanyMaster = async (req, res) => {
  const data = await companyMasterService.updateCompanyMaster(
    req.user,
    req.params.id,
    req.body,
    req.file || null,
    getReqMeta(req),
  );
  res.status(StatusCodes.OK).json({ msg: "Company updated successfully", ...data });
};

export const changeCompanyLifecycleStatus = async (req, res) => {
  const data = await companyMasterService.changeCompanyLifecycleStatus(
    req.user,
    req.params.id,
    req.body.lifecycle_status,
    getReqMeta(req),
  );
  res.status(StatusCodes.OK).json({ msg: "Company status updated", ...data });
};

export const archiveCompany = async (req, res) => {
  const data = await companyMasterService.archiveOrDeleteCompany(
    req.user,
    req.params.id,
    getReqMeta(req),
  );
  res.status(StatusCodes.OK).json(data);
};

export const removeCompanyLogo = async (req, res) => {
  const data = await companyMasterService.removeCompanyLogo(
    req.user,
    req.params.id,
    getReqMeta(req),
  );
  res.status(StatusCodes.OK).json({ msg: "Company logo removed", ...data });
};

export const getCompanyLifecycle = async (req, res) => {
  const data = await companyMasterService.getCompanyLifecycleState(req.user, req.params.id);
  res.status(StatusCodes.OK).json(data);
};

export const getCompanyLifecycleHistory = async (req, res) => {
  const data = await companyMasterService.getCompanyLifecycleHistory(
    req.user,
    req.params.id,
    req.query,
  );
  res.status(StatusCodes.OK).json(data);
};

const handleLifecycleAction = (action) => async (req, res) => {
  const data = await companyMasterService.transitionCompanyLifecycle(
    req.user,
    req.params.id,
    {
      action,
      reason: req.body?.reason || "",
      idempotency_key: req.body?.idempotency_key || req.get("idempotency-key") || "",
      expected_version: req.body?.expected_version ?? null,
    },
    getReqMeta(req),
  );
  res.status(StatusCodes.OK).json(data);
};

export const activateCompanyLifecycle = handleLifecycleAction(COMPANY_LIFECYCLE_ACTIONS.ACTIVATE);
export const deactivateCompanyLifecycle = handleLifecycleAction(COMPANY_LIFECYCLE_ACTIONS.DEACTIVATE);
export const suspendCompanyLifecycle = handleLifecycleAction(COMPANY_LIFECYCLE_ACTIONS.SUSPEND);
export const archiveCompanyLifecycle = handleLifecycleAction(COMPANY_LIFECYCLE_ACTIONS.ARCHIVE);
export const restoreCompanyLifecycle = handleLifecycleAction(COMPANY_LIFECYCLE_ACTIONS.RESTORE);
