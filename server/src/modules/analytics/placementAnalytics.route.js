import { Router } from "express";
import { authorizePermissions } from "../../middleware/authMiddleware.js";
import {
  exportAnalyticsReportHandler,
  exportCompanyWiseRecruitmentHandler,
  exportDepartmentWiseReportHandler,
  exportEligibleVsPlacedHandler,
  exportPackageAnalyticsHandler,
  exportPlacementTrendsHandler,
  exportUniqueStudentsPlacedHandler,
  getCompanyWiseRecruitmentDetailHandler,
  getCompanyWiseRecruitmentHandler,
  getDepartmentWiseReportHandler,
  getEligibleVsPlacedDrilldownHandler,
  getEligibleVsPlacedHandler,
  getInstitutionalDashboardHandler,
  getPackageAnalyticsDrilldownHandler,
  getPackageAnalyticsHandler,
  getPlacementDrilldownHandler,
  getPlacementPercentageHandler,
  getPlacementTrendsHandler,
  getTpoDashboardHandler,
  getUniqueStudentsPlacedHandler,
} from "./placementAnalytics.controller.js";

const router = Router();
const ANALYTICS_ROLES = ["Admin", "TPO", "College", "University", "Academic & Training Coordinator"];

router
  .route("/placement-percentage")
  .get(authorizePermissions(...ANALYTICS_ROLES), getPlacementPercentageHandler);

router
  .route("/placement-percentage/drilldown")
  .get(authorizePermissions(...ANALYTICS_ROLES), getPlacementDrilldownHandler);

router
  .route("/department-wise")
  .get(authorizePermissions(...ANALYTICS_ROLES), getDepartmentWiseReportHandler);

router
  .route("/department-wise/export")
  .get(authorizePermissions(...ANALYTICS_ROLES), exportDepartmentWiseReportHandler);

router
  .route("/company-wise-recruitment")
  .get(authorizePermissions(...ANALYTICS_ROLES), getCompanyWiseRecruitmentHandler);

router
  .route("/company-wise-recruitment/export")
  .get(authorizePermissions(...ANALYTICS_ROLES), exportCompanyWiseRecruitmentHandler);

router
  .route("/company-wise-recruitment/:companyId")
  .get(authorizePermissions(...ANALYTICS_ROLES), getCompanyWiseRecruitmentDetailHandler);

router
  .route("/package-analytics")
  .get(authorizePermissions(...ANALYTICS_ROLES), getPackageAnalyticsHandler);

router
  .route("/package-analytics/drilldown")
  .get(authorizePermissions(...ANALYTICS_ROLES), getPackageAnalyticsDrilldownHandler);

router
  .route("/package-analytics/export")
  .get(authorizePermissions(...ANALYTICS_ROLES), exportPackageAnalyticsHandler);

router
  .route("/unique-students-placed")
  .get(authorizePermissions(...ANALYTICS_ROLES), getUniqueStudentsPlacedHandler);

router
  .route("/unique-students-placed/export")
  .get(authorizePermissions(...ANALYTICS_ROLES), exportUniqueStudentsPlacedHandler);

router
  .route("/eligible-vs-placed")
  .get(authorizePermissions(...ANALYTICS_ROLES), getEligibleVsPlacedHandler);

router
  .route("/eligible-vs-placed/drilldown")
  .get(authorizePermissions(...ANALYTICS_ROLES), getEligibleVsPlacedDrilldownHandler);

router
  .route("/eligible-vs-placed/export")
  .get(authorizePermissions(...ANALYTICS_ROLES), exportEligibleVsPlacedHandler);

router
  .route("/placement-trends")
  .get(authorizePermissions(...ANALYTICS_ROLES), getPlacementTrendsHandler);

router
  .route("/placement-trends/export")
  .get(authorizePermissions(...ANALYTICS_ROLES), exportPlacementTrendsHandler);

router
  .route("/export")
  .get(authorizePermissions(...ANALYTICS_ROLES), exportAnalyticsReportHandler);

router
  .route("/tpo-dashboard")
  .get(authorizePermissions(...ANALYTICS_ROLES), getTpoDashboardHandler);

router
  .route("/institutional-dashboard")
  .get(authorizePermissions(...ANALYTICS_ROLES), getInstitutionalDashboardHandler);

export default router;
