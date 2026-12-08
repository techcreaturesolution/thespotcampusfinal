import mongoose from "mongoose";
import tbl_exam from "../exam/exam.model.js";
import tbl_interview from "./interview.model.js";
import tbl_scoring_config from "./scoringConfig.model.js";
import tbl_scorecard from "./scorecard.model.js";
import {
  authorizeAptitudeManager,
  toObjectId,
  writeAptitudeAudit,
} from "../exam/aptitude.service.js";
import { authorizeAssignedEvaluatorAccess } from "./evaluatorAssignment.service.js";
import { dispatchApplicationNotification } from "../notifications/notification.service.js";
import { recordRoundHistoryEvent } from "./roundHistory.service.js";
import {
  SCORECARD_STATUS,
  SCORING_AGGREGATION_MODE,
  SCORING_CONFIG_STATUS,
  SCORING_OUTCOME,
  SCORING_SCALE_TYPE,
  ROUND_HISTORY_EVENT_SOURCE,
  ROUND_HISTORY_VISIBILITY,
} from "../../utils/constants.js";

const MANAGER_ROLES = new Set(["Admin", "TPO", "College", "Company", "Recruiter"]);

function httpError(statusCode, message) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

function getRatingMapValue(ratingMap, rawRating) {
  if (!ratingMap || rawRating === undefined || rawRating === null) return undefined;
  if (typeof ratingMap.get === "function") {
    return ratingMap.get(String(rawRating));
  }
  return ratingMap[String(rawRating)];
}

export function validateScoringCriteria(criteria = []) {
  if (!Array.isArray(criteria) || criteria.length === 0) {
    throw httpError(400, "At least one scoring criterion is required");
  }

  const seenNames = new Set();
  let totalWeight = 0;

  const normalized = criteria.map((item, idx) => {
    const name = String(item?.name || "").trim();
    if (!name) {
      throw httpError(400, `Criterion at index ${idx} is missing a name`);
    }
    const lower = name.toLowerCase();
    if (seenNames.has(lower)) {
      throw httpError(400, `Duplicate criterion name: ${name}`);
    }
    seenNames.add(lower);

    const minScore = Number(item?.min_score ?? 0);
    const maxScore = Number(item?.max_score ?? 10);
    const weight = Number(item?.weight);
    const minPassingPct = Number(item?.min_passing_pct ?? 0);

    if (!Number.isFinite(minScore) || !Number.isFinite(maxScore) || maxScore <= minScore) {
      throw httpError(400, `Criterion '${name}' must have max_score > min_score`);
    }
    if (!Number.isFinite(weight) || weight < 0 || weight > 100) {
      throw httpError(400, `Criterion '${name}' weight must be between 0 and 100`);
    }
    if (!Number.isFinite(minPassingPct) || minPassingPct < 0 || minPassingPct > 100) {
      throw httpError(400, `Criterion '${name}' min_passing_pct must be between 0 and 100`);
    }

    totalWeight += weight;

    return {
      ...(item?._id ? { _id: item._id } : {}),
      name,
      description: String(item?.description || "").trim(),
      criterion_type: String(item?.criterion_type || "TECHNICAL").trim(),
      min_score: minScore,
      max_score: maxScore,
      min_passing_pct: minPassingPct,
      weight,
      is_required: item?.is_required !== false,
      order: Number(item?.order ?? idx + 1),
      instructions: String(item?.instructions || "").trim(),
    };
  });

  if (Math.abs(totalWeight - 100) > 0.001) {
    throw httpError(400, `Total criteria weight must equal 100% (got ${totalWeight}%)`);
  }

  return normalized;
}

