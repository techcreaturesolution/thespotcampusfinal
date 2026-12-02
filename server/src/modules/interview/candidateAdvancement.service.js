import tbl_application from "../application/application.model.js";
import ApplicationStatusHistory from "../application/applicationStatusHistory.model.js";
import tbl_jobpost from "../job/job.model.js";
import tbl_exam from "../exam/exam.model.js";
import tbl_candidate_round from "./round.model.js";
import tbl_stage_decision from "./stageDecision.model.js";
import tbl_candidate_advancement from "./candidateAdvancement.model.js";
import {
  authorizeAptitudeManager,
  toObjectId,
  writeAptitudeAudit,
} from "../exam/aptitude.service.js";
import { evaluateJobApplicationEligibility } from "../eligibility/eligibilityRule.service.js";
import { dispatchApplicationNotification } from "../notifications/notification.service.js";
import { recordRoundHistoryEvent } from "./roundHistory.service.js";
import {
  ADVANCEMENT_MODE,
  ADVANCEMENT_STATUS,
  CANDIDATE_ROUND_STATUS,
  DECISION_OUTCOME,
  DECISION_STATUS,
  ROUND_HISTORY_EVENT_SOURCE,
  ROUND_HISTORY_VISIBILITY,
  ROUND_STATUS,
} from "../../utils/constants.js";

const INTERVIEW_STAGE_TYPES = new Set([
  "TECHNICAL_INTERVIEW",
  "HR_INTERVIEW",
  "GROUP_DISCUSSION",
]);

function httpError(statusCode, message) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

export function checkAdvancementEligibility(application, decisionDoc, options = {}) {
  if (!application) {
    return { eligible: false, status: ADVANCEMENT_STATUS.BLOCKED, reason: "Application not found" };
  }

  const appStatus = String(application.canonical_status || "").toUpperCase();
  if (appStatus === "WITHDRAWN" || application.round_status === "withdrawn") {
    return {
      eligible: false,
      status: ADVANCEMENT_STATUS.BLOCKED,
      reason: "Candidate has withdrawn application",
    };
  }
  if (appStatus === "REJECTED" || application.round_status === "eliminated") {
    return {
      eligible: false,
      status: ADVANCEMENT_STATUS.REJECTED,
      reason: "Candidate application is already rejected",
    };
  }
  if (appStatus === "SELECTED" || application.round_status === "all_cleared") {
    return {
      eligible: false,
      status: ADVANCEMENT_STATUS.BLOCKED,
      reason: "Candidate has already completed final selection",
    };
  }

  if (!decisionDoc) {
    return {
      eligible: false,
      status: ADVANCEMENT_STATUS.PENDING,
      reason: "Stage decision has not been calculated yet",
    };
  }

  if (decisionDoc.status !== DECISION_STATUS.FINALIZED) {
    return {
      eligible: false,
      status: ADVANCEMENT_STATUS.PENDING,
      reason: `Stage decision must be FINALIZED before advancement (currently ${decisionDoc.status})`,
    };
  }

  switch (decisionDoc.decision) {
    case DECISION_OUTCOME.FAIL:
      return {
        eligible: false,
        status: ADVANCEMENT_STATUS.REJECTED,
        reason: "Candidate did not pass the current stage",
      };
    case DECISION_OUTCOME.HOLD:
      return {
        eligible: false,
        status: ADVANCEMENT_STATUS.ON_HOLD,
        reason: "Candidate is currently on hold",
      };
    case DECISION_OUTCOME.REVIEW_REQUIRED:
      return {
        eligible: false,
        status: ADVANCEMENT_STATUS.REVIEW_REQUIRED,
        reason: "Unresolved review required before advancement",
      };
    case DECISION_OUTCOME.PASS:
      break;
    default:
      return {
        eligible: false,
        status: ADVANCEMENT_STATUS.PENDING,
        reason: `Decision outcome '${decisionDoc.decision}' is not eligible for advancement`,
      };
  }

  if (options.eligibilityResult && options.eligibilityResult.eligible === false) {
    return {
      eligible: false,
      status: ADVANCEMENT_STATUS.BLOCKED,
      reason:
        options.eligibilityResult.reasons?.[0] ||
        "Candidate no longer satisfies eligibility criteria",
    };
  }

  if (
    options.capacity !== null &&
    options.capacity !== undefined &&
    Number(options.currentNextStageCount || 0) >= Number(options.capacity)
  ) {
    return {
      eligible: false,
      status: ADVANCEMENT_STATUS.BLOCKED,
      reason: `Next stage capacity (${options.capacity}) reached`,
    };
  }

  return { eligible: true, status: ADVANCEMENT_STATUS.ELIGIBLE, reason: "" };
}

