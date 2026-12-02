import tbl_application from "../application/application.model.js";
import ApplicationStatusHistory from "../application/applicationStatusHistory.model.js";
import tbl_exam from "../exam/exam.model.js";
import tbl_interview from "./interview.model.js";
import tbl_scoring_config from "./scoringConfig.model.js";
import tbl_scorecard from "./scorecard.model.js";
import tbl_interview_feedback from "./interviewFeedback.model.js";
import tbl_decision_config from "./decisionConfig.model.js";
import tbl_stage_decision from "./stageDecision.model.js";
import {
  authorizeAptitudeManager,
  toObjectId,
  writeAptitudeAudit,
} from "../exam/aptitude.service.js";
import { aggregatePanelScores } from "./interviewScoring.service.js";
import { dispatchApplicationNotification } from "../notifications/notification.service.js";
import { recordRoundHistoryEvent } from "./roundHistory.service.js";
import {
  DECISION_MODE,
  DECISION_OUTCOME,
  DECISION_SOURCE,
  DECISION_STATUS,
  FEEDBACK_STATUS,
  ROUND_HISTORY_EVENT_SOURCE,
  ROUND_HISTORY_VISIBILITY,
  SCORECARD_STATUS,
  SCORING_CONFIG_STATUS,
  SCORING_OUTCOME,
} from "../../utils/constants.js";

const MANAGER_ROLES = new Set(["Admin", "TPO", "College", "Company", "Recruiter"]);

function httpError(statusCode, message) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

function getFieldValue(context, field) {
  if (!field) return undefined;
  if (field.startsWith("criterion:")) {
    const target = field.slice("criterion:".length).trim().toLowerCase();
    return context.criterion_pct_map?.[target];
  }
  return context[field];
}

function compareRuleValue(actual, operator, expected) {
  const op = String(operator || ">=").toUpperCase();
  if (actual === undefined || actual === null) return false;
  switch (op) {
    case ">=":
      return Number(actual) >= Number(expected);
    case "<=":
      return Number(actual) <= Number(expected);
    case ">":
      return Number(actual) > Number(expected);
    case "<":
      return Number(actual) < Number(expected);
    case "==":
    case "EQ":
      return String(actual).toUpperCase() === String(expected).toUpperCase();
    case "!=":
    case "NEQ":
      return String(actual).toUpperCase() !== String(expected).toUpperCase();
    case "IN":
      return Array.isArray(expected)
        ? expected.map((v) => String(v).toUpperCase()).includes(String(actual).toUpperCase())
        : false;
    default:
      return false;
  }
}

export function evaluateRuleTree(node, context) {
  if (!node) return { passed: true, details: [] };
  const logic = String(node.logic || "AND").toUpperCase();
  const childResults = [];

  for (const rule of node.rules || []) {
    const actual = getFieldValue(context, rule.field);
    const passed = compareRuleValue(actual, rule.operator, rule.value);
    childResults.push({
      passed,
      code: `RULE_${String(rule.field || "CUSTOM").toUpperCase()}`,
      label: `${rule.field} ${rule.operator} ${JSON.stringify(rule.value)}`,
      actual: actual ?? null,
      expected: rule.value ?? null,
    });
  }

  for (const group of node.groups || []) {
    const sub = evaluateRuleTree(group, context);
    childResults.push({
      passed: sub.passed,
      code: `GROUP_${String(group.logic || "AND").toUpperCase()}`,
      label: `${group.logic || "AND"} group`,
      actual: sub.passed,
      expected: true,
      nested: sub.details,
    });
  }

  if (childResults.length === 0) return { passed: true, details: [] };
  const passed =
    logic === "OR"
      ? childResults.some((item) => item.passed)
      : childResults.every((item) => item.passed);

  return { passed, details: childResults };
}