export function resolveCriterionScore(rawEntry, criterion, config) {
  const minScore = Number(criterion.min_score ?? config.scale_min ?? 0);
  const maxScore = Number(criterion.max_score ?? config.scale_max ?? 10);
  let numericScore = rawEntry?.score;
  const rawRating = rawEntry?.raw_rating ? String(rawEntry.raw_rating).trim() : "";

  if (
    (config.scale_type === SCORING_SCALE_TYPE.RATING || rawRating) &&
    (numericScore === undefined || numericScore === null || numericScore === "")
  ) {
    const mapped = getRatingMapValue(config.rating_map, rawRating);
    if (mapped === undefined) {
      throw httpError(400, `Invalid rating '${rawRating}' for criterion '${criterion.name}'`);
    }
    numericScore = mapped;
  }

  numericScore = Number(numericScore);
  if (!Number.isFinite(numericScore)) {
    throw httpError(400, `Score for criterion '${criterion.name}' must be a finite number`);
  }
  if (numericScore < minScore || numericScore > maxScore) {
    throw httpError(
      400,
      `Score for criterion '${criterion.name}' must be between ${minScore} and ${maxScore}`,
    );
  }

  const range = maxScore - minScore;
  const normalizedPct = range > 0 ? ((numericScore - minScore) / range) * 100 : 0;
  const weightedScore = Number(((normalizedPct * Number(criterion.weight)) / 100).toFixed(2));
  const criterionPassed = normalizedPct >= Number(criterion.min_passing_pct || 0);

  return {
    criterion_id: String(criterion._id || criterion.criterion_id || criterion.name),
    criterion_name_snapshot: criterion.name,
    score: numericScore,
    raw_rating: rawRating,
    minimum_score: minScore,
    maximum_score: maxScore,
    weight: Number(criterion.weight),
    weighted_score: weightedScore,
    comment: String(rawEntry?.comment || "").trim(),
    criterion_passed: criterionPassed,
  };
}

export function calculateWeightedScorecard(config, criterionScores = [], options = {}) {
  if (!config || !Array.isArray(config.criteria) || config.criteria.length === 0) {
    throw httpError(400, "Scoring configuration has no criteria defined");
  }
  if (!Array.isArray(criterionScores)) {
    throw httpError(400, "criterion_scores must be an array");
  }

  const byKey = new Map();
  for (const criterion of config.criteria) {
    const idKey = String(criterion._id || criterion.criterion_id || criterion.name);
    byKey.set(idKey, criterion);
    byKey.set(String(criterion.name).trim().toLowerCase(), criterion);
  }

  const resolvedMap = new Map();
  for (const entry of criterionScores) {
    const lookupKey = String(entry?.criterion_id || entry?.criterion_name || entry?.name || "").trim();
    const criterion = byKey.get(lookupKey) || byKey.get(lookupKey.toLowerCase());
    if (!criterion) {
      throw httpError(400, `Unknown scoring criterion: ${lookupKey || "empty"}`);
    }
    const canonicalId = String(criterion._id || criterion.criterion_id || criterion.name);
    if (resolvedMap.has(canonicalId)) {
      throw httpError(400, `Duplicate score entry for criterion '${criterion.name}'`);
    }
    resolvedMap.set(canonicalId, resolveCriterionScore(entry, criterion, config));
  }

  if (options.requireAllRequired !== false) {
    for (const criterion of config.criteria) {
      const canonicalId = String(criterion._id || criterion.criterion_id || criterion.name);
      if (criterion.is_required !== false && !resolvedMap.has(canonicalId)) {
        throw httpError(400, `Missing score for required criterion '${criterion.name}'`);
      }
    }
  }

  const snapshots = [];
  let totalWeighted = 0;
  let allCriteriaPassed = true;

  for (const resolved of resolvedMap.values()) {
    totalWeighted += resolved.weighted_score;
    if (!resolved.criterion_passed) {
      allCriteriaPassed = false;
    }
    const { criterion_passed: _ignored, ...snapshot } = resolved;
    snapshots.push(snapshot);
  }

  const calculatedScore = Number(totalWeighted.toFixed(2));
  const passingThreshold = Number(config.passing_threshold ?? 60);
  const passingResult =
    snapshots.length === 0
      ? SCORING_OUTCOME.NOT_EVALUATED
      : calculatedScore >= passingThreshold && allCriteriaPassed
        ? SCORING_OUTCOME.PASS
        : SCORING_OUTCOME.FAIL;

  return {
    criterion_scores: snapshots,
    calculated_score: calculatedScore,
    passing_result: passingResult,
    all_criteria_passed: allCriteriaPassed,
  };
}

