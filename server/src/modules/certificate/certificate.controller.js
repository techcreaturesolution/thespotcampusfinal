import { StatusCodes } from "http-status-codes";
import {
  approveCertificate,
  bulkGenerateCertificates,
  createCertificateTemplate,
  deleteOrArchiveCertificateTemplate,
  downloadCertificatePdf,
  evaluateStudentCertificateEligibility,
  generateCertificate,
  getCertificateEligibilityDashboard,
  getCertificateReports,
  getCertificateTemplateById,
  getMyCertificates,
  issueCertificate,
  listCertificateTemplates,
  reissueCertificate,
  revokeCertificate,
  toggleCertificateTemplateStatus,
  updateCertificateTemplate,
  upsertCertificateEligibilityRule,
  verifyCertificatePublic,
} from "./certificate.service.js";

function actorFromReq(req) {
  return {
    userId: req.user?.userId || req.user?.id || null,
    role: req.user?.role || null,
    instituteId: req.user?.instituteId || req.user?.institute_id || null,
    collegeId: req.user?.collegeId || req.user?.college_id || null,
  };
}

function handleError(res, err) {
  return res.status(err.statusCode || StatusCodes.INTERNAL_SERVER_ERROR).json({
    success: false,
    msg: err.message || "Unexpected certificate error",
    code: err.code || null,
  });
}

export async function listTemplatesHandler(req, res) {
  try {
    const data = await listCertificateTemplates(req.query || {}, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, ...data });
  } catch (err) {
    handleError(res, err);
  }
}

export async function createTemplateHandler(req, res) {
  try {
    const template = await createCertificateTemplate(req.body || {}, actorFromReq(req));
    res.status(StatusCodes.CREATED).json({ success: true, template });
  } catch (err) {
    handleError(res, err);
  }
}

export async function getTemplateHandler(req, res) {
  try {
    const template = await getCertificateTemplateById(req.params.id, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, template });
  } catch (err) {
    handleError(res, err);
  }
}

export async function updateTemplateHandler(req, res) {
  try {
    const template = await updateCertificateTemplate(req.params.id, req.body || {}, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, template });
  } catch (err) {
    handleError(res, err);
  }
}

export async function toggleTemplateStatusHandler(req, res) {
  try {
    const template = await toggleCertificateTemplateStatus(
      req.params.id,
      req.body?.is_active,
      actorFromReq(req),
    );
    res.status(StatusCodes.OK).json({ success: true, template });
  } catch (err) {
    handleError(res, err);
  }
}

export async function deleteTemplateHandler(req, res) {
  try {
    const data = await deleteOrArchiveCertificateTemplate(req.params.id, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, ...data });
  } catch (err) {
    handleError(res, err);
  }
}

export async function upsertRuleHandler(req, res) {
  try {
    const rule = await upsertCertificateEligibilityRule(req.body || {}, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, rule });
  } catch (err) {
    handleError(res, err);
  }
}

export async function getEligibilityDashboardHandler(req, res) {
  try {
    const data = await getCertificateEligibilityDashboard(req.query || {}, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, ...data });
  } catch (err) {
    handleError(res, err);
  }
}

export async function getStudentEligibilityHandler(req, res) {
  try {
    const actor = actorFromReq(req);
    const data = await evaluateStudentCertificateEligibility({
      studentId: req.params.studentId,
      programId: req.query?.training_program_id,
      batchId: req.query?.training_batch_id,
      instituteId: actor.instituteId || actor.collegeId,
    });
    res.status(StatusCodes.OK).json({ success: true, ...data });
  } catch (err) {
    handleError(res, err);
  }
}

export async function generateCertificateHandler(req, res) {
  try {
    const certificate = await generateCertificate(req.body || {}, actorFromReq(req));
    res.status(StatusCodes.CREATED).json({ success: true, certificate });
  } catch (err) {
    handleError(res, err);
  }
}

export async function bulkGenerateCertificatesHandler(req, res) {
  try {
    const data = await bulkGenerateCertificates(req.body || {}, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, ...data });
  } catch (err) {
    handleError(res, err);
  }
}

export async function approveCertificateHandler(req, res) {
  try {
    const certificate = await approveCertificate(req.params.id, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, certificate });
  } catch (err) {
    handleError(res, err);
  }
}

export async function issueCertificateHandler(req, res) {
  try {
    const certificate = await issueCertificate(req.params.id, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, certificate });
  } catch (err) {
    handleError(res, err);
  }
}

export async function reissueCertificateHandler(req, res) {
  try {
    const certificate = await reissueCertificate(
      req.params.id,
      req.body?.reason || "",
      actorFromReq(req),
    );
    res.status(StatusCodes.CREATED).json({ success: true, certificate });
  } catch (err) {
    handleError(res, err);
  }
}

export async function revokeCertificateHandler(req, res) {
  try {
    const certificate = await revokeCertificate(
      req.params.id,
      req.body?.reason || "",
      actorFromReq(req),
    );
    res.status(StatusCodes.OK).json({ success: true, certificate });
  } catch (err) {
    handleError(res, err);
  }
}

export async function getMyCertificatesHandler(req, res) {
  try {
    const data = await getMyCertificates(actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, ...data });
  } catch (err) {
    handleError(res, err);
  }
}

export async function downloadCertificatePdfHandler(req, res) {
  try {
    const { certificate_id, pdfBuffer } = await downloadCertificatePdf(
      req.params.id,
      actorFromReq(req),
    );
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="${certificate_id}.pdf"`);
    res.status(StatusCodes.OK).send(pdfBuffer);
  } catch (err) {
    handleError(res, err);
  }
}

export async function verifyCertificatePublicHandler(req, res) {
  try {
    const data = await verifyCertificatePublic(req.params.certificateId);
    res.status(StatusCodes.OK).json({ success: true, ...data });
  } catch (err) {
    handleError(res, err);
  }
}

export async function getCertificateReportsHandler(req, res) {
  try {
    const data = await getCertificateReports(req.query || {}, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, ...data });
  } catch (err) {
    handleError(res, err);
  }
}
