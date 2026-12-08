import { StatusCodes } from "http-status-codes";
import {
  bulkRecalculateReadiness,
  calculateTargetReadiness,
  compareStudentReadinessHistory,
  getActiveReadinessConfig,
  getReadinessCalculationStatus,
  getStudentReadinessProfile,
  listInstituteReadinessOverview,
  recalculateStudentReadiness,
  upsertReadinessConfig,
} from "./readiness.service.js";
import {
  createScoreComponent,
  getScoreComponentDetails,
  listScoreComponents,
  previewComponentCalculation,
  toggleScoreComponentStatus,
  updateCategoryComponentWeights,
  updateScoreComponent,
  validateComponentConfiguration,
} from "./scoreComponent.service.js";
import {
  getAcademicReadinessProfile,
  getActiveAcademicGradingRule,
  upsertAcademicGradingRule,
  upsertAcademicSemesterRecord,
} from "./academicPerformance.service.js";
import { getTechnicalReadinessProfile } from "./technicalSkill.service.js";
import { getAptitudeReadinessProfile } from "./aptitudePerformance.service.js";
import { getCodingReadinessProfile } from "./codingPerformance.service.js";
import { getInterviewReadinessProfile } from "./interviewReadiness.service.js";
import {
  analyzeStudentSkillGaps,
  createTargetProfile,
  getInstituteSkillGapAnalytics,
  getSkillCatalog,
  getStudentSkillGapProfile,
  listTargetProfiles,
  updateTargetProfile,
} from "./skillGap.service.js";
import {
  assignRecommendationActivity,
  generateStudentRecommendations,
  getCoordinatorRecommendationAnalytics,
  listStudentRecommendations,
  updateRecommendationStatus,
  verifyRecommendationImprovement,
} from "./recommendation.service.js";
import {
  compareTwoSnapshots,
  getComponentWiseHistory,
  getInstituteHistoricalAnalytics,
  getScoreTimeline,
  getSnapshotDetails,
} from "./scoreHistory.service.js";
import {
  exportTpoReadinessReportCsv,
  getTpoReadinessAnalytics,
  getTpoStudentReadinessDrilldown,
} from "./tpoReadinessAnalytics.service.js";
import { detectMissingSkills, getTpoMissingSkillsAnalytics } from "./missingSkills.service.js";
import {
  getInstitutionalPerformanceInsights,
  getStudentPerformanceInsights,
} from "./performanceInsights.service.js";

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
    msg: err.message || "Unexpected readiness error",
    code: err.code || null,
  });
}

export async function getMyReadinessHandler(req, res) {
  try {
    const data = await getStudentReadinessProfile(null, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, ...data });
  } catch (err) {
    handleError(res, err);
  }
}

export async function getStudentReadinessHandler(req, res) {
  try {
    const data = await getStudentReadinessProfile(req.params.studentId, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, ...data });
  } catch (err) {
    handleError(res, err);
  }
}

export async function getReadinessOverviewHandler(req, res) {
  try {
    const data = await listInstituteReadinessOverview(req.query || {}, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, ...data });
  } catch (err) {
    handleError(res, err);
  }
}

export async function getReadinessConfigHandler(req, res) {
  try {
    const actor = actorFromReq(req);
    const config = await getActiveReadinessConfig(actor.instituteId || actor.collegeId || null);
    res.status(StatusCodes.OK).json({ success: true, config });
  } catch (err) {
    handleError(res, err);
  }
}

export async function upsertReadinessConfigHandler(req, res) {
  try {
    const config = await upsertReadinessConfig(req.body || {}, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, config });
  } catch (err) {
    handleError(res, err);
  }
}

export async function recalculateStudentReadinessHandler(req, res) {
  try {
    const actor = actorFromReq(req);
    const readiness = await recalculateStudentReadiness(req.params.studentId, {
      triggerSource: "MANUAL",
      instituteId: actor.instituteId || actor.collegeId || null,
      actor,
    });
    res.status(StatusCodes.OK).json({ success: true, readiness });
  } catch (err) {
    handleError(res, err);
  }
}

export async function bulkRecalculateReadinessHandler(req, res) {
  try {
    const data = await bulkRecalculateReadiness(req.body || {}, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, ...data });
  } catch (err) {
    handleError(res, err);
  }
}

export async function listScoreComponentsHandler(req, res) {
  try {
    const data = await listScoreComponents(req.query || {}, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, ...data });
  } catch (err) {
    handleError(res, err);
  }
}