export function aggregatePanelScores(scorecards = [], config = {}) {
  const scoredStatuses = new Set([
    SCORECARD_STATUS.SUBMITTED,
    SCORECARD_STATUS.FINALIZED,
    SCORECARD_STATUS.LOCKED,
    SCORECARD_STATUS.REVIEW_REQUIRED,
  ]);

  const eligible = (Array.isArray(scorecards) ? scorecards : []).filter((card) =>
    scoredStatuses.has(card?.status),
  );

  const minRequired = Number(config?.minimum_required_evaluators ?? 1);
  if (eligible.length === 0) {
    return {
      evaluator_count: 0,
      minimum_required_evaluators: minRequired,
      sufficient_evaluators: false,
      aggregation_mode: config?.aggregation_mode || SCORING_AGGREGATION_MODE.AVERAGE,
      aggregated_score: null,
      min_score: null,
      max_score: null,
      spread: 0,
      discrepancy_detected: false,
      outcome: SCORING_OUTCOME.NOT_EVALUATED,
    };
  }

  const mode = config?.aggregation_mode || SCORING_AGGREGATION_MODE.AVERAGE;
  let aggregatedScore = 0;

  if (mode === SCORING_AGGREGATION_MODE.WEIGHTED) {
    let weightedSum = 0;
    let weightTotal = 0;
    for (const card of eligible) {
      const weight = Number(card.evaluator_weight ?? 1);
      weightedSum += Number(card.calculated_score || 0) * weight;
      weightTotal += weight;
    }
    aggregatedScore = weightTotal > 0 ? Number((weightedSum / weightTotal).toFixed(2)) : 0;
  } else {
    const sum = eligible.reduce((acc, card) => acc + Number(card.calculated_score || 0), 0);
    aggregatedScore = Number((sum / eligible.length).toFixed(2));
  }

  const scores = eligible.map((card) => Number(card.calculated_score || 0));
  const minScore = Math.min(...scores);
  const maxScore = Math.max(...scores);
  const spread = Number((maxScore - minScore).toFixed(2));
  const discrepancyThreshold = Number(config?.discrepancy_threshold ?? 25);
  const discrepancyDetected = eligible.length >= 2 && spread > discrepancyThreshold;
  const sufficientEvaluators = eligible.length >= minRequired;
  const passingThreshold = Number(config?.passing_threshold ?? 60);

  let outcome = SCORING_OUTCOME.NOT_EVALUATED;
  if (!sufficientEvaluators) {
    outcome = SCORING_OUTCOME.HOLD;
  } else if (discrepancyDetected) {
    outcome = SCORING_OUTCOME.REVIEW_REQUIRED;
  } else {
    outcome = aggregatedScore >= passingThreshold ? SCORING_OUTCOME.PASS : SCORING_OUTCOME.FAIL;
  }

  return {
    evaluator_count: eligible.length,
    minimum_required_evaluators: minRequired,
    sufficient_evaluators: sufficientEvaluators,
    aggregation_mode: mode,
    aggregated_score: aggregatedScore,
    min_score: minScore,
    max_score: maxScore,
    spread,
    discrepancy_detected: discrepancyDetected,
    outcome,
  };
}

async function authorizeSessionActor(session, actor) {
  if (!actor?.userId) {
    throw httpError(401, "Authentication required");
  }
  if (actor.role === "Student") {
    throw httpError(403, "Students cannot submit or edit interview scorecards");
  }
  if (MANAGER_ROLES.has(actor.role)) {
    await authorizeAptitudeManager(session, actor);
    return { isManager: true };
  }

  if (
    actor.instituteId &&
    session.institute_id &&
    String(actor.instituteId) !== String(session.institute_id)
  ) {
    throw httpError(403, "Cross-tenant session access denied");
  }

  const isListedInterviewer = Array.isArray(session.interviewers)
    ? session.interviewers.some((entry) => String(entry?.user_id || entry) === String(actor.userId))
    : false;

  if (!isListedInterviewer) {
    await authorizeAssignedEvaluatorAccess({
      examId: session.exam_id,
      targetKey: `session:${session._id}`,
      actor,
    });
  }

  return { isManager: false };
}

