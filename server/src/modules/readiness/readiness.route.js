import { Router } from "express";
import { authorizePermissions } from "../../middleware/authMiddleware.js";
import { requireAiFeatureAccess } from "../aiGovernance/aiGovernance.service.js";
import {
  analyzeSkillGapHandler,
  assignRecommendationActivityHandler,
  bulkRecalculateReadinessHandler,
  compareTwoSnapshotsHandler,
  createScoreComponentHandler,
  createTargetProfileHandler,
  exportTpoReadinessCsvHandler,
  generateRecommendationsHandler,
  getAcademicGradingRuleHandler,
  getHistoricalAnalyticsHandler,
  getInstitutionalPerformanceInsightsHandler,
  getMyAcademicReadinessHandler,
  getMyAptitudeReadinessHandler,
  getMyCodingReadinessHandler,
  getMyInterviewReadinessHandler,
  getMyMissingSkillsHandler,
  getMyPerformanceInsightsHandler,
  getMyReadinessHandler,
  getMyReadinessHistoryHandler,
  getMyRecommendationsHandler,
  getMyScoreTimelineHandler,
  getMySkillGapHandler,
  getMyTechnicalReadinessHandler,
  getReadinessCalculationStatusHandler,
  getReadinessConfigHandler,
  getReadinessOverviewHandler,
  getRecommendationAnalyticsHandler,
  getScoreComponentDetailsHandler,
  getSkillCatalogHandler,
  getSkillGapAnalyticsHandler,
  getSnapshotDetailsHandler,
  getStudentAcademicReadinessHandler,
  getStudentAptitudeReadinessHandler,
  getStudentCodingReadinessHandler,
  getStudentComponentHistoryHandler,
  getStudentInterviewReadinessHandler,
  getStudentReadinessHandler,
  getStudentReadinessHistoryHandler,
  getStudentRecommendationsHandler,
  getStudentScoreTimelineHandler,
  getStudentSkillGapHandler,
  getStudentTechnicalReadinessHandler,
  getTargetReadinessHandler,
  getTpoMissingSkillsHandler,
  getTpoReadinessAnalyticsHandler,
  getTpoStudentDrilldownHandler,
  listScoreComponentsHandler,
  listTargetProfilesHandler,
  previewComponentCalculationHandler,
  recalculateStudentReadinessHandler,
  toggleScoreComponentStatusHandler,
  updateCategoryComponentWeightsHandler,
  updateRecommendationStatusHandler,
  updateScoreComponentHandler,
  updateTargetProfileHandler,
  upsertAcademicGradingRuleHandler,
  upsertAcademicSemesterRecordHandler,
  upsertReadinessConfigHandler,
  validateComponentConfigHandler,
  verifyRecommendationImprovementHandler,
} from "./readiness.controller.js";

const router = Router();
const COORDINATOR_ROLES = ["Admin", "TPO", "College", "Academic & Training Coordinator"];
const COMPONENT_MANAGER_ROLES = ["Admin", "College", "TPO", "Academic & Training Coordinator"];
const VIEWER_ROLES = ["Admin", "TPO", "College", "Academic & Training Coordinator", "Faculty"];

// Student
router.route("/my-score").get(authorizePermissions("Student"), getMyReadinessHandler);
router.route("/my-history").get(authorizePermissions("Student"), getMyReadinessHistoryHandler);
router.route("/target").get(authorizePermissions(...VIEWER_ROLES, "Student"), getTargetReadinessHandler);
router.route("/calculation-status").get(authorizePermissions(...VIEWER_ROLES), getReadinessCalculationStatusHandler);
router
  .route("/students/:studentId/history")
  .get(authorizePermissions(...VIEWER_ROLES, "Student"), getStudentReadinessHistoryHandler);

// Configuration
router
  .route("/config")
  .get(authorizePermissions(...VIEWER_ROLES), getReadinessConfigHandler)
  .put(authorizePermissions(...COORDINATOR_ROLES), upsertReadinessConfigHandler);