export function resolveNextRecruitmentStage(
  stages = [],
  currentStageId,
  decisionDoc = {},
  branchRules = [],
) {
  const activeStages = (Array.isArray(stages) ? stages : [])
    .filter((s) => s && s.active !== false && !s.is_archived && s.status !== ROUND_STATUS.ARCHIVED)
    .sort((a, b) => Number(a.order ?? a.round_number ?? 0) - Number(b.order ?? b.round_number ?? 0));

  if (activeStages.length === 0) {
    return { isTerminal: true, nextStage: null, currentStage: null };
  }

  const currentIdx = activeStages.findIndex(
    (s) => String(s._id || s.stage_id || s.round_id) === String(currentStageId),
  );
  const currentStage = currentIdx >= 0 ? activeStages[currentIdx] : null;

  // Evaluate configured conditional branching rules (never trusting client nextStageId)
  const score = Number(decisionDoc?.scoring_result_ref?.aggregated_score ?? NaN);
  if (Array.isArray(branchRules) && branchRules.length > 0 && Number.isFinite(score)) {
    for (const rule of branchRules) {
      if (rule.from_stage_id && String(rule.from_stage_id) !== String(currentStageId)) {
        continue;
      }
      const minOk = rule.min_score === undefined || score >= Number(rule.min_score);
      const maxOk = rule.max_score === undefined || score <= Number(rule.max_score);
      if (minOk && maxOk && rule.to_stage_id) {
        const target = activeStages.find(
          (s) => String(s._id || s.stage_id || s.round_id) === String(rule.to_stage_id),
        );
        if (target) {
          return { isTerminal: false, nextStage: target, currentStage, branched: true };
        }
      }
    }
  }

  if (currentIdx < 0) {
    // Fallback by round_number if exam_id wasn't matched directly
    const fallbackStage = activeStages[0];
    return { isTerminal: !fallbackStage, nextStage: fallbackStage || null, currentStage: null };
  }

  const nextStage = activeStages[currentIdx + 1] || null;
  return {
    isTerminal: !nextStage,
    nextStage,
    currentStage,
    branched: false,
  };
}