export async function createScoringConfig(examId, payload = {}, actor = {}) {
  const validExamId = toObjectId(examId, "examId");
  const exam = await tbl_exam.findById(validExamId);
  if (!exam) {
    throw httpError(404, "Recruitment stage/exam not found");
  }
  await authorizeAptitudeManager(exam, actor);

  const criteria = validateScoringCriteria(payload.criteria || []);
  const scaleType = payload.scale_type || SCORING_SCALE_TYPE.NUMERIC;
  if (!Object.values(SCORING_SCALE_TYPE).includes(scaleType)) {
    throw httpError(400, `Unsupported scoring scale type: ${scaleType}`);
  }

  const aggregationMode = payload.aggregation_mode || SCORING_AGGREGATION_MODE.AVERAGE;
  if (!Object.values(SCORING_AGGREGATION_MODE).includes(aggregationMode)) {
    throw httpError(400, `Unsupported aggregation mode: ${aggregationMode}`);
  }

  const latest = await tbl_scoring_config
    .findOne({ exam_id: validExamId })
    .sort({ version: -1 });
  const nextVersion = Number(latest?.version || 0) + 1;
  const activateNow = payload.activate === true || payload.status === SCORING_CONFIG_STATUS.ACTIVE;

  if (activateNow) {
    await tbl_scoring_config.updateMany(
      { exam_id: validExamId, status: SCORING_CONFIG_STATUS.ACTIVE },
      { $set: { status: SCORING_CONFIG_STATUS.ARCHIVED } },
    );
  }

  const config = await tbl_scoring_config.create({
    institute_id: exam.institute_id || actor.instituteId || null,
    placement_drive_id: exam.placement_drive_id || payload.placement_drive_id || null,
    stage_id: payload.stage_id || exam.stage_id || null,
    exam_id: validExamId,
    title: String(payload.title || `${exam.exam_name || "Interview"} Scoring Rubric`).trim(),
    version: nextVersion,
    status: activateNow ? SCORING_CONFIG_STATUS.ACTIVE : SCORING_CONFIG_STATUS.DRAFT,
    scale_type: scaleType,
    scale_min: Number(payload.scale_min ?? 0),
    scale_max: Number(payload.scale_max ?? 10),
    ...(payload.rating_map ? { rating_map: payload.rating_map } : {}),
    passing_threshold: Number(payload.passing_threshold ?? 60),
    discrepancy_threshold: Number(payload.discrepancy_threshold ?? 25),
    aggregation_mode: aggregationMode,
    minimum_required_evaluators: Number(payload.minimum_required_evaluators ?? 1),
    isolate_evaluator_scores: payload.isolate_evaluator_scores !== false,
    criteria,
    created_by: actor.userId || null,
  });

  await writeAptitudeAudit({
    actor,
    targetId: config._id,
    targetModel: "tbl_scoring_config",
    instituteId: config.institute_id,
    action: "SCORING_CONFIG_CREATED",
    changedFields: ["version", "status", "criteria", "passing_threshold"],
    metadata: { exam_id: String(validExamId), version: nextVersion },
  });

  return config;
}

