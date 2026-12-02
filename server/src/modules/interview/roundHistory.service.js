import mongoose from "mongoose";
import tbl_application from "../application/application.model.js";
import tbl_exam from "../exam/exam.model.js";
import tbl_round_history_event from "./roundHistoryEvent.model.js";
import { authorizeAptitudeManager, toObjectId } from "../exam/aptitude.service.js";
import {
  ROUND_HISTORY_EVENT_SOURCE,
  ROUND_HISTORY_VISIBILITY,
} from "../../utils/constants.js";

const MANAGER_ROLES = new Set(["Admin", "TPO", "College", "Company", "Recruiter"]);

function httpError(statusCode, message) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

function sanitizeCsvCell(val) {
  const str = String(val ?? "").replace(/"/g, '""');
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${safe}"`;
}

export async function recordRoundHistoryEvent(input = {}) {
  if (!input.application_id || !input.student_id || !input.event_type || !input.title) {
    return null;
  }

  const isStubbed = tbl_round_history_event.create !== mongoose.Model.create;
  if (mongoose.connection.readyState !== 1 && !isStubbed) {
    return null;
  }

  const eventKey = input.event_key ? String(input.event_key).trim() : undefined;
  if (eventKey && typeof tbl_round_history_event.findOne === "function") {
    const existing = await tbl_round_history_event.findOne({ event_key: eventKey });
    if (existing) return existing;
  }

  try {
    if (typeof tbl_round_history_event.create !== "function") return null;
    return await tbl_round_history_event.create({
      institute_id: input.institute_id || null,
      application_id: input.application_id,
      student_id: input.student_id,
      placement_drive_id: input.placement_drive_id || null,
      job_id: input.job_id || null,
      stage_id: input.stage_id || null,
      exam_id: input.exam_id || null,
      round_number: input.round_number ?? null,
      round_type: String(input.round_type || "CUSTOM").toUpperCase(),
      event_type: String(input.event_type).toUpperCase(),
      event_status: String(input.event_status || "COMPLETED").toUpperCase(),
      title: String(input.title).trim(),
      summary: String(input.summary || "").trim(),
      event_timestamp: input.event_timestamp ? new Date(input.event_timestamp) : new Date(),
      sequence: Number(input.sequence || 0),
      actor_id: input.actor_id || null,
      actor_role: input.actor_role || "",
      actor_type: input.actor_id ? "USER" : input.actor_type || "SYSTEM",
      event_source: input.event_source || ROUND_HISTORY_EVENT_SOURCE.SYSTEM,
      source_entity: input.source_entity || "",
      source_entity_id: input.source_entity_id || null,
      ...(eventKey ? { event_key: eventKey } : {}),
      visibility: input.visibility || ROUND_HISTORY_VISIBILITY.TPO_VISIBLE,
      metadata: input.metadata || {},
      is_backfilled: Boolean(input.is_backfilled),
    });
  } catch (err) {
    if (err?.code === 11000 && eventKey) {
      return tbl_round_history_event.findOne({ event_key: eventKey });
    }
    throw err;
  }
}

export function sortEventsChronologically(events = []) {
  return [...events].sort((a, b) => {
    const tA = new Date(a.event_timestamp || a.createdAt || 0).getTime();
    const tB = new Date(b.event_timestamp || b.createdAt || 0).getTime();
    if (tA !== tB) return tA - tB;
    const seqDiff = Number(a.sequence || 0) - Number(b.sequence || 0);
    if (seqDiff !== 0) return seqDiff;
    return String(a._id || "").localeCompare(String(b._id || ""));
  });
}

export function filterHistoryForRole(events = [], role = "Student") {
  const allowedVisibilities = new Set([ROUND_HISTORY_VISIBILITY.CANDIDATE_VISIBLE]);

  if (["Evaluator", "Faculty"].includes(role)) {
    allowedVisibilities.add(ROUND_HISTORY_VISIBILITY.EVALUATOR_VISIBLE);
  } else if (["Company", "Recruiter"].includes(role)) {
    allowedVisibilities.add(ROUND_HISTORY_VISIBILITY.EVALUATOR_VISIBLE);
    allowedVisibilities.add(ROUND_HISTORY_VISIBILITY.RECRUITER_VISIBLE);
  } else if (["Admin", "TPO", "College"].includes(role)) {
    allowedVisibilities.add(ROUND_HISTORY_VISIBILITY.EVALUATOR_VISIBLE);
    allowedVisibilities.add(ROUND_HISTORY_VISIBILITY.RECRUITER_VISIBLE);
    allowedVisibilities.add(ROUND_HISTORY_VISIBILITY.TPO_VISIBLE);
    allowedVisibilities.add(ROUND_HISTORY_VISIBILITY.INTERNAL);
  }

  return sortEventsChronologically(events)
    .filter((evt) => allowedVisibilities.has(evt.visibility))
    .map((evt) => {
      const plain = typeof evt.toObject === "function" ? evt.toObject() : { ...evt };
      if (role === "Student") {
        delete plain.actor_id;
        delete plain.actor_role;
        if (plain.metadata && typeof plain.metadata === "object") {
          const {
            override_reason: _r1,
            internal_notes: _r2,
            evaluator_id: _r3,
            ...safeMeta
          } = plain.metadata;
          plain.metadata = safeMeta;
        }
      }
      return plain;
    });
}

export function computeTimeInStageAnalytics(events = []) {
  const sorted = sortEventsChronologically(events);
  const stages = new Map();

  for (const evt of sorted) {
    const key = String(evt.stage_id || evt.exam_id || evt.round_number || "GENERAL");
    if (key === "GENERAL") continue;
    const record = stages.get(key) || {
      stage_key: key,
      round_type: evt.round_type,
      entered_at: null,
      completed_at: null,
      duration_ms: null,
      duration_hours: null,
    };

    const ts = new Date(evt.event_timestamp || evt.createdAt).getTime();
    if (!record.entered_at) {
      record.entered_at = new Date(ts).toISOString();
    }
    if (
      ["STAGE_COMPLETED", "DECISION_FINALIZED", "CANDIDATE_ADVANCED"].includes(evt.event_type)
    ) {
      record.completed_at = new Date(ts).toISOString();
      const startMs = new Date(record.entered_at).getTime();
      if (ts >= startMs) {
        record.duration_ms = ts - startMs;
        record.duration_hours = Number(((ts - startMs) / (1000 * 60 * 60)).toFixed(2));
      }
    }
    stages.set(key, record);
  }

  return Array.from(stages.values());
}

export async function getApplicationRoundHistory(applicationId, query = {}, actor = {}) {
  const validAppId = toObjectId(applicationId, "applicationId");
  if (!actor?.userId) throw httpError(401, "Authentication required");

  const application = await tbl_application.findById(validAppId);
  if (!application) throw httpError(404, "Application not found");

  if (actor.role === "Student") {
    if (String(application.student_id) !== String(actor.userId)) {
      throw httpError(403, "Access denied to another student's round history");
    }
  } else if (MANAGER_ROLES.has(actor.role)) {
    await authorizeAptitudeManager(application, actor);
  } else if (
    actor.instituteId &&
    application.institute_id &&
    String(actor.instituteId) !== String(application.institute_id)
  ) {
    throw httpError(403, "Cross-tenant round history access denied");
  }

  const filter = { application_id: validAppId };
  if (query.stageId) filter.stage_id = toObjectId(query.stageId, "stageId");
  if (query.roundType) filter.round_type = String(query.roundType).toUpperCase();
  if (query.eventType) filter.event_type = String(query.eventType).toUpperCase();
  if (query.from || query.to) {
    filter.event_timestamp = {};
    if (query.from) filter.event_timestamp.$gte = new Date(query.from);
    if (query.to) filter.event_timestamp.$lte = new Date(query.to);
  }

  const rawEvents = await tbl_round_history_event.find(filter);
  const visibleEvents = filterHistoryForRole(rawEvents, actor.role);

  const page = Math.max(1, Number(query.page || 1));
  const limit = Math.min(100, Math.max(1, Number(query.limit || 20)));
  const start = (page - 1) * limit;
  const paginated = visibleEvents.slice(start, start + limit);

  return {
    application_id: application._id,
    current_summary: {
      current_round: application.current_round ?? 0,
      round_status: application.round_status || "not_started",
      canonical_status: application.canonical_status || "APPLIED",
      final_result: application.final_result || "pending",
    },
    events: paginated,
    pagination: {
      page,
      limit,
      total: visibleEvents.length,
      total_pages: Math.max(1, Math.ceil(visibleEvents.length / limit)),
    },
    time_in_stage: actor.role === "Student" ? [] : computeTimeInStageAnalytics(visibleEvents),
  };
}

export async function getStageRoundHistory(stageId, query = {}, actor = {}) {
  const validStageId = toObjectId(stageId, "stageId");
  const exam = await tbl_exam.findById(validStageId);
  if (!exam) throw httpError(404, "Recruitment stage not found");
  await authorizeAptitudeManager(exam, actor);

  const filter = { $or: [{ stage_id: validStageId }, { exam_id: validStageId }] };
  if (query.eventType) filter.event_type = String(query.eventType).toUpperCase();

  const rawEvents = await tbl_round_history_event.find(filter);
  const visibleEvents = filterHistoryForRole(rawEvents, actor.role);

  const metrics = {
    total_events: visibleEvents.length,
    scores_submitted: 0,
    decisions_finalized: 0,
    candidates_advanced: 0,
    candidates_blocked: 0,
    no_shows: 0,
  };

  for (const evt of visibleEvents) {
    if (evt.event_type === "SCORE_SUBMITTED") metrics.scores_submitted += 1;
    if (evt.event_type === "DECISION_FINALIZED") metrics.decisions_finalized += 1;
    if (evt.event_type === "CANDIDATE_ADVANCED") metrics.candidates_advanced += 1;
    if (evt.event_type === "CANDIDATE_BLOCKED") metrics.candidates_blocked += 1;
    if (evt.event_type === "NO_SHOW_RECORDED") metrics.no_shows += 1;
  }

  return {
    stage_id: validStageId,
    events: visibleEvents,
    metrics,
  };
}

export async function exportApplicationRoundHistoryCsv(applicationId, query = {}, actor = {}) {
  const data = await getApplicationRoundHistory(
    applicationId,
    { ...query, page: 1, limit: 1000 },
    actor,
  );
  const headers = ["Timestamp (UTC)", "Round Type", "Event Type", "Status", "Title", "Summary"];
  const rows = data.events.map((evt) =>
    [
      sanitizeCsvCell(new Date(evt.event_timestamp || evt.createdAt).toISOString()),
      sanitizeCsvCell(evt.round_type),
      sanitizeCsvCell(evt.event_type),
      sanitizeCsvCell(evt.event_status),
      sanitizeCsvCell(evt.title),
      sanitizeCsvCell(evt.summary),
    ].join(","),
  );

  return {
    filename: `round-history-${applicationId}.csv`,
    csv: [headers.join(","), ...rows].join("\n"),
  };
}