export function evaluateDecisionRules(inputs = {}, config = {}) {
  const explanation = [];
  const decisionMode = config.decision_mode || DECISION_MODE.AUTOMATIC;
  const attendance = String(inputs.attendance_status || "PENDING").toUpperCase();
  const allowedAttendance = (config.allowed_attendance_statuses || ["PRESENT", "LATE", "EXCUSED"]).map(
    (s) => String(s).toUpperCase(),
  );

  // 1. Attendance exceptions & requirements
  if (attendance === "ABSENT" && config.fail_on_absent !== false) {
    explanation.push({
      code: "ATTENDANCE_ABSENT",
      label: "Candidate attendance is ABSENT",
      passed: false,
      actual: attendance,
      expected: allowedAttendance,
    });
    return {
      recommended_decision: DECISION_OUTCOME.FAIL,
      decision: DECISION_OUTCOME.FAIL,
      status: DECISION_STATUS.CALCULATED,
      decision_source: DECISION_SOURCE.AUTOMATIC,
      explanation,
    };
  }

  if (attendance === "NO_SHOW" && config.review_on_no_show !== false) {
    explanation.push({
      code: "ATTENDANCE_NO_SHOW",
      label: "Candidate marked NO_SHOW — requires review",
      passed: false,
      actual: attendance,
      expected: allowedAttendance,
    });
    return {
      recommended_decision: DECISION_OUTCOME.REVIEW_REQUIRED,
      decision: DECISION_OUTCOME.REVIEW_REQUIRED,
      status: DECISION_STATUS.REVIEW_REQUIRED,
      decision_source: DECISION_SOURCE.AUTOMATIC,
      explanation,
    };
  }

  // 2. Preconditions (incomplete interview, evaluators, scorecards, feedback)
  if (inputs.interview_completed === false) {
    explanation.push({
      code: "INTERVIEW_INCOMPLETE",
      label: "Interview session is not yet completed",
      passed: false,
      actual: false,
      expected: true,
    });
    return {
      recommended_decision: DECISION_OUTCOME.PENDING,
      decision: DECISION_OUTCOME.PENDING,
      status: DECISION_STATUS.PENDING,
      decision_source:
        decisionMode === DECISION_MODE.MANUAL ? DECISION_SOURCE.MANUAL : DECISION_SOURCE.AUTOMATIC,
      explanation,
    };
  }

  if (config.require_attendance !== false && !allowedAttendance.includes(attendance)) {
    explanation.push({
      code: "ATTENDANCE_PENDING",
      label: "Required attendance confirmation missing",
      passed: false,
      actual: attendance,
      expected: allowedAttendance,
    });
    return {
      recommended_decision: DECISION_OUTCOME.PENDING,
      decision: DECISION_OUTCOME.PENDING,
      status: DECISION_STATUS.PENDING,
      decision_source: DECISION_SOURCE.AUTOMATIC,
      explanation,
    };
  }

  if (config.require_attendance !== false) {
    explanation.push({
      code: "ATTENDANCE_OK",
      label: `Attendance verified (${attendance})`,
      passed: true,
      actual: attendance,
      expected: allowedAttendance,
    });
  }

  const minEvaluators = Number(config.minimum_evaluators ?? 1);
  const evaluatorCount = Number(inputs.evaluator_count ?? 0);
  if (evaluatorCount < minEvaluators || inputs.aggregated_score === null || inputs.aggregated_score === undefined) {
    explanation.push({
      code: "EVALUATORS_PENDING",
      label: "Required evaluator scorecards incomplete",
      passed: false,
      actual: evaluatorCount,
      expected: minEvaluators,
    });
    return {
      recommended_decision: DECISION_OUTCOME.PENDING,
      decision: DECISION_OUTCOME.PENDING,
      status: DECISION_STATUS.PENDING,
      decision_source: DECISION_SOURCE.AUTOMATIC,
      explanation,
    };
  }

  explanation.push({
    code: "EVALUATORS_COMPLETE",
    label: `Required evaluators completed (${evaluatorCount}/${minEvaluators})`,
    passed: true,
    actual: evaluatorCount,
    expected: minEvaluators,
  });

  if (config.require_finalized_scorecards && !inputs.all_scorecards_finalized) {
    explanation.push({
      code: "SCORECARDS_NOT_FINALIZED",
      label: "All evaluator scorecards must be finalized first",
      passed: false,
      actual: false,
      expected: true,
    });
    return {
      recommended_decision: DECISION_OUTCOME.PENDING,
      decision: DECISION_OUTCOME.PENDING,
      status: DECISION_STATUS.PENDING,
      decision_source: DECISION_SOURCE.AUTOMATIC,
      explanation,
    };
  }

  if (config.require_feedback_completion && !inputs.feedback_completed) {
    explanation.push({
      code: "FEEDBACK_PENDING",
      label: "Mandatory interview feedback not yet submitted",
      passed: false,
      actual: false,
      expected: true,
    });
    return {
      recommended_decision: DECISION_OUTCOME.PENDING,
      decision: DECISION_OUTCOME.PENDING,
      status: DECISION_STATUS.PENDING,
      decision_source: DECISION_SOURCE.AUTOMATIC,
      explanation,
    };
  }

  if (config.require_feedback_completion) {
    explanation.push({
      code: "FEEDBACK_COMPLETE",
      label: "Mandatory interview feedback completed",
      passed: true,
      actual: true,
      expected: true,
    });
  }

  // 3. Discrepancy / Review check from S7-11
  if (inputs.discrepancy_detected) {
    explanation.push({
      code: "PANEL_DISCREPANCY",
      label: "Evaluator score discrepancy exceeds threshold — review required",
      passed: false,
      actual: inputs.spread ?? null,
      expected: "Within discrepancy threshold",
    });
    return {
      recommended_decision: DECISION_OUTCOME.REVIEW_REQUIRED,
      decision: DECISION_OUTCOME.REVIEW_REQUIRED,
      status: DECISION_STATUS.REVIEW_REQUIRED,
      decision_source: DECISION_SOURCE.AUTOMATIC,
      explanation,
    };
  }

  // 4. Manual mode stops here and awaits explicit reviewer choice
  if (decisionMode === DECISION_MODE.MANUAL) {
    explanation.push({
      code: "MANUAL_MODE",
      label: "Stage configured for manual decision by authorized reviewer",
      passed: true,
      actual: DECISION_MODE.MANUAL,
      expected: DECISION_MODE.MANUAL,
    });
    return {
      recommended_decision: DECISION_OUTCOME.MANUAL_DECISION,
      decision: DECISION_OUTCOME.MANUAL_DECISION,
      status: DECISION_STATUS.PENDING,
      decision_source: DECISION_SOURCE.MANUAL,
      explanation,
    };
  }

  // 5. Criterion-level checks
  let failedCriteriaCount = 0;
  let requiredCriterionFailed = false;
  for (const rule of config.criterion_rules || []) {
    const key = String(rule.criterion_name || "").trim().toLowerCase();
    const actualPct = inputs.criterion_pct_map?.[key];
    const passed = actualPct !== undefined && Number(actualPct) >= Number(rule.min_pct);
    if (!passed) {
      failedCriteriaCount += 1;
      if (rule.required !== false) requiredCriterionFailed = true;
    }
    explanation.push({
      code: `CRITERION_${key.toUpperCase().replace(/\s+/g, "_")}`,
      label: `Criterion '${rule.criterion_name}' >= ${rule.min_pct}%`,
      passed,
      actual: actualPct ?? null,
      expected: rule.min_pct,
    });
  }

  const maxFailedAllowed = Number(config.max_failed_criteria_allowed ?? 0);
  const criteriaPassed = !requiredCriterionFailed && failedCriteriaCount <= maxFailedAllowed;

  // 6. Recommendation check
  const minRecs = Number(config.minimum_recommendations ?? 0);
  const recCount = Number(inputs.recommend_count ?? 0);
  let recPassed = true;
  if (minRecs > 0) {
    recPassed = recCount >= minRecs;
    explanation.push({
      code: "RECOMMENDATIONS",
      label: `Evaluator recommendations >= ${minRecs}`,
      passed: recPassed,
      actual: recCount,
      expected: minRecs,
    });
  }

  // 7. AND/OR rule_tree evaluation
  let ruleTreePassed = true;
  if (config.rule_tree) {
    const treeRes = evaluateRuleTree(config.rule_tree, {
      overall_score: Number(inputs.aggregated_score),
      attendance_status: attendance,
      evaluator_count: evaluatorCount,
      feedback_completed: Boolean(inputs.feedback_completed),
      recommend_count: recCount,
      strongly_recommend_count: Number(inputs.strongly_recommend_count ?? 0),
      criterion_pct_map: inputs.criterion_pct_map || {},
    });
    ruleTreePassed = treeRes.passed;
    explanation.push({
      code: "RULE_TREE",
      label: "Configured AND/OR decision rule tree",
      passed: treeRes.passed,
      actual: treeRes.passed,
      expected: true,
    });
  }

  // 8. Overall score threshold & optional review band
  const score = Number(inputs.aggregated_score);
  const passingScore = Number(config.passing_score ?? 60);
  const reviewBandMin =
    config.review_band_min !== null && config.review_band_min !== undefined
      ? Number(config.review_band_min)
      : null;

  const scorePassed = score >= passingScore;
  explanation.push({
    code: "OVERALL_SCORE",
    label: `Overall score >= ${passingScore}%`,
    passed: scorePassed,
    actual: score,
    expected: passingScore,
  });

  let outcome = DECISION_OUTCOME.FAIL;
  if (scorePassed && criteriaPassed && recPassed && ruleTreePassed) {
    outcome = DECISION_OUTCOME.PASS;
  } else if (
    reviewBandMin !== null &&
    score >= reviewBandMin &&
    score < passingScore &&
    criteriaPassed
  ) {
    outcome = DECISION_OUTCOME.REVIEW_REQUIRED;
  }

  const status =
    outcome === DECISION_OUTCOME.REVIEW_REQUIRED
      ? DECISION_STATUS.REVIEW_REQUIRED
      : DECISION_STATUS.CALCULATED;

  return {
    recommended_decision: outcome,
    decision: decisionMode === DECISION_MODE.HYBRID ? outcome : outcome,
    status,
    decision_source:
      decisionMode === DECISION_MODE.HYBRID ? DECISION_SOURCE.HYBRID : DECISION_SOURCE.AUTOMATIC,
    explanation,
  };
}