// Overview & Recalculation
router.route("/overview").get(authorizePermissions(...VIEWER_ROLES), getReadinessOverviewHandler);
router.route("/recalculate").post(authorizePermissions(...COORDINATOR_ROLES), bulkRecalculateReadinessHandler);
router
  .route("/students/:studentId/recalculate")
  .post(authorizePermissions(...COORDINATOR_ROLES), recalculateStudentReadinessHandler);
router
  .route("/students/:studentId")
  .get(authorizePermissions(...VIEWER_ROLES, "Student"), getStudentReadinessHandler);

// Score Components (S13-02)
router
  .route("/components")
  .get(authorizePermissions(...VIEWER_ROLES), listScoreComponentsHandler)
  .post(authorizePermissions(...COMPONENT_MANAGER_ROLES), createScoreComponentHandler);
router.route("/components/validate").post(authorizePermissions(...VIEWER_ROLES), validateComponentConfigHandler);
router.route("/components/preview").post(authorizePermissions(...VIEWER_ROLES), previewComponentCalculationHandler);
router
  .route("/components/:componentId")
  .get(authorizePermissions(...VIEWER_ROLES), getScoreComponentDetailsHandler)
  .put(authorizePermissions(...COMPONENT_MANAGER_ROLES), updateScoreComponentHandler);
router
  .route("/components/:componentId/status")
  .patch(authorizePermissions(...COMPONENT_MANAGER_ROLES), toggleScoreComponentStatusHandler);
router
  .route("/categories/:categoryKey/component-weights")
  .put(authorizePermissions(...COMPONENT_MANAGER_ROLES), updateCategoryComponentWeightsHandler);

// Academic Performance Component (S13-03)
router.route("/academic/my").get(authorizePermissions("Student"), getMyAcademicReadinessHandler);
router
  .route("/academic/students/:studentId")
  .get(authorizePermissions(...VIEWER_ROLES, "Student"), getStudentAcademicReadinessHandler);
router
  .route("/academic/grading-rule")
  .get(authorizePermissions(...VIEWER_ROLES), getAcademicGradingRuleHandler)
  .put(authorizePermissions(...COMPONENT_MANAGER_ROLES), upsertAcademicGradingRuleHandler);
router
  .route("/academic/students/:studentId/semesters")
  .post(authorizePermissions(...COMPONENT_MANAGER_ROLES), upsertAcademicSemesterRecordHandler);

// Technical Skills Component (S13-04)
router.route("/technical/my").get(authorizePermissions("Student"), getMyTechnicalReadinessHandler);
router
  .route("/technical/students/:studentId")
  .get(authorizePermissions(...VIEWER_ROLES, "Student"), getStudentTechnicalReadinessHandler);

// Aptitude Performance Component (S13-05)
router.route("/aptitude/my").get(authorizePermissions("Student"), getMyAptitudeReadinessHandler);
router
  .route("/aptitude/students/:studentId")
  .get(authorizePermissions(...VIEWER_ROLES, "Student"), getStudentAptitudeReadinessHandler);

// Coding Performance Component (S13-06)
router.route("/coding/my").get(authorizePermissions("Student"), getMyCodingReadinessHandler);
router
  .route("/coding/students/:studentId")
  .get(authorizePermissions(...VIEWER_ROLES, "Student"), getStudentCodingReadinessHandler);

// Interview Readiness Component (S13-07)
router.route("/interview/my").get(authorizePermissions("Student"), getMyInterviewReadinessHandler);
router
  .route("/interview/students/:studentId")
  .get(authorizePermissions(...VIEWER_ROLES, "Student"), getStudentInterviewReadinessHandler);

// Skill Gap Analysis (S13-08)
router.route("/skill-gap/catalog").get(authorizePermissions(...VIEWER_ROLES, "Student"), getSkillCatalogHandler);
router
  .route("/skill-gap/targets")
  .get(authorizePermissions(...VIEWER_ROLES, "Student"), listTargetProfilesHandler)
  .post(authorizePermissions(...COORDINATOR_ROLES), createTargetProfileHandler);