async function executeStageTransition(advancement, application, nextStageMeta, actor) {
  const prevAppStatus = application.canonical_status;
  const isTerminal = !nextStageMeta;

  if (isTerminal) {
    advancement.is_terminal_selection = true;
    advancement.to_stage_id = null;
    advancement.to_round_number = null;
    advancement.next_stage_type = "";
    advancement.next_stage_initialized = true;
    advancement.scheduling_required = false;

    application.round_status = "all_cleared";
    application.final_result = "selected";
    application.canonical_status = "SELECTED";
  } else {
    const nextStageId = nextStageMeta._id || nextStageMeta.stage_id || nextStageMeta.round_id;
    const nextRoundNum = Number(
      nextStageMeta.order ?? nextStageMeta.round_number ?? Number(application.current_round || 1) + 1,
    );
    const nextType = String(
      nextStageMeta.round_type || nextStageMeta.assessment_kind || nextStageMeta.stage_type || "",
    ).toUpperCase();

    advancement.is_terminal_selection = false;
    advancement.to_stage_id = nextStageId;
    advancement.to_round_number = nextRoundNum;
    advancement.next_stage_type = nextType;
    advancement.next_stage_initialized = true;
    advancement.scheduling_required = INTERVIEW_STAGE_TYPES.has(nextType);

    application.current_round = nextRoundNum;
    application.round_status = "in_progress";
    application.canonical_status = "INTERVIEW";

    if (typeof tbl_candidate_round.findOne === "function" && application.job_id) {
      const existingRound = await tbl_candidate_round.findOne({
        job_id: application.job_id,
        student_id: application.student_id,
        round_number: nextRoundNum,
      });
      if (!existingRound && typeof tbl_candidate_round.create === "function") {
        await tbl_candidate_round.create({
          job_id: application.job_id,
          student_id: application.student_id,
          application_id: application._id,
          round_id: nextStageId,
          round_number: nextRoundNum,
          round_type: nextType || "INTERVIEW",
          status: CANDIDATE_ROUND_STATUS.PENDING,
        });
      }
    }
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
      reason: isTerminal
        ? "Advanced through final stage to SELECTED"
        : `Advanced to round ${advancement.to_round_number}`,
    });
  }

  advancement.status = ADVANCEMENT_STATUS.ADVANCED;
  advancement.approved_by = actor.userId || null;
  advancement.advanced_at = new Date();
  advancement.advancement_version = Number(advancement.advancement_version || 1) + 1;
  advancement.transition_history = [
    ...(advancement.transition_history || []),
    {
      action: isTerminal ? "FINAL_SELECTION" : "CANDIDATE_ADVANCED",
      from_stage_id: advancement.from_stage_id,
      to_stage_id: advancement.to_stage_id,
      from_status: ADVANCEMENT_STATUS.READY,
      to_status: ADVANCEMENT_STATUS.ADVANCED,
      decision_outcome: advancement.decision_outcome,
      mode: advancement.advancement_mode,
      actor_id: actor.userId || null,
      actor_role: actor.role || "",
      reason: advancement.reason || "",
      timestamp: new Date(),
    },
  ];
  await advancement.save();

  await writeAptitudeAudit({
    actor,
    targetId: advancement._id,
    targetModel: "tbl_candidate_advancement",
    instituteId: advancement.institute_id,
    action: "CANDIDATE_ADVANCED",
    changedFields: ["status", "to_stage_id", "to_round_number"],
    metadata: {
      application_id: String(application._id),
      is_terminal_selection: advancement.is_terminal_selection,
      scheduling_required: advancement.scheduling_required,
    },
  });

  await recordRoundHistoryEvent({
    institute_id: advancement.institute_id,
    application_id: application._id,
    student_id: application.student_id,
    placement_drive_id: advancement.placement_drive_id,
    job_id: advancement.job_id,
    stage_id: advancement.from_stage_id,
    round_number: advancement.to_round_number ?? advancement.from_round_number,
    round_type: advancement.next_stage_type || "CUSTOM",
    event_type: "CANDIDATE_ADVANCED",
    event_status: "ADVANCED",
    title: advancement.is_terminal_selection
      ? "Final Selection Confirmed"
      : `Advanced to Round ${advancement.to_round_number}`,
    summary: advancement.is_terminal_selection
      ? "Candidate cleared final recruitment stage"
      : `Candidate advanced from round ${advancement.from_round_number} to round ${advancement.to_round_number}`,
    actor_id: actor.userId,
    actor_role: actor.role,
    event_source: ROUND_HISTORY_EVENT_SOURCE.ADVANCEMENT,
    source_entity: "tbl_candidate_advancement",
    source_entity_id: advancement._id,
    event_key: `CANDIDATE_ADVANCED:${advancement._id}:v${advancement.advancement_version}`,
    visibility: ROUND_HISTORY_VISIBILITY.CANDIDATE_VISIBLE,
    metadata: {
      from_round_number: advancement.from_round_number,
      to_round_number: advancement.to_round_number,
      is_terminal_selection: advancement.is_terminal_selection,
    },
  });

  if (application.student_id) {
    await dispatchApplicationNotification({
      eventType: isTerminal ? "FINAL_SELECTION_UPDATED" : "STAGE_ADVANCED",
      studentId: application.student_id,
      applicationId: application._id,
      driveId: application.placement_drive_id,
      instituteId: application.institute_id,
      title: isTerminal ? "Congratulations! Final Selection" : "Advanced to Next Stage",
      message: isTerminal
        ? "Congratulations! You have cleared the final recruitment stage."
        : `Congratulations! You have advanced to the next recruitment stage${advancement.scheduling_required ? " (interview scheduling pending)" : ""}.`,
    });
  }
}