function buildStudentVisibleStatus(decisionDoc) {
  if (!decisionDoc?.published_to_student) {
    return "Under Evaluation";
  }
  switch (decisionDoc.decision) {
    case DECISION_OUTCOME.PASS:
      return "Passed";
    case DECISION_OUTCOME.FAIL:
      return "Not Selected";
    case DECISION_OUTCOME.HOLD:
      return "On Hold";
    case DECISION_OUTCOME.REVIEW_REQUIRED:
      return "Review in Progress";
    default:
      return "Under Evaluation";
  }
}

function assertMutableDecision(decisionDoc) {
  if (decisionDoc?.status === DECISION_STATUS.FINALIZED) {
    throw httpError(409, "Decision is finalized and locked; reopen it before modifying");
  }
}

export async function createDecisionConfig(examId, payload = {}, actor = {}) {
  const validExamId = toObjectId(examId, "examId");
  const exam = await tbl_exam.findById(validExamId);
  if (!exam) throw httpError(404, "Recruitment stage/exam not found");
  await authorizeAptitudeManager(exam, actor);

  const latest = await tbl_decision_config.findOne({ exam_id: validExamId }).sort({ version: -1 });
  const nextVersion = Number(latest?.version || 0) + 1;
  const activateNow = payload.activate === true || payload.status === SCORING_CONFIG_STATUS.ACTIVE;

  if (activateNow) {
    await tbl_decision_config.updateMany(
      { exam_id: validExamId, status: SCORING_CONFIG_STATUS.ACTIVE },
      { $set: { status: SCORING_CONFIG_STATUS.ARCHIVED } },
    );
  }

  const config = await tbl_decision_config.create({
    institute_id: exam.institute_id || actor.instituteId || null,
    placement_drive_id: exam.placement_drive_id || payload.placement_drive_id || null,
    job_id: exam.job_id || payload.job_id || null,
    stage_id: payload.stage_id || exam.stage_id || null,
    exam_id: validExamId,
    title: String(payload.title || `${exam.title || "Stage"} Decision Rules`).trim(),
    version: nextVersion,
    status: activateNow ? SCORING_CONFIG_STATUS.ACTIVE : SCORING_CONFIG_STATUS.DRAFT,
    decision_mode: payload.decision_mode || DECISION_MODE.AUTOMATIC,
    passing_score: Number(payload.passing_score ?? 60),
    review_band_min: payload.review_band_min ?? null,
    max_failed_criteria_allowed: Number(payload.max_failed_criteria_allowed ?? 0),
    require_attendance: payload.require_attendance !== false,
    allowed_attendance_statuses: payload.allowed_attendance_statuses || ["PRESENT", "LATE", "EXCUSED"],
    fail_on_absent: payload.fail_on_absent !== false,
    review_on_no_show: payload.review_on_no_show !== false,
    require_feedback_completion: Boolean(payload.require_feedback_completion),
    require_finalized_scorecards: Boolean(payload.require_finalized_scorecards),
    minimum_evaluators: Number(payload.minimum_evaluators ?? 1),
    minimum_recommendations: Number(payload.minimum_recommendations ?? 0),
    criterion_rules: payload.criterion_rules || [],
    rule_tree: payload.rule_tree || null,
    next_stage_on_pass: payload.next_stage_on_pass || null,
    auto_progress_on_finalize: payload.auto_progress_on_finalize !== false,
    created_by: actor.userId || null,
  });

  await writeAptitudeAudit({
    actor,
    targetId: config._id,
    targetModel: "tbl_decision_config",
    instituteId: config.institute_id,
    action: "DECISION_CONFIG_CREATED",
    changedFields: ["version", "decision_mode", "passing_score"],
    metadata: { exam_id: String(validExamId), version: nextVersion },
  });

  return config;
}

