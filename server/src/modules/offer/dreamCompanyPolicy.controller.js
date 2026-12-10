import { StatusCodes } from "http-status-codes";
import tbl_offer from "./offer.model.js";
import {
  activatePolicy,
  assignDreamCompany,
  createPolicy,
  deactivatePolicy,
  evaluateDreamCompanyPolicy,
  getDreamPolicyReport,
  getStudentDreamState,
  getStudentEvaluationsHistory,
  listDreamCompanies,
  listPolicies,
  overridePolicyDecision,
  removeDreamCompany,
  updatePolicy,
} from "./dreamCompanyPolicy.service.js";
import { toObjectId } from "../exam/aptitude.service.js";

function buildActor(req) {
  const canonical = req.user?.canonicalRole || req.user?.role || null;
  let effectiveRole = req.user?.role || null;
  if (canonical === "Super Admin") effectiveRole = "Admin";
  else if (canonical === "TPO / Placement Officer") effectiveRole = "TPO";
  else if (canonical === "College Admin") effectiveRole = "College";

  return {
    userId: req.user?.userId || req.user?.id || null,
    role: effectiveRole,
    instituteId:
      req.user?.instituteId ||
      req.user?.institute_id ||
      req.user?.scope?.instituteId ||
      req.user?.scope?.collegeId ||
      null,
    collegeId:
      req.user?.collegeId ||
      req.user?.college_id ||
      req.user?.scope?.collegeId ||
      null,
  };
}

function handleError(res, error) {
  const status = error.statusCode || StatusCodes.INTERNAL_SERVER_ERROR;
  return res.status(status).json({
    msg: error.message || "Unexpected error",
    code: error.code || null,
  });
}

export async function listPoliciesHandler(req, res) {
  try {
    const data = await listPolicies(req.query || {}, buildActor(req));
    res.status(StatusCodes.OK).json(data);
  } catch (error) {
    handleError(res, error);
  }
}

export async function createPolicyHandler(req, res) {
  try {
    const policy = await createPolicy(req.body || {}, buildActor(req));
    res.status(StatusCodes.CREATED).json({ msg: "Dream Company Policy created", policy });
  } catch (error) {
    handleError(res, error);
  }
}

export async function updatePolicyHandler(req, res) {
  try {
    const policy = await updatePolicy(req.params.id, req.body || {}, buildActor(req));
    res.status(StatusCodes.OK).json({ msg: "Dream Company Policy updated", policy });
  } catch (error) {
    handleError(res, error);
  }
}

export async function activatePolicyHandler(req, res) {
  try {
    const policy = await activatePolicy(req.params.id, buildActor(req));
    res.status(StatusCodes.OK).json({ msg: "Dream Company Policy activated", policy });
  } catch (error) {
    handleError(res, error);
  }
}

export async function deactivatePolicyHandler(req, res) {
  try {
    const policy = await deactivatePolicy(req.params.id, buildActor(req));
    res.status(StatusCodes.OK).json({ msg: "Dream Company Policy deactivated", policy });
  } catch (error) {
    handleError(res, error);
  }
}

export async function listDreamCompaniesHandler(req, res) {
  try {
    const data = await listDreamCompanies(req.query || {}, buildActor(req));
    res.status(StatusCodes.OK).json(data);
  } catch (error) {
    handleError(res, error);
  }
}

export async function assignDreamCompanyHandler(req, res) {
  try {
    const entry = await assignDreamCompany(req.body || {}, buildActor(req));
    res.status(StatusCodes.CREATED).json({ msg: "Dream company assigned", entry });
  } catch (error) {
    handleError(res, error);
  }
}

export async function updateDreamCompanyHandler(req, res) {
  try {
    const entry = await assignDreamCompany(
      { ...(req.body || {}), company_id: req.params.companyId },
      buildActor(req),
    );
    res.status(StatusCodes.OK).json({ msg: "Dream company updated", entry });
  } catch (error) {
    handleError(res, error);
  }
}

export async function removeDreamCompanyHandler(req, res) {
  try {
    const entry = await removeDreamCompany(req.params.companyId, req.query || {}, buildActor(req));
    res.status(StatusCodes.OK).json({ msg: "Dream company removed", entry });
  } catch (error) {
    handleError(res, error);
  }
}

export async function evaluatePolicyHandler(req, res) {
  try {
    const actor = buildActor(req);
    const offerId = toObjectId(req.body?.offer_id, "offer_id");
    const offer = await tbl_offer.findById(offerId);
    if (!offer) {
      return res.status(StatusCodes.NOT_FOUND).json({ msg: "Offer not found" });
    }
    if (actor.role === "Student" && String(offer.student_id) !== String(actor.userId)) {
      return res.status(StatusCodes.FORBIDDEN).json({ msg: "Access denied" });
    }
    const evaluation = await evaluateDreamCompanyPolicy({
      offer,
      studentId: offer.student_id,
      checkpoint: "MANUAL_EVALUATE",
      actor,
      persist: false,
    });
    return res.status(StatusCodes.OK).json({ evaluation });
  } catch (error) {
    return handleError(res, error);
  }
}

export async function overridePolicyHandler(req, res) {
  try {
    const override = await overridePolicyDecision(req.body || {}, buildActor(req));
    res.status(StatusCodes.OK).json({ msg: "Dream Company Policy override recorded", override });
  } catch (error) {
    handleError(res, error);
  }
}

export async function getStudentEvaluationsHandler(req, res) {
  try {
    const data = await getStudentEvaluationsHistory(req.params.studentId, buildActor(req));
    res.status(StatusCodes.OK).json(data);
  } catch (error) {
    handleError(res, error);
  }
}

export async function getStudentDreamStateHandler(req, res) {
  try {
    const data = await getStudentDreamState(req.params.studentId, buildActor(req));
    res.status(StatusCodes.OK).json(data);
  } catch (error) {
    handleError(res, error);
  }
}

export async function getDreamPolicyReportHandler(req, res) {
  try {
    const report = await getDreamPolicyReport(req.query || {}, buildActor(req));
    res.status(StatusCodes.OK).json({ report });
  } catch (error) {
    handleError(res, error);
  }
}