export async function advanceCandidate(applicationId, payload = {}, actor = {}) {
  const validAppId = toObjectId(applicationId, "applicationId");
  const application = await tbl_application.findById(validAppId);
  if (!application) throw httpError(404, "Application not found");
  await authorizeAptitudeManager(application, actor);

  const fromStageId = toObjectId(payload.from_stage_id || payload.exam_id || payload.stage_id, "from_stage_id");

  const idempotencyKey = payload.idempotency_key ? String(payload.idempotency_key).trim() : undefined;
  if (idempotencyKey) {
    const replay = await tbl_candidate_advancement.findOne({ idempotency_key: idempotencyKey });
    if (replay) {
      return { advancement: replay, idempotent_replay: true };
    }
  }

  const existing = await tbl_candidate_advancement.findOne({
    application_id: validAppId,
    from_stage_id: fromStageId,
  });
  if (existing && existing.status === ADVANCEMENT_STATUS.ADVANCED) {
    return { advancement: existing, idempotent_replay: true };
  }

  const decisionDoc = await tbl_stage_decision.findOne({
    application_id: validAppId,
    exam_id: fromStageId,
  });

  let eligibilityResult = null;
  const job = application.job_id ? await tbl_jobpost.findById(application.job_id) : null;
  if (job && payload.recheck_eligibility !== false) {
    eligibilityResult = await evaluateJobApplicationEligibility(job, application.student_id);
  }

  // Resolve configured stages from job rounds or exam pipeline
  let stages = Array.isArray(job?.rounds) && job.rounds.length > 0 ? job.rounds : [];
  if (stages.length === 0 && typeof tbl_exam.find === "function") {
    const query = application.placement_drive_id
      ? { placement_drive_id: application.placement_drive_id }
      : { job_id: application.job_id };
    stages = await tbl_exam.find(query);
  }

  const resolved = resolveNextRecruitmentStage(
    stages,
    fromStageId,
    decisionDoc || {},
    payload.branch_rules || [],
  );

  let currentNextStageCount = 0;
  const capacity = resolved.nextStage?.capacity ?? payload.next_stage_capacity ?? null;
  if (capacity !== null && resolved.nextStage) {
    const nextId = resolved.nextStage._id || resolved.nextStage.stage_id || resolved.nextStage.round_id;
    currentNextStageCount = await tbl_candidate_advancement.countDocuments({
      to_stage_id: nextId,
      status: ADVANCEMENT_STATUS.ADVANCED,
    });
  }

  const eligibility = checkAdvancementEligibility(application, decisionDoc, {
    eligibilityResult,
    capacity,
    currentNextStageCount,
  });

  const mode = payload.advancement_mode || ADVANCEMENT_MODE.AUTOMATIC;
  if (!eligibility.eligible) {
    const blockedDoc = existing || (await tbl_candidate_advancement.create({
      institute_id: application.institute_id || actor.instituteId || null,
      placement_drive_id: application.placement_drive_id || null,
      job_id: application.job_id || null,
      application_id: application._id,
      student_id: application.student_id,
      from_stage_id: fromStageId,
      from_round_number: Number(application.current_round || 1),
      decision_id: decisionDoc?._id || null,
      decision_outcome: decisionDoc?.decision || "",
      status: eligibility.status,
      advancement_mode: mode,
      eligibility_recheck_passed: eligibilityResult?.eligible !== false,
      eligibility_block_reason: eligibility.reason,
      reason: eligibility.reason,
      initiated_by: actor.userId || null,
      transition_history: [
        {
          action: "ADVANCEMENT_BLOCKED",
          from_stage_id: fromStageId,
          to_stage_id: null,
          from_status: null,
          to_status: eligibility.status,
          decision_outcome: decisionDoc?.decision || "",
          mode,
          actor_id: actor.userId || null,
          actor_role: actor.role || "",
          reason: eligibility.reason,
          timestamp: new Date(),
        },
      ],
    }));

    if (existing) {
      existing.status = eligibility.status;
      existing.eligibility_recheck_passed = eligibilityResult?.eligible !== false;
      existing.eligibility_block_reason = eligibility.reason;
      existing.reason = eligibility.reason;
      await existing.save();
    }

    await writeAptitudeAudit({
      actor,
      targetId: blockedDoc._id,
      targetModel: "tbl_candidate_advancement",
      instituteId: blockedDoc.institute_id,
      action: "ADVANCEMENT_BLOCKED",
      changedFields: ["status", "eligibility_block_reason"],
      metadata: { reason: eligibility.reason },
    });

    return { advancement: blockedDoc, blocked: true, reason: eligibility.reason };
  }

  let advancement = existing;
  if (!advancement) {
    advancement = await tbl_candidate_advancement.create({
      institute_id: application.institute_id || actor.instituteId || null,
      placement_drive_id: application.placement_drive_id || null,
      job_id: application.job_id || null,
      application_id: application._id,
      student_id: application.student_id,
      from_stage_id: fromStageId,
      from_round_number: Number(application.current_round || 1),
      decision_id: decisionDoc._id,
      decision_outcome: decisionDoc.decision,
      status: ADVANCEMENT_STATUS.READY,
      advancement_mode: mode,
      eligibility_recheck_passed: true,
      reason: String(payload.reason || "").trim(),
      initiated_by: actor.userId || null,
      ...(idempotencyKey ? { idempotency_key: idempotencyKey } : {}),
      transition_history: [
        {
          action: "ADVANCEMENT_CREATED",
          from_stage_id: fromStageId,
          to_stage_id: resolved.nextStage?._id || null,
          from_status: null,
          to_status: ADVANCEMENT_STATUS.READY,
          decision_outcome: decisionDoc.decision,
          mode,
          actor_id: actor.userId || null,
          actor_role: actor.role || "",
          reason: String(payload.reason || "").trim(),
          timestamp: new Date(),
        },
      ],
    });
  } else {
    advancement.status = ADVANCEMENT_STATUS.READY;
    advancement.eligibility_recheck_passed = true;
    advancement.eligibility_block_reason = "";
    if (idempotencyKey) advancement.idempotency_key = idempotencyKey;
    await advancement.save();
  }

  if (mode === ADVANCEMENT_MODE.HYBRID && payload.approve !== true) {
    return { advancement, awaiting_approval: true, idempotent_replay: false };
  }

  await executeStageTransition(advancement, application, resolved.nextStage, actor);
  return { advancement, idempotent_replay: false };
}