export async function activateScoringConfig(configId, actor = {}) {
  const validConfigId = toObjectId(configId, "configId");
  const config = await tbl_scoring_config.findById(validConfigId);
  if (!config) {
    throw httpError(404, "Scoring configuration not found");
  }
  await authorizeAptitudeManager(config, actor);

  await tbl_scoring_config.updateMany(
    { exam_id: config.exam_id, status: SCORING_CONFIG_STATUS.ACTIVE, _id: { $ne: config._id } },
    { $set: { status: SCORING_CONFIG_STATUS.ARCHIVED } },
  );

  config.status = SCORING_CONFIG_STATUS.ACTIVE;
  await config.save();

  await writeAptitudeAudit({
    actor,
    targetId: config._id,
    targetModel: "tbl_scoring_config",
    instituteId: config.institute_id,
    action: "SCORING_CONFIG_ACTIVATED",
    changedFields: ["status"],
    metadata: { exam_id: String(config.exam_id), version: config.version },
  });

  return config;
}

export async function archiveScoringConfig(configId, actor = {}) {
  const validConfigId = toObjectId(configId, "configId");
  const config = await tbl_scoring_config.findById(validConfigId);
  if (!config) {
    throw httpError(404, "Scoring configuration not found");
  }
  await authorizeAptitudeManager(config, actor);

  config.status = SCORING_CONFIG_STATUS.ARCHIVED;
  await config.save();

  await writeAptitudeAudit({
    actor,
    targetId: config._id,
    targetModel: "tbl_scoring_config",
    instituteId: config.institute_id,
    action: "SCORING_CONFIG_ARCHIVED",
    changedFields: ["status"],
  });

  return config;
}

export async function getActiveScoringConfig(examId, actor = {}) {
  const validExamId = toObjectId(examId, "examId");
  const exam = await tbl_exam.findById(validExamId);
  if (!exam) {
    throw httpError(404, "Recruitment stage/exam not found");
  }

  if (actor.role === "Student") {
    throw httpError(403, "Students cannot view internal scoring rubrics");
  }
  if (MANAGER_ROLES.has(actor.role)) {
    await authorizeAptitudeManager(exam, actor);
  } else if (
    actor.instituteId &&
    exam.institute_id &&
    String(actor.instituteId) !== String(exam.institute_id)
  ) {
    throw httpError(403, "Cross-tenant scoring config access denied");
  }

  const active = await tbl_scoring_config
    .findOne({ exam_id: validExamId, status: SCORING_CONFIG_STATUS.ACTIVE })
    .sort({ version: -1 });
  if (active) return active;

  const latest = await tbl_scoring_config
    .findOne({ exam_id: validExamId })
    .sort({ version: -1 });
  if (!latest) {
    throw httpError(404, "No scoring configuration found for this round");
  }
  return latest;
}