router
  .route("/skill-gap/targets/:profileId")
  .put(authorizePermissions(...COORDINATOR_ROLES), updateTargetProfileHandler);
router.route("/skill-gap/my").get(authorizePermissions("Student"), getMySkillGapHandler);
router.route("/skill-gap/analyze").post(authorizePermissions(...VIEWER_ROLES, "Student"), analyzeSkillGapHandler);
router
  .route("/skill-gap/students/:studentId")
  .get(authorizePermissions(...VIEWER_ROLES, "Student"), getStudentSkillGapHandler);
router.route("/skill-gap/analytics").get(authorizePermissions(...VIEWER_ROLES), getSkillGapAnalyticsHandler);

// Improvement Recommendations (S13-09)
router.route("/recommendations/my").get(authorizePermissions("Student"), getMyRecommendationsHandler);
router.route("/recommendations/generate").post(authorizePermissions(...VIEWER_ROLES, "Student"), generateRecommendationsHandler);
router.route("/recommendations/analytics").get(authorizePermissions(...VIEWER_ROLES), getRecommendationAnalyticsHandler);
router
  .route("/recommendations/students/:studentId")
  .get(authorizePermissions(...VIEWER_ROLES, "Student"), getStudentRecommendationsHandler);
router
  .route("/recommendations/:recId/status")
  .patch(authorizePermissions(...VIEWER_ROLES, "Student"), updateRecommendationStatusHandler);
router
  .route("/recommendations/:recId/assign")
  .post(authorizePermissions(...COORDINATOR_ROLES), assignRecommendationActivityHandler);
router
  .route("/recommendations/:recId/verify")
  .post(authorizePermissions(...VIEWER_ROLES, "Student"), verifyRecommendationImprovementHandler);

// Score History & Tracking (S13-11)
router.route("/history/timeline").get(authorizePermissions("Student"), getMyScoreTimelineHandler);
router.route("/history/analytics").get(authorizePermissions(...VIEWER_ROLES), getHistoricalAnalyticsHandler);
router.route("/history/compare").get(authorizePermissions(...VIEWER_ROLES, "Student"), compareTwoSnapshotsHandler);
router
  .route("/history/snapshots/:snapshotId")
  .get(authorizePermissions(...VIEWER_ROLES, "Student"), getSnapshotDetailsHandler);
router
  .route("/history/students/:studentId/timeline")
  .get(authorizePermissions(...VIEWER_ROLES, "Student"), getStudentScoreTimelineHandler);
router
  .route("/history/students/:studentId/components")
  .get(authorizePermissions(...VIEWER_ROLES, "Student"), getStudentComponentHistoryHandler);

// TPO Readiness Analytics (S13-13)
router.route("/tpo/analytics").get(authorizePermissions(...VIEWER_ROLES), getTpoReadinessAnalyticsHandler);
router.route("/tpo/export").get(authorizePermissions(...VIEWER_ROLES), exportTpoReadinessCsvHandler);
router.route("/tpo/students/:studentId").get(authorizePermissions(...VIEWER_ROLES), getTpoStudentDrilldownHandler);
router.route("/skill-gap/missing").get(authorizePermissions("Student"), requireAiFeatureAccess("S14_05_MISSING_SKILLS"), getMyMissingSkillsHandler);
router.route("/skill-gap/missing/tpo").get(authorizePermissions(...VIEWER_ROLES), getTpoMissingSkillsHandler);
router.route("/insights/my").get(authorizePermissions("Student"), requireAiFeatureAccess("S14_09_PERFORMANCE_INSIGHTS"), getMyPerformanceInsightsHandler);
router.route("/insights/institutional").get(authorizePermissions(...VIEWER_ROLES), getInstitutionalPerformanceInsightsHandler);

export default router;