export async function activateDecisionConfig(configId, actor = {}) {
  const validId = toObjectId(configId, "configId");
  const config = await tbl_decision_config.findById(validId);
  if (!config) throw httpError(404, "Decision configuration not found");
  await authorizeAptitudeManager(config, actor);

  await tbl_decision_config.updateMany(
    { exam_id: config.exam_id, status: SCORING_CONFIG_STATUS.ACTIVE, _id: { $ne: config._id } },
    { $set: { status: SCORING_CONFIG_STATUS.ARCHIVED } },
  );

  config.status = SCORING_CONFIG_STATUS.ACTIVE;
  await config.save();
  return config;
}

export async function calculateStageDecision(applicationId, payload = {}, actor = {}) {
  const validAppId = toObjectId(applicationId, "applicationId");
  const application = await tbl_application.findById(validAppId);
  if (!application) throw httpError(404, "Application not found");
  await authorizeAptitudeManager(application, actor);

  if (["WITHDRAWN", "REJECTED"].includes(application.canonical_status)) {
    throw httpError(409, `Cannot calculate stage decision for ${application.canonical_status} application`);
  }

  const idempotencyKey = payload.idempotency_key ? String(payload.idempotency_key).trim() : undefined;
  if (idempotencyKey) {
    const replay = await tbl_stage_decision.findOne({ idempotency_key: idempotencyKey });
    if (replay) {
      return { decision: replay, idempotent_replay: true };
    }
  }

  const examId = toObjectId(payload.exam_id || payload.stage_id, "exam_id");
  const config =
    (await tbl_decision_config
      .findOne({ exam_id: examId, status: SCORING_CONFIG_STATUS.ACTIVE })
      .sort({ version: -1 })) || {
      _id: null,
      version: 1,
      decision_mode: DECISION_MODE.AUTOMATIC,
      passing_score: 60,
      require_attendance: true,
      allowed_attendance_statuses: ["PRESENT", "LATE", "EXCUSED"],
      fail_on_absent: true,
      review_on_no_show: true,
      minimum_evaluators: 1,
    };

  const interview = payload.interview_id
    ? await tbl_interview.findById(toObjectId(payload.interview_id, "interview_id"))
    : await tbl_interview.findOne({ application_id: validAppId, exam_id: examId });

  const scoringConfig = await tbl_scoring_config
    .findOne({ exam_id: examId, status: SCORING_CONFIG_STATUS.ACTIVE })
    .sort({ version: -1 });

  const scorecards = interview
    ? await tbl_scorecard.find({ session_id: interview._id })
    : await tbl_scorecard.find({ application_id: validAppId, exam_id: examId });

  const aggregation = aggregatePanelScores(scorecards, scoringConfig || {});

  const feedbacks = interview
    ? await tbl_interview_feedback.find({ session_id: interview._id })
    : await tbl_interview_feedback.find({ application_id: validAppId, exam_id: examId });

  const submittedFeedbacks = (feedbacks || []).filter((f) => f.status !== FEEDBACK_STATUS.DRAFT);
  const recommendCount = (scorecards || []).filter((c) =>
    ["RECOMMEND", "STRONGLY_RECOMMEND"].includes(c.recommendation),
  ).length;
  const stronglyRecommendCount = (scorecards || []).filter(
    (c) => c.recommendation === "STRONGLY_RECOMMEND",
  ).length;

  const criterionPctMap = {};
  const criterionTotals = {};
  const criterionCounts = {};
  for (const card of scorecards || []) {
    for (const cs of card.criterion_scores || []) {
      const nameKey = String(cs.criterion_name_snapshot || "").trim().toLowerCase();
      const range = Number(cs.maximum_score) - Number(cs.minimum_score || 0);
      const pct = range > 0 ? ((Number(cs.score) - Number(cs.minimum_score || 0)) / range) * 100 : 0;
      criterionTotals[nameKey] = (criterionTotals[nameKey] || 0) + pct;
      criterionCounts[nameKey] = (criterionCounts[nameKey] || 0) + 1;
    }
  }
  for (const key of Object.keys(criterionTotals)) {
    criterionPctMap[key] = Number((criterionTotals[key] / criterionCounts[key]).toFixed(2));
  }

  const allScorecardsFinalized =
    scorecards.length > 0 &&
    scorecards.every((c) => [SCORECARD_STATUS.FINALIZED, SCORECARD_STATUS.LOCKED].includes(c.status));

  const attendanceStatus =
    interview?.attendance_status ||
    (interview?.session_lifecycle === "COMPLETED" ? "PRESENT" : "PENDING");

  const inputs = {
    interview_completed: interview ? interview.session_lifecycle === "COMPLETED" || interview.status === "completed" || scorecards.length > 0 : scorecards.length > 0,
    attendance_status: attendanceStatus,
    evaluator_count: aggregation.evaluator_count,
    aggregated_score: aggregation.aggregated_score,
    spread: aggregation.spread,
    discrepancy_detected: aggregation.discrepancy_detected,
    all_scorecards_finalized: allScorecardsFinalized,
    feedback_completed: submittedFeedbacks.length >= Math.max(1, Number(config.minimum_evaluators || 1)),
    recommend_count: recommendCount,
    strongly_recommend_count: stronglyRecommendCount,
    criterion_pct_map: criterionPctMap,
  };

  const evaluated = evaluateDecisionRules(inputs, config);

  const existing = await tbl_stage_decision.findOne({ application_id: validAppId, exam_id: examId });
  if (existing) {
    assertMutableDecision(existing);
  }

  const historyEntry = {
    action:
      evaluated.status === DECISION_STATUS.REVIEW_REQUIRED
        ? "DECISION_REVIEW_REQUIRED"
        : "DECISION_CALCULATED",
    previous_decision: existing?.decision || null,
    new_decision: evaluated.decision,
    previous_status: existing?.status || null,
    new_status: evaluated.status,
    actor_id: actor.userId || null,
    actor_role: actor.role || "",
    source: evaluated.decision_source,
    reason: payload.reason || "",
    config_version: config.version || 1,
    timestamp: new Date(),
  };

  const snapshot = {
    overall_score: aggregation.aggregated_score,
    criterion_pct_map: criterionPctMap,
    attendance_status: attendanceStatus,
    evaluator_count: aggregation.evaluator_count,
    feedback_completed: inputs.feedback_completed,
    passing_score: config.passing_score ?? 60,
    decision_config_version: config.version || 1,
  };

  let decisionDoc;
  if (existing) {
    existing.decision_config_id = config._id || null;
    existing.decision_config_version = config.version || 1;
    existing.recommended_decision = evaluated.recommended_decision;
    existing.decision = evaluated.decision;
    existing.decision_source = evaluated.decision_source;
    existing.status = evaluated.status;
    existing.scoring_result_ref = {
      aggregated_score: aggregation.aggregated_score,
      evaluator_count: aggregation.evaluator_count,
      discrepancy_detected: aggregation.discrepancy_detected,
      scorecard_ids: scorecards.map((c) => c._id),
    };
    existing.explanation = evaluated.explanation;
    existing.input_snapshot = snapshot;
    existing.decided_by = actor.userId || null;
    existing.decided_at = new Date();
    existing.decision_version = Number(existing.decision_version || 1) + 1;
    if (idempotencyKey) existing.idempotency_key = idempotencyKey;
    existing.decision_history = [...(existing.decision_history || []), historyEntry];
    decisionDoc = await existing.save();
  } else {
    decisionDoc = await tbl_stage_decision.create({
      institute_id: application.institute_id || actor.instituteId || null,
      placement_drive_id: application.placement_drive_id || null,
      job_id: application.job_id || null,
      application_id: application._id,
      student_id: application.student_id,
      stage_id: payload.stage_id || interview?.stage_id || null,
      exam_id: examId,
      interview_id: interview?._id || null,
      decision_config_id: config._id || null,
      decision_config_version: config.version || 1,
      recommended_decision: evaluated.recommended_decision,
      decision: evaluated.decision,
      decision_source: evaluated.decision_source,
      status: evaluated.status,
      scoring_result_ref: {
        aggregated_score: aggregation.aggregated_score,
        evaluator_count: aggregation.evaluator_count,
        discrepancy_detected: aggregation.discrepancy_detected,
        scorecard_ids: scorecards.map((c) => c._id),
      },
      explanation: evaluated.explanation,
      input_snapshot: snapshot,
      decided_by: actor.userId || null,
      decided_at: new Date(),
      ...(idempotencyKey ? { idempotency_key: idempotencyKey } : {}),
      decision_history: [historyEntry],
    });
  }

  await writeAptitudeAudit({
    actor,
    targetId: decisionDoc._id,
    targetModel: "tbl_stage_decision",
    instituteId: decisionDoc.institute_id,
    action: historyEntry.action,
    changedFields: ["decision", "status", "explanation"],
    metadata: {
      application_id: String(validAppId),
      exam_id: String(examId),
      decision: decisionDoc.decision,
    },
  });

  return { decision: decisionDoc, idempotent_replay: false };
}