export async function approveAdvancement(applicationId, payload = {}, actor = {}) {
  const validAppId = toObjectId(applicationId, "applicationId");
  const fromStageId = toObjectId(payload.from_stage_id || payload.exam_id || payload.stage_id, "from_stage_id");
  const advancement = await tbl_candidate_advancement.findOne({
    application_id: validAppId,
    from_stage_id: fromStageId,
  });
  if (!advancement) throw httpError(404, "Candidate advancement record not found");
  await authorizeAptitudeManager(advancement, actor);

  if (advancement.status === ADVANCEMENT_STATUS.ADVANCED) {
    return { advancement, idempotent_replay: true };
  }
  if (advancement.status !== ADVANCEMENT_STATUS.READY) {
    throw httpError(409, `Cannot approve advancement in '${advancement.status}' state`);
  }

  const application = await tbl_application.findById(validAppId);
  if (!application) throw httpError(404, "Application not found");
  const decisionDoc = await tbl_stage_decision.findOne({
    application_id: validAppId,
    exam_id: fromStageId,
  });

  const job = application.job_id ? await tbl_jobpost.findById(application.job_id) : null;
  const stages = Array.isArray(job?.rounds) && job.rounds.length > 0 ? job.rounds : [];
  const resolved = resolveNextRecruitmentStage(stages, fromStageId, decisionDoc || {});

  await executeStageTransition(advancement, application, resolved.nextStage, actor);
  return { advancement, idempotent_replay: false };
}