export async function getScoreComponentDetailsHandler(req, res) {
  try {
    const data = await getScoreComponentDetails(req.params.componentId, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, ...data });
  } catch (err) {
    handleError(res, err);
  }
}

export async function createScoreComponentHandler(req, res) {
  try {
    const component = await createScoreComponent(req.body || {}, actorFromReq(req));
    res.status(StatusCodes.CREATED).json({ success: true, component });
  } catch (err) {
    handleError(res, err);
  }
}

export async function updateScoreComponentHandler(req, res) {
  try {
    const component = await updateScoreComponent(req.params.componentId, req.body || {}, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, component });
  } catch (err) {
    handleError(res, err);
  }
}

export async function toggleScoreComponentStatusHandler(req, res) {
  try {
    const component = await toggleScoreComponentStatus(
      req.params.componentId,
      req.body?.is_enabled,
      actorFromReq(req),
      req.body || {},
    );
    res.status(StatusCodes.OK).json({ success: true, component });
  } catch (err) {
    handleError(res, err);
  }
}

export async function updateCategoryComponentWeightsHandler(req, res) {
  try {
    const data = await updateCategoryComponentWeights(
      req.params.categoryKey,
      req.body?.weights || [],
      actorFromReq(req),
      req.body || {},
    );
    res.status(StatusCodes.OK).json({ success: true, ...data });
  } catch (err) {
    handleError(res, err);
  }
}

export async function validateComponentConfigHandler(req, res) {
  try {
    const actor = actorFromReq(req);
    const data = await validateComponentConfiguration(
      actor.instituteId || actor.collegeId || null,
      req.body?.category_key || null,
    );
    res.status(StatusCodes.OK).json({ success: true, ...data });
  } catch (err) {
    handleError(res, err);
  }
}

export async function previewComponentCalculationHandler(req, res) {
  try {
    const preview = await previewComponentCalculation(req.body || {}, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, preview });
  } catch (err) {
    handleError(res, err);
  }
}

export async function getMyAcademicReadinessHandler(req, res) {
  try {
    const academic = await getAcademicReadinessProfile(null, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, academic });
  } catch (err) {
    handleError(res, err);
  }
}

export async function getStudentAcademicReadinessHandler(req, res) {
  try {
    const academic = await getAcademicReadinessProfile(req.params.studentId, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, academic });
  } catch (err) {
    handleError(res, err);
  }
}

export async function getAcademicGradingRuleHandler(req, res) {
  try {
    const actor = actorFromReq(req);
    const rule = await getActiveAcademicGradingRule(actor.instituteId || actor.collegeId || null);
    res.status(StatusCodes.OK).json({ success: true, rule });
  } catch (err) {
    handleError(res, err);
  }
}

export async function upsertAcademicGradingRuleHandler(req, res) {
  try {
    const rule = await upsertAcademicGradingRule(req.body || {}, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, rule });
  } catch (err) {
    handleError(res, err);
  }
}

export async function upsertAcademicSemesterRecordHandler(req, res) {
  try {
    const record = await upsertAcademicSemesterRecord(req.params.studentId, req.body || {}, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, record });
  } catch (err) {
    handleError(res, err);
  }
}

export async function getMyTechnicalReadinessHandler(req, res) {
  try {
    const technical = await getTechnicalReadinessProfile(null, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, technical });
  } catch (err) {
    handleError(res, err);
  }
}

export async function getStudentTechnicalReadinessHandler(req, res) {
  try {
    const technical = await getTechnicalReadinessProfile(req.params.studentId, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, technical });
  } catch (err) {
    handleError(res, err);
  }
}

export async function getMyAptitudeReadinessHandler(req, res) {
  try {
    const aptitude = await getAptitudeReadinessProfile(null, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, aptitude });
  } catch (err) {
    handleError(res, err);
  }
}

export async function getStudentAptitudeReadinessHandler(req, res) {
  try {
    const aptitude = await getAptitudeReadinessProfile(req.params.studentId, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, aptitude });
  } catch (err) {
    handleError(res, err);
  }
}

export async function getMyCodingReadinessHandler(req, res) {
  try {
    const coding = await getCodingReadinessProfile(null, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, coding });
  } catch (err) {
    handleError(res, err);
  }
}

export async function getStudentCodingReadinessHandler(req, res) {
  try {
    const coding = await getCodingReadinessProfile(req.params.studentId, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, coding });
  } catch (err) {
    handleError(res, err);
  }
}

