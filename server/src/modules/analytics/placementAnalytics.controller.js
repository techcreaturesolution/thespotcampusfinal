import { StatusCodes } from "http-status-codes";
import {
  exportDepartmentWiseReportCsv,
  getDepartmentWiseReport,
  getPlacementPercentage,
  getPlacementPercentageDrilldown,
} from "./placementAnalytics.service.js";
import {
  exportCompanyWiseRecruitmentCsv,
  getCompanyWiseRecruitmentDetail,
  getCompanyWiseRecruitmentReport,
} from "./companyRecruitment.service.js";
import {
  exportPackageAnalyticsCsv,
  getPackageAnalytics,
  getPackageAnalyticsDrilldown,
} from "./packageAnalytics.service.js";
import {
  exportUniqueStudentsPlacedCsv,
  getUniqueStudentsPlaced,
} from "./uniqueStudentsPlaced.service.js";
import {
  exportEligibleVsPlacedCsv,
  getEligibleVsPlacedDrilldown,
  getEligibleVsPlacedReport,
} from "./eligibleVsPlaced.service.js";
import {
  exportPlacementTrendsCsv,
  getPlacementTrends,
} from "./placementTrends.service.js";
import { generateAnalyticsExport } from "./reportExport.service.js";
import { getTpoDashboardAnalytics } from "./tpoDashboard.service.js";
import { getInstitutionalDashboardAnalytics } from "./institutionalDashboard.service.js";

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
    success: false,
    msg: error.message || "Unexpected analytics error",
    code: error.code || null,
  });
}

export async function getPlacementPercentageHandler(req, res) {
  try {
    const result = await getPlacementPercentage(req.query || {}, buildActor(req));
    const { _sets, ...publicData } = result;
    res.status(StatusCodes.OK).json({
      success: true,
      data: publicData,
    });
  } catch (error) {
    handleError(res, error);
  }
}

export async function getPlacementDrilldownHandler(req, res) {
  try {
    const data = await getPlacementPercentageDrilldown(req.query || {}, buildActor(req));
    res.status(StatusCodes.OK).json({
      success: true,
      data,
    });
  } catch (error) {
    handleError(res, error);
  }
}

export async function getDepartmentWiseReportHandler(req, res) {
  try {
    const data = await getDepartmentWiseReport(req.query || {}, buildActor(req));
    res.status(StatusCodes.OK).json({
      success: true,
      data,
    });
  } catch (error) {
    handleError(res, error);
  }
}

export async function exportDepartmentWiseReportHandler(req, res) {
  try {
    const csv = await exportDepartmentWiseReportCsv(req.query || {}, buildActor(req));
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader(
      "Content-Disposition",
      'attachment; filename="department-wise-placement-report.csv"',
    );
    res.status(StatusCodes.OK).send(csv);
  } catch (error) {
    handleError(res, error);
  }
}

export async function getCompanyWiseRecruitmentHandler(req, res) {
  try {
    const data = await getCompanyWiseRecruitmentReport(req.query || {}, buildActor(req));
    res.status(StatusCodes.OK).json({
      success: true,
      data,
    });
  } catch (error) {
    handleError(res, error);
  }
}

export async function getCompanyWiseRecruitmentDetailHandler(req, res) {
  try {
    const data = await getCompanyWiseRecruitmentDetail(
      req.params.companyId,
      req.query || {},
      buildActor(req),
    );
    res.status(StatusCodes.OK).json({
      success: true,
      data,
    });
  } catch (error) {
    handleError(res, error);
  }
}

export async function exportCompanyWiseRecruitmentHandler(req, res) {
  try {
    const csv = await exportCompanyWiseRecruitmentCsv(req.query || {}, buildActor(req));
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader(
      "Content-Disposition",
      'attachment; filename="company-wise-recruitment-report.csv"',
    );
    res.status(StatusCodes.OK).send(csv);
  } catch (error) {
    handleError(res, error);
  }
}

export async function getPackageAnalyticsHandler(req, res) {
  try {
    const result = await getPackageAnalytics(req.query || {}, buildActor(req));
    const { _entries, ...publicData } = result;
    res.status(StatusCodes.OK).json({
      success: true,
      data: publicData,
    });
  } catch (error) {
    handleError(res, error);
  }
}