export async function approveStageDecision(applicationId, payload = {}, actor = {}) {
  const validAppId = toObjectId(applicationId, "applicationId");
  const examId = toObjectId(payload.exam_id || payload.stage_id, "exam_id");
  const decisionDoc = await tbl_stage_decision.findOne({ application_id: validAppId, exam_id: examId });
  if (!decisionDoc) throw httpError(404, "Stage decision not found");
  await authorizeAptitudeManager(decisionDoc, actor);
  assertMutableDecision(decisionDoc);

  const chosenDecision = payload.decision || decisionDoc.recommended_decision || decisionDoc.decision;
  if (![DECISION_OUTCOME.PASS, DECISION_OUTCOME.FAIL, DECISION_OUTCOME.HOLD].includes(chosenDecision)) {
    throw httpError(400, `Cannot approve with non-actionable decision '${chosenDecision}'`);
  }

  const prevDecision = decisionDoc.decision;
  const prevStatus = decisionDoc.status;
  decisionDoc.decision = chosenDecision;
  decisionDoc.status = DECISION_STATUS.APPROVED;
  decisionDoc.approved_by = actor.userId || null;
  decisionDoc.approved_at = new Date();
  if (payload.reason) decisionDoc.decision_reason = String(payload.reason).trim();
  decisionDoc.decision_version = Number(decisionDoc.decision_version || 1) + 1;
  decisionDoc.decision_history = [
    ...(decisionDoc.decision_history || []),
    {
      action: "DECISION_APPROVED",
      previous_decision: prevDecision,
      new_decision: decisionDoc.decision,
      previous_status: prevStatus,
      new_status: DECISION_STATUS.APPROVED,
      actor_id: actor.userId || null,
      actor_role: actor.role || "",
      source: decisionDoc.decision_source,
      reason: String(payload.reason || "").trim(),
      config_version: decisionDoc.decision_config_version,
      timestamp: new Date(),
    },
  ];
  await decisionDoc.save();

  await writeAptitudeAudit({
    actor,
    targetId: decisionDoc._id,
    targetModel: "tbl_stage_decision",
    instituteId: decisionDoc.institute_id,
    action: "DECISION_APPROVED",
    changedFields: ["decision", "status", "approved_by"],
  });

  return decisionDoc;
}

