import { StatusCodes } from "http-status-codes";
import { companyRecruiterService } from "./companyRecruiter.service.js";
import { verifyJWT } from "../../utils/tokenUtils.js";

const getReqMeta = (req) => ({
  ip: req.ip || "",
  userAgent: req.get("user-agent") || "",
  origin: req.headers.origin || "",
});

const resolveOptionalActor = (req) => {
  if (req.user) return req.user;
  let token = null;
  if (req.headers.authorization?.startsWith("Bearer ")) {
    token = req.headers.authorization.split(" ")[1];
  } else if (req.cookies?.token) {
    token = req.cookies.token;
  }
  if (!token) return null;
  try {
    const decoded = verifyJWT(token);
    return { userId: decoded.userId, role: decoded.role, companyId: decoded.companyId || null };
  } catch {
    return null;
  }
};

export const getRecruiterMeta = async (_req, res) => {
  res.status(StatusCodes.OK).json(companyRecruiterService.getRecruiterMeta());
};

export const getMyRecruiterMemberships = async (req, res) => {
  const data = await companyRecruiterService.listMyCompanyMemberships(req.user);
  res.status(StatusCodes.OK).json(data);
};

export const addCompanyRecruiter = async (req, res) => {
  const data = await companyRecruiterService.addRecruiter(
    req.user,
    req.params.companyId,
    req.body,
    getReqMeta(req),
  );
  res.status(StatusCodes.CREATED).json({ msg: "Company recruiter added", ...data });
};

export const listCompanyRecruiters = async (req, res) => {
  const data = await companyRecruiterService.listRecruitersForCompany(
    req.user,
    req.params.companyId,
    req.query,
  );
  res.status(StatusCodes.OK).json(data);
};

export const getCompanyRecruiterById = async (req, res) => {
  const data = await companyRecruiterService.getRecruiterById(req.user, req.params.recruiterId);
  res.status(StatusCodes.OK).json(data);
};

export const updateCompanyRecruiter = async (req, res) => {
  const data = await companyRecruiterService.updateRecruiter(
    req.user,
    req.params.recruiterId,
    req.body,
    getReqMeta(req),
  );
  res.status(StatusCodes.OK).json({ msg: "Company recruiter updated", ...data });
};

export const updateCompanyRecruiterRole = async (req, res) => {
  const data = await companyRecruiterService.changeRecruiterRole(
    req.user,
    req.params.recruiterId,
    req.body,
    getReqMeta(req),
  );
  res.status(StatusCodes.OK).json({ msg: "Recruiter role updated", ...data });
};

export const getPrimaryCompanyRecruiter = async (req, res) => {
  const data = await companyRecruiterService.getPrimaryRecruiter(req.user, req.params.companyId);
  res.status(StatusCodes.OK).json(data);
};

export const setPrimaryCompanyRecruiter = async (req, res) => {
  const targetRecruiterId = req.params.recruiterId || req.body.recruiter_id;
  const data = await companyRecruiterService.setPrimaryRecruiter(
    req.user,
    targetRecruiterId,
    {
      expectedCompanyId: req.params.companyId || null,
      reason: req.body?.reason || "",
    },
    getReqMeta(req),
  );
  res.status(StatusCodes.OK).json({
    msg: data.changed === false ? "Recruiter is already primary" : "Primary recruiter updated",
    ...data,
  });
};

export const unassignPrimaryCompanyRecruiter = async (req, res) => {
  const data = await companyRecruiterService.unassignPrimaryRecruiter(
    req.user,
    req.params.companyId,
    { reason: req.body?.reason || "" },
    getReqMeta(req),
  );
  res.status(StatusCodes.OK).json({ msg: "Primary recruiter unassigned", ...data });
};

export const updateCompanyRecruiterStatus = async (req, res) => {
  const data = await companyRecruiterService.changeRecruiterStatus(
    req.user,
    req.params.recruiterId,
    req.body.status,
    { replacementPrimaryRecruiterId: req.body.replacement_primary_recruiter_id || null },
    getReqMeta(req),
  );
  res.status(StatusCodes.OK).json({ msg: "Recruiter status updated", ...data });
};

export const removeCompanyRecruiter = async (req, res) => {
  const data = await companyRecruiterService.removeRecruiter(
    req.user,
    req.params.recruiterId,
    req.body || {},
    getReqMeta(req),
  );
  res.status(StatusCodes.OK).json({ msg: "Recruiter removed from company", ...data });
};

export const inviteCompanyRecruiter = async (req, res) => {
  const data = await companyRecruiterService.inviteRecruiter(
    req.user,
    req.params.companyId,
    req.body,
    getReqMeta(req),
  );
  res.status(StatusCodes.CREATED).json({ msg: "Recruiter invitation sent", ...data });
};

export const listCompanyRecruiterInvitations = async (req, res) => {
  const data = await companyRecruiterService.listInvitationsForCompany(
    req.user,
    req.params.companyId,
    req.query,
  );
  res.status(StatusCodes.OK).json(data);
};

export const resendCompanyRecruiterInvitation = async (req, res) => {
  const data = await companyRecruiterService.resendInvitation(
    req.user,
    req.params.id,
    getReqMeta(req),
  );
  res.status(StatusCodes.OK).json({ msg: "Recruiter invitation resent", ...data });
};

export const revokeCompanyRecruiterInvitation = async (req, res) => {
  const data = await companyRecruiterService.revokeInvitation(
    req.user,
    req.params.id,
    getReqMeta(req),
  );
  res.status(StatusCodes.OK).json({ msg: "Recruiter invitation revoked", ...data });
};

export const acceptCompanyRecruiterInvitation = async (req, res) => {
  const actor = resolveOptionalActor(req);
  const data = await companyRecruiterService.acceptInvitation(
    req.params.token,
    req.body || {},
    actor,
    getReqMeta(req),
  );
  res.status(StatusCodes.OK).json({ msg: "Invitation accepted", ...data });
};