export async function getMyInterviewReadinessHandler(req, res) {
  try {
    const interview = await getInterviewReadinessProfile(null, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, interview });
  } catch (err) {
    handleError(res, err);
  }
}

export async function getStudentInterviewReadinessHandler(req, res) {
  try {
    const interview = await getInterviewReadinessProfile(req.params.studentId, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, interview });
  } catch (err) {
    handleError(res, err);
  }
}

export async function getSkillCatalogHandler(req, res) {
  try {
    const data = await getSkillCatalog();
    res.status(StatusCodes.OK).json({ success: true, ...data });
  } catch (err) {
    handleError(res, err);
  }
}

export async function listTargetProfilesHandler(req, res) {
  try {
    const profiles = await listTargetProfiles(req.query || {}, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, profiles });
  } catch (err) {
    handleError(res, err);
  }
}

export async function createTargetProfileHandler(req, res) {
  try {
    const profile = await createTargetProfile(req.body || {}, actorFromReq(req));
    res.status(StatusCodes.CREATED).json({ success: true, profile });
  } catch (err) {
    handleError(res, err);
  }
}

export async function updateTargetProfileHandler(req, res) {
  try {
    const profile = await updateTargetProfile(req.params.profileId, req.body || {}, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, profile });
  } catch (err) {
    handleError(res, err);
  }
}

export async function getMySkillGapHandler(req, res) {
  try {
    const data = await getStudentSkillGapProfile(null, req.query || {}, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, ...data });
  } catch (err) {
    handleError(res, err);
  }
}

export async function getStudentSkillGapHandler(req, res) {
  try {
    const data = await getStudentSkillGapProfile(req.params.studentId, req.query || {}, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, ...data });
  } catch (err) {
    handleError(res, err);
  }
}

export async function analyzeSkillGapHandler(req, res) {
  try {
    const actor = actorFromReq(req);
    const targetStu = actor.role === "Student" ? actor.userId : req.body?.student_id;
    const data = await analyzeStudentSkillGaps(targetStu, {
      targetProfileCode: req.body?.target_profile_code,
      jobId: req.body?.job_id,
      instituteId: actor.instituteId || actor.collegeId || null,
      actor,
    });
    res.status(StatusCodes.OK).json({ success: true, ...data });
  } catch (err) {
    handleError(res, err);
  }
}

export async function getSkillGapAnalyticsHandler(req, res) {
  try {
    const analytics = await getInstituteSkillGapAnalytics(req.query || {}, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, analytics });
  } catch (err) {
    handleError(res, err);
  }
}

export async function getMyRecommendationsHandler(req, res) {
  try {
    const recommendations = await listStudentRecommendations(null, req.query || {}, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, recommendations });
  } catch (err) {
    handleError(res, err);
  }
}

export async function getStudentRecommendationsHandler(req, res) {
  try {
    const recommendations = await listStudentRecommendations(req.params.studentId, req.query || {}, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, recommendations });
  } catch (err) {
    handleError(res, err);
  }
}

export async function generateRecommendationsHandler(req, res) {
  try {
    const actor = actorFromReq(req);
    const targetStu = actor.role === "Student" ? actor.userId : req.body?.student_id;
    const recommendations = await generateStudentRecommendations(targetStu, {
      targetProfileCode: req.body?.target_profile_code,
      instituteId: actor.instituteId || actor.collegeId || null,
    });
    res.status(StatusCodes.OK).json({ success: true, recommendations });
  } catch (err) {
    handleError(res, err);
  }
}

export async function updateRecommendationStatusHandler(req, res) {
  try {
    const recommendation = await updateRecommendationStatus(req.params.recId, req.body?.status, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, recommendation });
  } catch (err) {
    handleError(res, err);
  }
}

export async function assignRecommendationActivityHandler(req, res) {
  try {
    const recommendation = await assignRecommendationActivity(req.params.recId, req.body || {}, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, recommendation });
  } catch (err) {
    handleError(res, err);
  }
}

export async function verifyRecommendationImprovementHandler(req, res) {
  try {
    const recommendation = await verifyRecommendationImprovement(req.params.recId, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, recommendation });
  } catch (err) {
    handleError(res, err);
  }
}

export async function getRecommendationAnalyticsHandler(req, res) {
  try {
    const analytics = await getCoordinatorRecommendationAnalytics(req.query || {}, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, analytics });
  } catch (err) {
    handleError(res, err);
  }
}