export async function overrideStageDecision(applicationId, payload = {}, actor = {}) {
  if (!MANAGER_ROLES.has(actor.role)) {
    throw httpError(403, "Only authorized TPO/Admin/Recruiter users can override stage decisions");
  }
  const reason = String(payload.reason || "").trim();
  if (reason.length < 5) {
    throw httpError(400, "Override reason (minimum 5 characters) is required");
  }

  const validAppId = toObjectId(applicationId, "applicationId");
  const examId = toObjectId(payload.exam_id || payload.stage_id, "exam_id");
  const decisionDoc = await tbl_stage_decision.findOne({ application_id: validAppId, exam_id: examId });
  if (!decisionDoc) throw httpError(404, "Stage decision not found");
  await authorizeAptitudeManager(decisionDoc, actor);
  assertMutableDecision(decisionDoc);

  const newDecision = payload.decision;
  if (![DECISION_OUTCOME.PASS, DECISION_OUTCOME.FAIL, DECISION_OUTCOME.HOLD].includes(newDecision)) {
    throw httpError(400, `Invalid override decision: ${newDecision}`);
  }

  const prevDecision = decisionDoc.decision;
  const prevStatus = decisionDoc.status;
  decisionDoc.decision = newDecision;
  decisionDoc.decision_source = DECISION_SOURCE.OVERRIDE;
  decisionDoc.status = DECISION_STATUS.OVERRIDDEN;
  decisionDoc.overridden = true;
  decisionDoc.override_reason = reason;
  decisionDoc.decided_by = actor.userId || null;
  decisionDoc.decided_at = new Date();
  decisionDoc.decision_version = Number(decisionDoc.decision_version || 1) + 1;
  decisionDoc.decision_history = [
    ...(decisionDoc.decision_history || []),
    {
      action: "DECISION_OVERRIDDEN",
      previous_decision: prevDecision,
      new_decision: newDecision,
      previous_status: prevStatus,
      new_status: DECISION_STATUS.OVERRIDDEN,
      actor_id: actor.userId || null,
      actor_role: actor.role || "",
      source: DECISION_SOURCE.OVERRIDE,
      reason,
      config_version: decisionDoc.decision_config_version,
      timestamp: new Date(),
    },
  ];
  await decisionDoc.save();

  await writeAptitudeAudit({
    actor,
    targetId: decisionDoc._id,
    targetModel: "tbl_stage_decision",
    instituteId: decisionDoc.institute_id,
    action: "DECISION_OVERRIDDEN",
    changedFields: ["decision", "overridden", "override_reason"],
    metadata: { previous_decision: prevDecision, new_decision: newDecision, reason },
  });

  return decisionDoc;
}