export async function rejectAdvancement(applicationId, payload = {}, actor = {}) {
  const reason = String(payload.reason || "").trim();
  if (reason.length < 5) {
    throw httpError(400, "A rejection reason (minimum 5 characters) is required");
  }
  const validAppId = toObjectId(applicationId, "applicationId");
  const fromStageId = toObjectId(payload.from_stage_id || payload.exam_id || payload.stage_id, "from_stage_id");
  const advancement = await tbl_candidate_advancement.findOne({
    application_id: validAppId,
    from_stage_id: fromStageId,
  });
  if (!advancement) throw httpError(404, "Candidate advancement record not found");
  await authorizeAptitudeManager(advancement, actor);

  if (advancement.status === ADVANCEMENT_STATUS.ADVANCED) {
    throw httpError(409, "Cannot reject an already advanced record without reopening");
  }

  const prevStatus = advancement.status;
  advancement.status = ADVANCEMENT_STATUS.REJECTED;
  advancement.reason = reason;
  advancement.transition_history = [
    ...(advancement.transition_history || []),
    {
      action: "ADVANCEMENT_REJECTED",
      from_stage_id: advancement.from_stage_id,
      to_stage_id: null,
      from_status: prevStatus,
      to_status: ADVANCEMENT_STATUS.REJECTED,
      decision_outcome: advancement.decision_outcome,
      mode: advancement.advancement_mode,
      actor_id: actor.userId || null,
      actor_role: actor.role || "",
      reason,
      timestamp: new Date(),
    },
  ];
  await advancement.save();
  return advancement;
}

export async function reopenAdvancement(applicationId, payload = {}, actor = {}) {
  const reason = String(payload.reason || "").trim();
  if (reason.length < 5) {
    throw httpError(400, "A reopen reason (minimum 5 characters) is required");
  }
  const validAppId = toObjectId(applicationId, "applicationId");
  const fromStageId = toObjectId(payload.from_stage_id || payload.exam_id || payload.stage_id, "from_stage_id");
  const advancement = await tbl_candidate_advancement.findOne({
    application_id: validAppId,
    from_stage_id: fromStageId,
  });
  if (!advancement) throw httpError(404, "Candidate advancement record not found");
  await authorizeAptitudeManager(advancement, actor);

  const prevStatus = advancement.status;
  advancement.status = ADVANCEMENT_STATUS.PENDING;
  advancement.reopen_reason = reason;
  advancement.advancement_version = Number(advancement.advancement_version || 1) + 1;
  advancement.transition_history = [
    ...(advancement.transition_history || []),
    {
      action: "ADVANCEMENT_REOPENED",
      from_stage_id: advancement.from_stage_id,
      to_stage_id: advancement.to_stage_id,
      from_status: prevStatus,
      to_status: ADVANCEMENT_STATUS.PENDING,
      decision_outcome: advancement.decision_outcome,
      mode: advancement.advancement_mode,
      actor_id: actor.userId || null,
      actor_role: actor.role || "",
      reason,
      timestamp: new Date(),
    },
  ];
  await advancement.save();

  await writeAptitudeAudit({
    actor,
    targetId: advancement._id,
    targetModel: "tbl_candidate_advancement",
    instituteId: advancement.institute_id,
    action: "ADVANCEMENT_REOPENED",
    changedFields: ["status", "reopen_reason"],
    metadata: { reason },
  });

  return advancement;
}