export async function getPackageAnalyticsDrilldownHandler(req, res) {
  try {
    const data = await getPackageAnalyticsDrilldown(req.query || {}, buildActor(req));
    res.status(StatusCodes.OK).json({
      success: true,
      data,
    });
  } catch (error) {
    handleError(res, error);
  }
}

export async function exportPackageAnalyticsHandler(req, res) {
  try {
    const csv = await exportPackageAnalyticsCsv(req.query || {}, buildActor(req));
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader(
      "Content-Disposition",
      'attachment; filename="package-analytics-report.csv"',
    );
    res.status(StatusCodes.OK).send(csv);
  } catch (error) {
    handleError(res, error);
  }
}

export async function getUniqueStudentsPlacedHandler(req, res) {
  try {
    const data = await getUniqueStudentsPlaced(req.query || {}, buildActor(req));
    res.status(StatusCodes.OK).json({
      success: true,
      data,
    });
  } catch (error) {
    handleError(res, error);
  }
}

export async function exportUniqueStudentsPlacedHandler(req, res) {
  try {
    const csv = await exportUniqueStudentsPlacedCsv(req.query || {}, buildActor(req));
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader(
      "Content-Disposition",
      'attachment; filename="unique-students-placed-report.csv"',
    );
    res.status(StatusCodes.OK).send(csv);
  } catch (error) {
    handleError(res, error);
  }
}

export async function getEligibleVsPlacedHandler(req, res) {
  try {
    const result = await getEligibleVsPlacedReport(req.query || {}, buildActor(req));
    const { _sets, ...publicData } = result;
    res.status(StatusCodes.OK).json({
      success: true,
      data: publicData,
    });
  } catch (error) {
    handleError(res, error);
  }
}

export async function getEligibleVsPlacedDrilldownHandler(req, res) {
  try {
    const data = await getEligibleVsPlacedDrilldown(req.query || {}, buildActor(req));
    res.status(StatusCodes.OK).json({
      success: true,
      data,
    });
  } catch (error) {
    handleError(res, error);
  }
}

export async function exportEligibleVsPlacedHandler(req, res) {
  try {
    const csv = await exportEligibleVsPlacedCsv(req.query || {}, buildActor(req));
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader(
      "Content-Disposition",
      'attachment; filename="eligible-vs-placed-report.csv"',
    );
    res.status(StatusCodes.OK).send(csv);
  } catch (error) {
    handleError(res, error);
  }
}

export async function getPlacementTrendsHandler(req, res) {
  try {
    const data = await getPlacementTrends(req.query || {}, buildActor(req));
    res.status(StatusCodes.OK).json({
      success: true,
      data,
    });
  } catch (error) {
    handleError(res, error);
  }
}

export async function exportPlacementTrendsHandler(req, res) {
  try {
    const csv = await exportPlacementTrendsCsv(req.query || {}, buildActor(req));
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader(
      "Content-Disposition",
      'attachment; filename="placement-trends-report.csv"',
    );
    res.status(StatusCodes.OK).send(csv);
  } catch (error) {
    handleError(res, error);
  }
}

export async function exportAnalyticsReportHandler(req, res) {
  try {
    const { contentType, filename, body } = await generateAnalyticsExport(
      req.query || {},
      buildActor(req),
    );
    res.setHeader("Content-Type", contentType);
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    res.status(StatusCodes.OK).send(body);
  } catch (error) {
    handleError(res, error);
  }
}

export async function getTpoDashboardHandler(req, res) {
  try {
    const data = await getTpoDashboardAnalytics(req.query || {}, buildActor(req));
    res.status(StatusCodes.OK).json({
      success: true,
      data,
    });
  } catch (error) {
    handleError(res, error);
  }
}

export async function getInstitutionalDashboardHandler(req, res) {
  try {
    const data = await getInstitutionalDashboardAnalytics(req.query || {}, buildActor(req));
    res.status(StatusCodes.OK).json({
      success: true,
      data,
    });
  } catch (error) {
    handleError(res, error);
  }
}