export async function saveOrSubmitScorecard(sessionId, payload = {}, actor = {}) {
  const validSessionId = toObjectId(sessionId, "sessionId");
  const session = await tbl_interview.findById(validSessionId);
  if (!session) {
    throw httpError(404, "Interview session not found");
  }

  await authorizeSessionActor(session, actor);

  const idempotencyKey = payload.idempotency_key ? String(payload.idempotency_key).trim() : undefined;
  if (idempotencyKey) {
    const replay = await tbl_scorecard.findOne({ idempotency_key: idempotencyKey });
    if (replay) {
      if (String(replay.session_id) !== String(validSessionId)) {
        throw httpError(409, "Idempotency key already used for a different session");
      }
      return { scorecard: replay, idempotent_replay: true };
    }
  }

  const config = payload.scoring_config_id
    ? await tbl_scoring_config.findById(toObjectId(payload.scoring_config_id, "scoring_config_id"))
    : await tbl_scoring_config
        .findOne({ exam_id: session.exam_id, status: SCORING_CONFIG_STATUS.ACTIVE })
        .sort({ version: -1 });

  if (!config || String(config.exam_id) !== String(session.exam_id)) {
    throw httpError(404, "Active scoring configuration not found for this interview stage");
  }

  const evaluatorId = payload.evaluator_id && MANAGER_ROLES.has(actor.role)
    ? toObjectId(payload.evaluator_id, "evaluator_id")
    : toObjectId(actor.userId, "evaluator_id");

  const existing = await tbl_scorecard.findOne({
    session_id: validSessionId,
    evaluator_id: evaluatorId,
  });

  if (
    existing &&
    [SCORECARD_STATUS.FINALIZED, SCORECARD_STATUS.LOCKED].includes(existing.status)
  ) {
    throw httpError(409, "Scorecard is finalized/locked and must be reopened before editing");
  }

  if (
    existing &&
    payload.expected_version !== undefined &&
    Number(payload.expected_version) !== Number(existing.scorecard_version)
  ) {
    throw httpError(409, "Scorecard version conflict; please refresh and retry");
  }

  const isSubmit = payload.submit === true;
  const computed = calculateWeightedScorecard(config, payload.criterion_scores || [], {
    requireAllRequired: isSubmit,
  });

  const nextStatus = isSubmit ? SCORECARD_STATUS.SUBMITTED : SCORECARD_STATUS.IN_PROGRESS;
  const historyEntry = {
    previous_score: existing ? existing.calculated_score : null,
    updated_score: computed.calculated_score,
    actor_id: actor.userId || null,
    action: isSubmit ? "SUBMITTED" : "DRAFT_SAVED",
    reason: String(payload.reason || "").trim(),
    config_version: config.version,
    timestamp: new Date(),
  };

  let scorecard;
  if (existing) {
    existing.scoring_config_id = config._id;
    existing.scoring_config_version = config.version;
    existing.criterion_scores = computed.criterion_scores;
    existing.calculated_score = computed.calculated_score;
    existing.passing_result = computed.passing_result;
    existing.recommendation = payload.recommendation ?? existing.recommendation;
    existing.evaluator_weight = Number(payload.evaluator_weight ?? existing.evaluator_weight ?? 1);
    existing.status = nextStatus;
    existing.scorecard_version = Number(existing.scorecard_version || 1) + 1;
    if (isSubmit) existing.submitted_at = new Date();
    if (idempotencyKey) existing.idempotency_key = idempotencyKey;
    existing.score_history = [...(existing.score_history || []), historyEntry];
    scorecard = await existing.save();
  } else {
    scorecard = await tbl_scorecard.create({
      institute_id: session.institute_id || actor.instituteId || null,
      placement_drive_id: session.placement_drive_id || null,
      application_id: session.application_id || null,
      stage_id: session.stage_id || null,
      exam_id: session.exam_id,
      session_id: session._id,
      assignment_id: payload.assignment_id || null,
      student_id: session.student_id,
      evaluator_id: evaluatorId,
      evaluator_weight: Number(payload.evaluator_weight ?? 1),
      scoring_config_id: config._id,
      scoring_config_version: config.version,
      status: nextStatus,
      criterion_scores: computed.criterion_scores,
      calculated_score: computed.calculated_score,
      passing_result: computed.passing_result,
      recommendation: payload.recommendation || "",
      ...(idempotencyKey ? { idempotency_key: idempotencyKey } : {}),
      scorecard_version: 1,
      submitted_at: isSubmit ? new Date() : null,
      score_history: [historyEntry],
    });
  }

  await writeAptitudeAudit({
    actor,
    targetId: scorecard._id,
    targetModel: "tbl_scorecard",
    instituteId: scorecard.institute_id,
    action: isSubmit ? "SCORECARD_SUBMITTED" : "SCORECARD_DRAFT_SAVED",
    changedFields: ["criterion_scores", "calculated_score", "passing_result", "status"],
    metadata: {
      session_id: String(session._id),
      calculated_score: scorecard.calculated_score,
      config_version: config.version,
    },
  });

  if (isSubmit && scorecard.application_id) {
    await recordRoundHistoryEvent({
      institute_id: scorecard.institute_id,
      application_id: scorecard.application_id,
      student_id: scorecard.student_id,
      placement_drive_id: scorecard.placement_drive_id,
      stage_id: scorecard.stage_id || scorecard.exam_id,
      exam_id: scorecard.exam_id,
      event_type: "SCORE_SUBMITTED",
      title: "Interview Score Submitted",
      summary: `Score submitted (${scorecard.calculated_score}%)`,
      actor_id: actor.userId,
      actor_role: actor.role,
      event_source: ROUND_HISTORY_EVENT_SOURCE.SCORING,
      source_entity: "tbl_scorecard",
      source_entity_id: scorecard._id,
      event_key: `SCORE_SUBMITTED:${scorecard._id}:v${scorecard.scorecard_version}`,
      visibility: ROUND_HISTORY_VISIBILITY.TPO_VISIBLE,
      metadata: { calculated_score: scorecard.calculated_score, passing_result: scorecard.passing_result },
    });
  }

  return { scorecard, idempotent_replay: false };
}