export async function finalizeStageDecision(applicationId, payload = {}, actor = {}) {
  const validAppId = toObjectId(applicationId, "applicationId");
  const examId = toObjectId(payload.exam_id || payload.stage_id, "exam_id");
  const decisionDoc = await tbl_stage_decision.findOne({ application_id: validAppId, exam_id: examId });
  if (!decisionDoc) throw httpError(404, "Stage decision not found");
  await authorizeAptitudeManager(decisionDoc, actor);

  if (decisionDoc.status === DECISION_STATUS.FINALIZED) {
    return { decision: decisionDoc, idempotent_replay: true };
  }

  if (
    payload.expected_version !== undefined &&
    Number(payload.expected_version) !== Number(decisionDoc.decision_version)
  ) {
    throw httpError(409, "Decision version conflict; please refresh before finalizing");
  }

  if (![DECISION_OUTCOME.PASS, DECISION_OUTCOME.FAIL, DECISION_OUTCOME.HOLD].includes(decisionDoc.decision)) {
    throw httpError(409, `Cannot finalize decision in '${decisionDoc.decision}' state`);
  }

  const prevStatus = decisionDoc.status;
  decisionDoc.status = DECISION_STATUS.FINALIZED;
  decisionDoc.finalized_by = actor.userId || null;
  decisionDoc.finalized_at = new Date();
  if (payload.publish_to_student !== undefined) {
    decisionDoc.published_to_student = Boolean(payload.publish_to_student);
  }
  decisionDoc.decision_version = Number(decisionDoc.decision_version || 1) + 1;
  decisionDoc.decision_history = [
    ...(decisionDoc.decision_history || []),
    {
      action: "DECISION_FINALIZED",
      previous_decision: decisionDoc.decision,
      new_decision: decisionDoc.decision,
      previous_status: prevStatus,
      new_status: DECISION_STATUS.FINALIZED,
      actor_id: actor.userId || null,
      actor_role: actor.role || "",
      source: decisionDoc.decision_source,
      reason: String(payload.reason || "").trim(),
      config_version: decisionDoc.decision_config_version,
      timestamp: new Date(),
    },
  ];
  await decisionDoc.save();

  // Synchronize Application Lifecycle & Stage Progression
  const application = await tbl_application.findById(validAppId);
  if (application) {
    const prevAppStatus = application.canonical_status;
    if (decisionDoc.decision === DECISION_OUTCOME.PASS) {
      const nextRound = Number(application.current_round || 0) + 1;
      const totalRounds = Number(application.total_rounds || 0);
      if (totalRounds > 0 && nextRound > totalRounds) {
        application.round_status = "all_cleared";
        application.final_result = "selected";
        application.canonical_status = "SELECTED";
      } else {
        application.current_round = nextRound;
        application.round_status = "in_progress";
        application.canonical_status = "INTERVIEW";
      }
    } else if (decisionDoc.decision === DECISION_OUTCOME.FAIL) {
      application.round_status = "eliminated";
      application.final_result = "rejected";
      application.canonical_status = "REJECTED";
    } else if (decisionDoc.decision === DECISION_OUTCOME.HOLD) {
      application.final_result = "on_hold";
      application.canonical_status = "ON_HOLD";
    }
    application.status_version = Number(application.status_version || 0) + 1;
    await application.save();

    if (typeof ApplicationStatusHistory.create === "function") {
      await ApplicationStatusHistory.create({
        application_id: application._id,
        previous_status: prevAppStatus,
        new_status: application.canonical_status,
        changed_by: actor.userId || null,
        changed_by_role: actor.role || "System",
        reason: `Stage decision finalized: ${decisionDoc.decision}`,
      });
    }
  }

  if (decisionDoc.interview_id) {
    const interview = await tbl_interview.findById(decisionDoc.interview_id);
    if (interview) {
      interview.passed = decisionDoc.decision === DECISION_OUTCOME.PASS;
      if (decisionDoc.published_to_student) {
        interview.result_published = true;
      }
      await interview.save();
    }
  }

  await writeAptitudeAudit({
    actor,
    targetId: decisionDoc._id,
    targetModel: "tbl_stage_decision",
    instituteId: decisionDoc.institute_id,
    action: "DECISION_FINALIZED",
    changedFields: ["status", "finalized_at", "published_to_student"],
    metadata: { decision: decisionDoc.decision, application_id: String(validAppId) },
  });

  await recordRoundHistoryEvent({
    institute_id: decisionDoc.institute_id,
    application_id: decisionDoc.application_id,
    student_id: decisionDoc.student_id,
    placement_drive_id: decisionDoc.placement_drive_id,
    job_id: decisionDoc.job_id,
    stage_id: decisionDoc.stage_id || decisionDoc.exam_id,
    exam_id: decisionDoc.exam_id,
    event_type: "DECISION_FINALIZED",
    event_status: decisionDoc.decision,
    title: `Stage Decision Finalized: ${decisionDoc.decision}`,
    summary: `Decision finalized as ${decisionDoc.decision} (${decisionDoc.decision_source})`,
    actor_id: actor.userId,
    actor_role: actor.role,
    event_source: ROUND_HISTORY_EVENT_SOURCE.DECISION,
    source_entity: "tbl_stage_decision",
    source_entity_id: decisionDoc._id,
    event_key: `DECISION_FINALIZED:${decisionDoc._id}:v${decisionDoc.decision_version}`,
    visibility: decisionDoc.published_to_student
      ? ROUND_HISTORY_VISIBILITY.CANDIDATE_VISIBLE
      : ROUND_HISTORY_VISIBILITY.RECRUITER_VISIBLE,
    metadata: {
      decision: decisionDoc.decision,
      source: decisionDoc.decision_source,
      score: decisionDoc.scoring_result_ref?.aggregated_score ?? null,
    },
  });

  if (decisionDoc.published_to_student && decisionDoc.student_id) {
    await dispatchApplicationNotification({
      eventType: "STAGE_DECISION_PUBLISHED",
      studentId: decisionDoc.student_id,
      applicationId: decisionDoc.application_id,
      driveId: decisionDoc.placement_drive_id,
      instituteId: decisionDoc.institute_id,
      title: "Stage Result Published",
      message: `Your stage evaluation result is now available: ${buildStudentVisibleStatus(decisionDoc)}.`,
    });
  }

  return { decision: decisionDoc, idempotent_replay: false };
}

export async function reopenStageDecision(applicationId, payload = {}, actor = {}) {
  const reason = String(payload.reason || "").trim();
  if (reason.length < 5) {
    throw httpError(400, "A reopen reason (minimum 5 characters) is required");
  }

  const validAppId = toObjectId(applicationId, "applicationId");
  const examId = toObjectId(payload.exam_id || payload.stage_id, "exam_id");
  const decisionDoc = await tbl_stage_decision.findOne({ application_id: validAppId, exam_id: examId });
  if (!decisionDoc) throw httpError(404, "Stage decision not found");
  await authorizeAptitudeManager(decisionDoc, actor);

  const prevStatus = decisionDoc.status;
  decisionDoc.status = DECISION_STATUS.REVIEW_REQUIRED;
  decisionDoc.reopen_reason = reason;
  decisionDoc.published_to_student = false;
  decisionDoc.decision_version = Number(decisionDoc.decision_version || 1) + 1;
  decisionDoc.decision_history = [
    ...(decisionDoc.decision_history || []),
    {
      action: "DECISION_REOPENED",
      previous_decision: decisionDoc.decision,
      new_decision: decisionDoc.decision,
      previous_status: prevStatus,
      new_status: DECISION_STATUS.REVIEW_REQUIRED,
      actor_id: actor.userId || null,
      actor_role: actor.role || "",
      source: decisionDoc.decision_source,
      reason,
      config_version: decisionDoc.decision_config_version,
      timestamp: new Date(),
    },
  ];
  await decisionDoc.save();

  await writeAptitudeAudit({
    actor,
    targetId: decisionDoc._id,
    targetModel: "tbl_stage_decision",
    instituteId: decisionDoc.institute_id,
    action: "DECISION_REOPENED",
    changedFields: ["status", "reopen_reason"],
    metadata: { reason },
  });

  return decisionDoc;
}