export async function getMyReadinessHistoryHandler(req, res) {
  try {
    const data = await compareStudentReadinessHistory(null, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, ...data });
  } catch (err) {
    handleError(res, err);
  }
}

export async function getStudentReadinessHistoryHandler(req, res) {
  try {
    const data = await compareStudentReadinessHistory(req.params.studentId, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, ...data });
  } catch (err) {
    handleError(res, err);
  }
}

export async function getTargetReadinessHandler(req, res) {
  try {
    const actor = actorFromReq(req);
    const stuId = actor.role === "Student" ? null : req.query?.student_id;
    const target = await calculateTargetReadiness(stuId, {
      targetProfileCode: req.query?.target_profile_code,
      jobId: req.query?.job_id,
      actor,
    });
    res.status(StatusCodes.OK).json({ success: true, target });
  } catch (err) {
    handleError(res, err);
  }
}

export async function getReadinessCalculationStatusHandler(req, res) {
  try {
    const status = await getReadinessCalculationStatus(actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, ...status });
  } catch (err) {
    handleError(res, err);
  }
}

export async function getMyScoreTimelineHandler(req, res) {
  try {
    const data = await getScoreTimeline(null, req.query || {}, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, ...data });
  } catch (err) {
    handleError(res, err);
  }
}

export async function getStudentScoreTimelineHandler(req, res) {
  try {
    const data = await getScoreTimeline(req.params.studentId, req.query || {}, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, ...data });
  } catch (err) {
    handleError(res, err);
  }
}

export async function getStudentComponentHistoryHandler(req, res) {
  try {
    const stuId = req.user?.role === "Student" ? null : req.params.studentId;
    const data = await getComponentWiseHistory(stuId, req.query?.component_key || null, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, ...data });
  } catch (err) {
    handleError(res, err);
  }
}

export async function compareTwoSnapshotsHandler(req, res) {
  try {
    const comparison = await compareTwoSnapshots(req.query?.snapshot_a, req.query?.snapshot_b, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, comparison });
  } catch (err) {
    handleError(res, err);
  }
}

export async function getSnapshotDetailsHandler(req, res) {
  try {
    const snapshot = await getSnapshotDetails(req.params.snapshotId, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, snapshot });
  } catch (err) {
    handleError(res, err);
  }
}

export async function getHistoricalAnalyticsHandler(req, res) {
  try {
    const analytics = await getInstituteHistoricalAnalytics(req.query || {}, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, analytics });
  } catch (err) {
    handleError(res, err);
  }
}

export async function getTpoReadinessAnalyticsHandler(req, res) {
  try {
    const analytics = await getTpoReadinessAnalytics(req.query || {}, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, ...analytics });
  } catch (err) {
    handleError(res, err);
  }
}

export async function getTpoStudentDrilldownHandler(req, res) {
  try {
    const drilldown = await getTpoStudentReadinessDrilldown(req.params.studentId, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, ...drilldown });
  } catch (err) {
    handleError(res, err);
  }
}

export async function exportTpoReadinessCsvHandler(req, res) {
  try {
    const csv = await exportTpoReadinessReportCsv(req.query || {}, actorFromReq(req));
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", 'attachment; filename="tpo-readiness-report.csv"');
    res.status(StatusCodes.OK).send(csv);
  } catch (err) {
    handleError(res, err);
  }
}

export async function getMyMissingSkillsHandler(req, res) {
  try {
    const actor = actorFromReq(req);
    const data = await detectMissingSkills(actor.userId, req.query || {}, actor);
    res.status(StatusCodes.OK).json({ success: true, ...data });
  } catch (err) {
    handleError(res, err);
  }
}

export async function getTpoMissingSkillsHandler(req, res) {
  try {
    const data = await getTpoMissingSkillsAnalytics(req.query || {}, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, ...data });
  } catch (err) {
    handleError(res, err);
  }
}

export async function getMyPerformanceInsightsHandler(req, res) {
  try {
    const actor = actorFromReq(req);
    const data = await getStudentPerformanceInsights(actor.userId, req.query || {}, actor);
    res.status(StatusCodes.OK).json({ success: true, ...data });
  } catch (err) {
    handleError(res, err);
  }
}

export async function getInstitutionalPerformanceInsightsHandler(req, res) {
  try {
    const data = await getInstitutionalPerformanceInsights(req.query || {}, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, ...data });
  } catch (err) {
    handleError(res, err);
  }
}