export async function bulkAdvanceStageCandidates(stageId, payload = {}, actor = {}) {
  const validStageId = toObjectId(stageId, "stageId");
  const exam = await tbl_exam.findById(validStageId);
  if (!exam) throw httpError(404, "Recruitment stage not found");
  await authorizeAptitudeManager(exam, actor);

  const appIds = Array.isArray(payload.application_ids) ? payload.application_ids : [];
  const results = { advanced: [], blocked: [], failed: [] };

  for (const appId of appIds) {
    try {
      const res = await advanceCandidate(
        appId,
        {
          from_stage_id: validStageId,
          advancement_mode: payload.advancement_mode || ADVANCEMENT_MODE.AUTOMATIC,
          approve: true,
        },
        actor,
      );
      if (res.blocked) {
        results.blocked.push({ application_id: String(appId), reason: res.reason });
      } else {
        results.advanced.push({
          application_id: String(appId),
          status: res.advancement.status,
          to_round_number: res.advancement.to_round_number,
        });
      }
    } catch (err) {
      results.failed.push({
        application_id: String(appId),
        error: err?.message || "Advancement failed",
      });
    }
  }

  return results;
}

export async function getApplicationAdvancement(applicationId, query = {}, actor = {}) {
  const validAppId = toObjectId(applicationId, "applicationId");
  if (!actor?.userId) throw httpError(401, "Authentication required");

  const filter = { application_id: validAppId };
  if (query.from_stage_id || query.stage_id) {
    filter.from_stage_id = toObjectId(query.from_stage_id || query.stage_id, "stage_id");
  }
  const advancement = await tbl_candidate_advancement.findOne(filter);
  if (!advancement) throw httpError(404, "Candidate advancement record not found");

  if (actor.role === "Student") {
    if (String(advancement.student_id) !== String(actor.userId)) {
      throw httpError(403, "Access denied to another student's progression");
    }
    return {
      application_id: advancement.application_id,
      status: advancement.status,
      to_round_number: advancement.to_round_number,
      is_terminal_selection: advancement.is_terminal_selection,
      scheduling_required: advancement.scheduling_required,
      advanced_at: advancement.advanced_at,
    };
  }

  await authorizeAptitudeManager(advancement, actor);
  return advancement;
}

export async function getApplicationStageHistory(applicationId, actor = {}) {
  const validAppId = toObjectId(applicationId, "applicationId");
  if (!actor?.userId) throw httpError(401, "Authentication required");

  const records = await tbl_candidate_advancement.find({ application_id: validAppId });
  if (actor.role === "Student") {
    const owned = records.filter((r) => String(r.student_id) === String(actor.userId));
    if (records.length > 0 && owned.length === 0) {
      throw httpError(403, "Access denied to another student's stage history");
    }
    return {
      application_id: validAppId,
      stages: owned.map((r) => ({
        from_round_number: r.from_round_number,
        to_round_number: r.to_round_number,
        status: r.status,
        advanced_at: r.advanced_at,
      })),
    };
  }

  if (records.length > 0) {
    await authorizeAptitudeManager(records[0], actor);
  }

  return {
    application_id: validAppId,
    records,
  };
}

export async function getStageAdvancementStatus(stageId, query = {}, actor = {}) {
  const validStageId = toObjectId(stageId, "stageId");
  const exam = await tbl_exam.findById(validStageId);
  if (!exam) throw httpError(404, "Recruitment stage not found");
  await authorizeAptitudeManager(exam, actor);

  const filter = { from_stage_id: validStageId };
  if (query.status) filter.status = String(query.status).toUpperCase();
  const records = await tbl_candidate_advancement.find(filter);

  const counts = {
    ADVANCED: 0,
    READY: 0,
    BLOCKED: 0,
    ON_HOLD: 0,
    REVIEW_REQUIRED: 0,
    REJECTED: 0,
    PENDING_SCHEDULING: 0,
  };

  for (const r of records) {
    if (counts[r.status] !== undefined) counts[r.status] += 1;
    if (r.status === ADVANCEMENT_STATUS.ADVANCED && r.scheduling_required) {
      counts.PENDING_SCHEDULING += 1;
    }
  }

  return {
    stage_id: validStageId,
    records,
    analytics: {
      total: records.length,
      counts,
      advancement_rate:
        records.length > 0 ? Number(((counts.ADVANCED / records.length) * 100).toFixed(2)) : 0,
    },
  };
}