export async function finalizeScorecard(scorecardId, payload = {}, actor = {}) {
  const validId = toObjectId(scorecardId, "scorecardId");
  const scorecard = await tbl_scorecard.findById(validId);
  if (!scorecard) {
    throw httpError(404, "Scorecard not found");
  }
  await authorizeAptitudeManager(scorecard, actor);

  if (scorecard.status === SCORECARD_STATUS.LOCKED) {
    throw httpError(409, "Locked scorecard cannot be finalized again");
  }
  if (scorecard.status === SCORECARD_STATUS.FINALIZED) {
    return { scorecard, idempotent_replay: true };
  }

  const config = await tbl_scoring_config.findById(scorecard.scoring_config_id);
  scorecard.status = SCORECARD_STATUS.FINALIZED;
  scorecard.finalized_at = new Date();
  scorecard.scorecard_version = Number(scorecard.scorecard_version || 1) + 1;
  scorecard.score_history = [
    ...(scorecard.score_history || []),
    {
      previous_score: scorecard.calculated_score,
      updated_score: scorecard.calculated_score,
      actor_id: actor.userId || null,
      action: "FINALIZED",
      reason: String(payload.reason || "").trim(),
      config_version: scorecard.scoring_config_version,
      timestamp: new Date(),
    },
  ];
  await scorecard.save();

  const sessionScorecards = await tbl_scorecard.find({ session_id: scorecard.session_id });
  const aggregation = aggregatePanelScores(sessionScorecards, config || {});

  if (aggregation.discrepancy_detected) {
    scorecard.status = SCORECARD_STATUS.REVIEW_REQUIRED;
    await scorecard.save();
  }

  const session = await tbl_interview.findById(scorecard.session_id);
  if (session && aggregation.sufficient_evaluators && !aggregation.discrepancy_detected) {
    session.final_score = aggregation.aggregated_score;
    session.max_score = 100;
    session.percentage = aggregation.aggregated_score;
    session.passed = aggregation.outcome === SCORING_OUTCOME.PASS;
    await session.save();
  }

  await writeAptitudeAudit({
    actor,
    targetId: scorecard._id,
    targetModel: "tbl_scorecard",
    instituteId: scorecard.institute_id,
    action: "SCORECARD_FINALIZED",
    changedFields: ["status", "finalized_at"],
    metadata: {
      aggregated_score: aggregation.aggregated_score,
      outcome: aggregation.outcome,
      discrepancy_detected: aggregation.discrepancy_detected,
    },
  });

  import("../readiness/readiness.service.js")
    .then(({ enqueueReadinessRecalculation }) =>
      enqueueReadinessRecalculation({
        studentId: scorecard.student_id,
        instituteId: scorecard.institute_id || null,
        triggerSource: "INTERVIEW_SCORECARD_FINALIZED",
        idempotencyKey: `scorecard_final:${String(scorecard._id)}:${scorecard.scorecard_version || 1}`,
      }),
    )
    .catch(() => {});

  if (payload.notify_student && session?.result_published && session?.student_id) {
    await dispatchApplicationNotification({
      eventType: "INTERVIEW_SCORE_FINALIZED",
      studentId: session.student_id,
      applicationId: session.application_id,
      driveId: session.placement_drive_id,
      instituteId: session.institute_id,
      title: "Interview Result Updated",
      message: `Your interview evaluation has been finalized (${aggregation.outcome}).`,
    });
  }

  return { scorecard, aggregation, idempotent_replay: false };
}