export async function getApplicationDecision(applicationId, query = {}, actor = {}) {
  const validAppId = toObjectId(applicationId, "applicationId");
  if (!actor?.userId) throw httpError(401, "Authentication required");

  const filter = { application_id: validAppId };
  if (query.exam_id || query.stage_id) {
    filter.exam_id = toObjectId(query.exam_id || query.stage_id, "exam_id");
  }
  const decisionDoc = await tbl_stage_decision.findOne(filter);
  if (!decisionDoc) throw httpError(404, "Stage decision not found");

  if (actor.role === "Student") {
    if (String(decisionDoc.student_id) !== String(actor.userId)) {
      throw httpError(403, "Access denied to another student's decision");
    }
    return {
      application_id: decisionDoc.application_id,
      exam_id: decisionDoc.exam_id,
      published_to_student: Boolean(decisionDoc.published_to_student),
      candidate_status: buildStudentVisibleStatus(decisionDoc),
    };
  }

  await authorizeAptitudeManager(decisionDoc, actor);
  return decisionDoc;
}

export async function getApplicationDecisionHistory(applicationId, query = {}, actor = {}) {
  const validAppId = toObjectId(applicationId, "applicationId");
  if (actor.role === "Student") {
    throw httpError(403, "Internal decision audit history is restricted");
  }
  const filter = { application_id: validAppId };
  if (query.exam_id || query.stage_id) {
    filter.exam_id = toObjectId(query.exam_id || query.stage_id, "exam_id");
  }
  const decisionDoc = await tbl_stage_decision.findOne(filter);
  if (!decisionDoc) throw httpError(404, "Stage decision not found");
  await authorizeAptitudeManager(decisionDoc, actor);

  return {
    application_id: validAppId,
    decision: decisionDoc.decision,
    status: decisionDoc.status,
    history: decisionDoc.decision_history || [],
  };
}

export async function getStageDecisionsDashboard(stageId, query = {}, actor = {}) {
  const validExamId = toObjectId(stageId, "stageId");
  const exam = await tbl_exam.findById(validExamId);
  if (!exam) throw httpError(404, "Recruitment stage not found");
  await authorizeAptitudeManager(exam, actor);

  const filter = { exam_id: validExamId };
  if (query.decision) filter.decision = String(query.decision).toUpperCase();
  if (query.status) filter.status = String(query.status).toUpperCase();

  const decisions = await tbl_stage_decision.find(filter);

  const total = decisions.length;
  const counts = {
    PASS: 0,
    FAIL: 0,
    HOLD: 0,
    REVIEW_REQUIRED: 0,
    PENDING: 0,
    OVERRIDDEN: 0,
  };
  let passScoreSum = 0;
  let passScoreCount = 0;
  let failScoreSum = 0;
  let failScoreCount = 0;

  for (const item of decisions) {
    if (counts[item.decision] !== undefined) counts[item.decision] += 1;
    if (item.overridden) counts.OVERRIDDEN += 1;
    const score = item.scoring_result_ref?.aggregated_score;
    if (score !== null && score !== undefined) {
      if (item.decision === DECISION_OUTCOME.PASS) {
        passScoreSum += Number(score);
        passScoreCount += 1;
      } else if (item.decision === DECISION_OUTCOME.FAIL) {
        failScoreSum += Number(score);
        failScoreCount += 1;
      }
    }
  }

  return {
    stage_id: validExamId,
    decisions,
    analytics: {
      total,
      counts,
      pass_rate: total > 0 ? Number(((counts.PASS / total) * 100).toFixed(2)) : 0,
      fail_rate: total > 0 ? Number(((counts.FAIL / total) * 100).toFixed(2)) : 0,
      avg_pass_score: passScoreCount > 0 ? Number((passScoreSum / passScoreCount).toFixed(2)) : null,
      avg_fail_score: failScoreCount > 0 ? Number((failScoreSum / failScoreCount).toFixed(2)) : null,
    },
  };
}

export async function bulkCalculateStageDecisions(stageId, payload = {}, actor = {}) {
  const validExamId = toObjectId(stageId, "stageId");
  const exam = await tbl_exam.findById(validExamId);
  if (!exam) throw httpError(404, "Recruitment stage not found");
  await authorizeAptitudeManager(exam, actor);

  const appIds = Array.isArray(payload.application_ids) ? payload.application_ids : [];
  const results = { succeeded: [], failed: [] };

  for (const appId of appIds) {
    try {
      const res = await calculateStageDecision(
        appId,
        { exam_id: validExamId, stage_id: validExamId },
        actor,
      );
      results.succeeded.push({
        application_id: String(appId),
        decision: res.decision.decision,
        status: res.decision.status,
      });
    } catch (err) {
      results.failed.push({
        application_id: String(appId),
        error: err?.message || "Failed to calculate decision",
      });
    }
  }

  return results;
}
