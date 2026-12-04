import { StatusCodes } from "http-status-codes";
import {
  archiveCompanyMockTemplate,
  assignQuestionRules,
  configureTemplateSections,
  createCompanyMockTemplate,
  duplicateCompanyMockTemplate,
  generateMockExamFromTemplate,
  getAdminCompanyAnalytics,
  getCompanyMockTemplateDetails,
  getStudentCompanyAnalytics,
  getStudentCompanyMockDashboard,
  listCompanyMockTemplates,
  publishCompanyMockTemplate,
  scheduleCompanyMockTest,
  startCompanyMockAttempt,
  submitCompanyMockAttempt,
  updateCompanyMockTemplate,
} from "./companyMockTemplate.service.js";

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
    msg: err.message || "Unexpected company mock template error",
    code: err.code || null,
  });
}

// Manager handlers
export async function createTemplateHandler(req, res) {
  try {
    const template = await createCompanyMockTemplate(req.body || {}, actorFromReq(req));
    res.status(StatusCodes.CREATED).json({ success: true, template });
  } catch (err) {
    handleError(res, err);
  }
}

export async function updateTemplateHandler(req, res) {
  try {
    const template = await updateCompanyMockTemplate(
      req.params.templateId,
      req.body || {},
      actorFromReq(req),
    );
    res.status(StatusCodes.OK).json({ success: true, template });
  } catch (err) {
    handleError(res, err);
  }
}

export async function listTemplatesHandler(req, res) {
  try {
    const data = await listCompanyMockTemplates(req.query || {}, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, ...data });
  } catch (err) {
    handleError(res, err);
  }
}

export async function getTemplateDetailsHandler(req, res) {
  try {
    const data = await getCompanyMockTemplateDetails(req.params.templateId, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, ...data });
  } catch (err) {
    handleError(res, err);
  }
}

export async function publishTemplateHandler(req, res) {
  try {
    const template = await publishCompanyMockTemplate(req.params.templateId, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, template });
  } catch (err) {
    handleError(res, err);
  }
}

export async function archiveTemplateHandler(req, res) {
  try {
    const template = await archiveCompanyMockTemplate(req.params.templateId, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, template });
  } catch (err) {
    handleError(res, err);
  }
}

export async function duplicateTemplateHandler(req, res) {
  try {
    const template = await duplicateCompanyMockTemplate(req.params.templateId, actorFromReq(req));
    res.status(StatusCodes.CREATED).json({ success: true, template });
  } catch (err) {
    handleError(res, err);
  }
}

export async function configureSectionsHandler(req, res) {
  try {
    const sections = await configureTemplateSections(
      req.params.templateId,
      req.body?.sections || [],
      actorFromReq(req),
    );
    res.status(StatusCodes.OK).json({ success: true, sections });
  } catch (err) {
    handleError(res, err);
  }
}

export async function assignQuestionRulesHandler(req, res) {
  try {
    const rules = await assignQuestionRules(
      req.params.templateId,
      req.body?.rules || [],
      actorFromReq(req),
    );
    res.status(StatusCodes.OK).json({ success: true, rules });
  } catch (err) {
    handleError(res, err);
  }
}

export async function generateMockExamHandler(req, res) {
  try {
    const data = await generateMockExamFromTemplate(req.params.templateId, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, ...data });
  } catch (err) {
    handleError(res, err);
  }
}

export async function getAdminCompanyAnalyticsHandler(req, res) {
  try {
    const analytics = await getAdminCompanyAnalytics(req.query || {}, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, analytics });
  } catch (err) {
    handleError(res, err);
  }
}

export async function scheduleCompanyMockHandler(req, res) {
  try {
    const schedule = await scheduleCompanyMockTest(
      req.params.templateId,
      req.body || {},
      actorFromReq(req),
    );
    res.status(StatusCodes.CREATED).json({ success: true, schedule });
  } catch (err) {
    handleError(res, err);
  }
}

// Student handlers
export async function getStudentCompanyDashboardHandler(req, res) {
  try {
    const data = await getStudentCompanyMockDashboard(req.query || {}, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, ...data });
  } catch (err) {
    handleError(res, err);
  }
}

export async function startCompanyMockHandler(req, res) {
  try {
    const data = await startCompanyMockAttempt(req.params.templateId, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, ...data });
  } catch (err) {
    handleError(res, err);
  }
}

export async function submitCompanyMockHandler(req, res) {
  try {
    const data = await submitCompanyMockAttempt(
      req.params.attemptId,
      req.body?.answers || [],
      actorFromReq(req),
    );
    res.status(StatusCodes.OK).json({ success: true, ...data });
  } catch (err) {
    handleError(res, err);
  }
}

export async function getStudentCompanyAnalyticsHandler(req, res) {
  try {
    const analytics = await getStudentCompanyAnalytics(actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, analytics });
  } catch (err) {
    handleError(res, err);
  }
}