export async function reopenScorecard(scorecardId, payload = {}, actor = {}) {
  const validId = toObjectId(scorecardId, "scorecardId");
  const reason = String(payload?.reason || "").trim();
  if (reason.length < 5) {
    throw httpError(400, "A clear reopen reason (minimum 5 characters) is required");
  }

  const scorecard = await tbl_scorecard.findById(validId);
  if (!scorecard) {
    throw httpError(404, "Scorecard not found");
  }
  await authorizeAptitudeManager(scorecard, actor);

  scorecard.status = SCORECARD_STATUS.IN_PROGRESS;
  scorecard.reopened_at = new Date();
  scorecard.reopen_reason = reason;
  scorecard.scorecard_version = Number(scorecard.scorecard_version || 1) + 1;
  scorecard.score_history = [
    ...(scorecard.score_history || []),
    {
      previous_score: scorecard.calculated_score,
      updated_score: scorecard.calculated_score,
      actor_id: actor.userId || null,
      action: "REOPENED",
      reason,
      config_version: scorecard.scoring_config_version,
      timestamp: new Date(),
    },
  ];
  await scorecard.save();

  await writeAptitudeAudit({
    actor,
    targetId: scorecard._id,
    targetModel: "tbl_scorecard",
    instituteId: scorecard.institute_id,
    action: "SCORECARD_REOPENED",
    changedFields: ["status", "reopened_at", "reopen_reason"],
    metadata: { reason, version: scorecard.scorecard_version },
  });

  return scorecard;
}

export async function getSessionScorecards(sessionId, actor = {}) {
  const validSessionId = toObjectId(sessionId, "sessionId");
  const session = await tbl_interview.findById(validSessionId);
  if (!session) {
    throw httpError(404, "Interview session not found");
  }

  if (!actor?.userId) {
    throw httpError(401, "Authentication required");
  }

  if (actor.role === "Student") {
    if (String(session.student_id) !== String(actor.userId)) {
      throw httpError(403, "Access denied to another student's interview result");
    }
    return {
      session_id: session._id,
      result_published: Boolean(session.result_published),
      final_score: session.result_published ? session.final_score : null,
      passed: session.result_published ? session.passed : null,
      scorecards: [],
    };
  }

  const { isManager } = await authorizeSessionActor(session, actor);
  const config = await tbl_scoring_config
    .findOne({ exam_id: session.exam_id, status: SCORING_CONFIG_STATUS.ACTIVE })
    .sort({ version: -1 });

  const allScorecards = await tbl_scorecard.find({ session_id: validSessionId });

  if (!isManager && config?.isolate_evaluator_scores !== false) {
    const ownOnly = allScorecards.filter(
      (card) => String(card.evaluator_id) === String(actor.userId),
    );
    return {
      session_id: session._id,
      isolated: true,
      scorecards: ownOnly,
      aggregation: null,
    };
  }

  return {
    session_id: session._id,
    isolated: false,
    scorecards: allScorecards,
    aggregation: aggregatePanelScores(allScorecards, config || {}),
  };
}

export async function getApplicationScoreSummary(applicationId, actor = {}) {
  const validAppId = toObjectId(applicationId, "applicationId");
  if (!actor?.userId) {
    throw httpError(401, "Authentication required");
  }

  const scorecards = await tbl_scorecard.find({ application_id: validAppId });
  if (actor.role === "Student") {
    const owned = scorecards.filter((card) => String(card.student_id) === String(actor.userId));
    if (scorecards.length > 0 && owned.length === 0) {
      throw httpError(403, "Access denied to another student's scores");
    }
    return {
      application_id: validAppId,
      stages: [],
      message: "Detailed evaluator scorecards are confidential",
    };
  }

  if (scorecards.length > 0) {
    await authorizeAptitudeManager(scorecards[0], actor);
  }

  return {
    application_id: validAppId,
    total_scorecards: scorecards.length,
    scorecards,
  };
}
