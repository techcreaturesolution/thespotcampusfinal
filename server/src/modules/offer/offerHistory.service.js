import mongoose from "mongoose";
import tbl_offer from "./offer.model.js";
import tbl_offer_history_event from "./offerHistory.model.js";
import tbl_round_history_event from "../interview/roundHistoryEvent.model.js";
import { tbl_joining_status_history } from "./joiningStatus.model.js";
import { tbl_placement_record_history } from "./placementRecord.model.js";
import { tbl_dream_policy_evaluation } from "./dreamCompanyPolicy.model.js";
import { authorizeOfferActor } from "./offer.service.js";
import { toObjectId } from "../exam/aptitude.service.js";
import {
  OFFER_HISTORY_CATEGORIES,
  ROUND_HISTORY_EVENT_SOURCE,
  ROUND_HISTORY_VISIBILITY,
} from "../../utils/constants.js";

function httpError(statusCode, message, code = null) {
  const err = new Error(message);
  err.statusCode = statusCode;
  if (code) err.code = code;
  return err;
}

async function resolveQuery(queryResult) {
  if (!queryResult) return [];
  if (typeof queryResult.lean === "function") {
    return await queryResult.lean();
  }
  return await queryResult;
}

export function categorizeOfferEvent(rawEventType = "") {
  const type = String(rawEventType || "").trim().toUpperCase();
  if (type.startsWith("PACKAGE_")) return OFFER_HISTORY_CATEGORIES.PACKAGE;
  if (type.startsWith("OFFER_LETTER_")) return OFFER_HISTORY_CATEGORIES.LETTER;
  if (
    type === "OFFER_VIEWED" ||
    type === "OFFER_ACCEPTED" ||
    type === "OFFER_DECLINED" ||
    type === "OFFER_CONFLICT_RESOLVED" ||
    type === "OFFER_SUPERSEDED_BY_DREAM_POLICY"
  ) {
    return OFFER_HISTORY_CATEGORIES.RESPONSE;
  }
  if (type.includes("DREAM_POLICY") || type.includes("SUPER_DREAM")) {
    return OFFER_HISTORY_CATEGORIES.POLICY;
  }
  if (
    type.startsWith("JOINING_") ||
    type === "STUDENT_JOINED" ||
    type === "STUDENT_NOT_JOINED" ||
    type === "STUDENT_JOINING_REPORTED"
  ) {
    return OFFER_HISTORY_CATEGORIES.JOINING;
  }
  if (
    type.includes("VERIFICATION") ||
    type === "PLACEMENT_VERIFIED" ||
    type === "PLACEMENT_REJECTED" ||
    type === "PLACEMENT_CORRECTION_REQUESTED"
  ) {
    return OFFER_HISTORY_CATEGORIES.VERIFICATION;
  }
  if (type.startsWith("PLACEMENT_")) return OFFER_HISTORY_CATEGORIES.PLACEMENT;
  if (type.startsWith("ADMIN_")) return OFFER_HISTORY_CATEGORIES.ADMIN;
  return OFFER_HISTORY_CATEGORIES.OFFER;
}

export async function recordOfferHistoryEvent({
  institute_id,
  offer_id,
  application_id = null,
  student_id,
  company_id = null,
  job_id = null,
  placement_drive_id = null,
  event_type,
  event_category = null,
  title,
  description = "",
  previous_status = "",
  new_status = "",
  actor_id = null,
  actor_role = "SYSTEM",
  event_at = new Date(),
  sequence_number = 1,
  visibility = ROUND_HISTORY_VISIBILITY.CANDIDATE,
  snapshot = {},
  idempotency_key = undefined,
  metadata = {},
}) {
  const normalizedType = String(event_type || "").trim().toUpperCase();
  const category = event_category || categorizeOfferEvent(normalizedType);
  const doc = {
    institute_id,
    offer_id,
    application_id,
    student_id,
    company_id,
    job_id,
    placement_drive_id,
    event_type: normalizedType,
    event_category: category,
    title: String(title || normalizedType).trim(),
    description: String(description || "").trim(),
    previous_status: String(previous_status || ""),
    new_status: String(new_status || ""),
    actor_id,
    actor_role: String(actor_role || "SYSTEM"),
    event_at: new Date(event_at),
    sequence_number: Number(sequence_number || 1),
    visibility,
    snapshot,
    metadata,
  };

  if (idempotency_key) {
    const key = String(idempotency_key).trim();
    return await tbl_offer_history_event.findOneAndUpdate(
      { idempotency_key: key },
      { $setOnInsert: { ...doc, idempotency_key: key } },
      { upsert: true, new: true },
    );
  }

  return await tbl_offer_history_event.create(doc);
}

export function sanitizeEventForRole(event, role) {
  const plain = typeof event?.toObject === "function" ? event.toObject() : { ...event };
  if (role === "Student" || role === "Company" || role === "Recruiter") {
    if (plain.visibility === ROUND_HISTORY_VISIBILITY.INTERNAL) {
      return null;
    }
    const cleanMeta = { ...(plain.metadata || {}) };
    delete cleanMeta.internal_remarks;
    delete cleanMeta.audit_id;
    delete cleanMeta.raw_audit;
    delete cleanMeta.override_by;
    plain.metadata = cleanMeta;
    if (role === "Student") {
      delete plain.actor_id;
    }
  }
  return plain;
}

function deterministicSort(events = [], order = "asc") {
  const dir = String(order || "asc").toLowerCase() === "desc" ? -1 : 1;
  return [...events].sort((a, b) => {
    const aTime = new Date(a.event_at || a.createdAt || 0).getTime();
    const bTime = new Date(b.event_at || b.createdAt || 0).getTime();
    if (aTime !== bTime) return (aTime - bTime) * dir;

    const aSeq = Number(a.sequence_number || 1);
    const bSeq = Number(b.sequence_number || 1);
    if (aSeq !== bSeq) return (aSeq - bSeq) * dir;

    const aCreated = new Date(a.createdAt || a.event_at || 0).getTime();
    const bCreated = new Date(b.createdAt || b.event_at || 0).getTime();
    if (aCreated !== bCreated) return (aCreated - bCreated) * dir;

    return String(a._id || "").localeCompare(String(b._id || "")) * dir;
  });
}

function isModelActive(model, method = "find") {
  return mongoose.connection.readyState === 1 || model[method] !== mongoose.Model[method];
}

export async function getOfferHistory(offerId, query = {}, actor = {}) {
  if (!actor || !actor.userId) {
    throw httpError(401, "Authentication required");
  }
  const validOfferId = toObjectId(offerId, "offer_id");
  const offer = await tbl_offer.findById(validOfferId);
  if (!offer) {
    throw httpError(404, "Offer not found");
  }

  if (actor.role === "Student") {
    if (String(offer.student_id) !== String(actor.userId)) {
      throw httpError(403, "Access denied to another student's offer history");
    }
  } else {
    await authorizeOfferActor(actor, {
      instituteId: offer.institute_id,
      companyId: offer.company_id,
    });
  }

  const collected = [];
  const seenKeys = new Set();

  function pushUnique(ev) {
    const key = `${ev.event_type}|${new Date(ev.event_at || 0).getTime()}|${ev.new_status || ""}`;
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    collected.push(ev);
  }

  if (isModelActive(tbl_offer_history_event)) {
    const stored = await resolveQuery(tbl_offer_history_event.find({ offer_id: offer._id }));
    for (const ev of stored) pushUnique(ev);
  }

  // Merge upstream S8-01..S8-03 offer/package/letter events recorded in roundHistory
  if (offer.application_id && isModelActive(tbl_round_history_event)) {
    const rEvents = await resolveQuery(
      tbl_round_history_event.find({
        application_id: offer.application_id,
        event_source: ROUND_HISTORY_EVENT_SOURCE.OFFER,
      }),
    );
    for (const re of rEvents) {
      pushUnique({
        _id: re._id,
        institute_id: re.institute_id || offer.institute_id,
        offer_id: offer._id,
        student_id: re.student_id || offer.student_id,
        event_type: re.event_type,
        event_category: categorizeOfferEvent(re.event_type),
        title: re.title || re.event_type,
        description: re.summary || "",
        previous_status: "",
        new_status: re.event_status || "",
        actor_id: re.actor_id,
        actor_role: re.actor_role || "SYSTEM",
        event_at: re.event_timestamp || re.createdAt,
        sequence_number: 1,
        visibility:
          re.visibility === ROUND_HISTORY_VISIBILITY.INTERNAL
            ? ROUND_HISTORY_VISIBILITY.INTERNAL
            : ROUND_HISTORY_VISIBILITY.CANDIDATE,
      });
    }
  }

  // Merge embedded response_history from S8-04/S8-05
  for (const r of offer.response_history || []) {
    pushUnique({
      _id: r._id || `resp_${new Date(r.timestamp || 0).getTime()}`,
      institute_id: offer.institute_id,
      offer_id: offer._id,
      student_id: offer.student_id,
      event_type: r.action || "OFFER_RESPONSE",
      event_category: categorizeOfferEvent(r.action || "OFFER_RESPONSE"),
      title: r.action || "Offer Response",
      description: r.reason || "",
      previous_status: r.previous_status || "",
      new_status: r.new_status || "",
      actor_id: r.actor_id || null,
      actor_role: r.actor_role || "Student",
      event_at: r.timestamp || offer.responded_at || offer.updatedAt,
      sequence_number: 2,
      visibility: ROUND_HISTORY_VISIBILITY.CANDIDATE,
    });
  }

  // Merge joining history from S8-06
  if (isModelActive(tbl_joining_status_history)) {
    const jEvents = await resolveQuery(tbl_joining_status_history.find({ offer_id: offer._id }));
    for (const je of jEvents) {
      pushUnique({
        _id: je._id,
        institute_id: je.institute_id,
        offer_id: je.offer_id,
        student_id: je.student_id,
        event_type: je.event_type,
        event_category: OFFER_HISTORY_CATEGORIES.JOINING,
        title: je.event_type,
        description: je.reason || "",
        previous_status: je.previous_status || "",
        new_status: je.new_status || "",
        actor_id: je.actor_id,
        actor_role: je.actor_role,
        event_at: je.timestamp || je.createdAt,
        sequence_number: 3,
        visibility: ROUND_HISTORY_VISIBILITY.CANDIDATE,
      });
    }
  }

  // Merge placement & verification history from S8-09 / S8-10
  if (isModelActive(tbl_placement_record_history)) {
    const pEvents = await resolveQuery(tbl_placement_record_history.find({ offer_id: offer._id }));
    for (const pe of pEvents) {
      pushUnique({
        _id: pe._id,
        institute_id: pe.institute_id,
        offer_id: pe.offer_id,
        student_id: pe.student_id,
        event_type: pe.event_type,
        event_category: categorizeOfferEvent(pe.event_type),
        title: pe.event_type,
        description: pe.reason || "",
        previous_status: pe.previous_status || "",
        new_status: pe.new_status || "",
        actor_id: pe.actor_id,
        actor_role: pe.actor_role,
        event_at: pe.timestamp || pe.createdAt,
        sequence_number: 4,
        visibility: ROUND_HISTORY_VISIBILITY.CANDIDATE,
      });
    }
  }

  // Merge policy evaluations from S8-07 / S8-08
  if (isModelActive(tbl_dream_policy_evaluation)) {
    const polEvents = await resolveQuery(tbl_dream_policy_evaluation.find({ offer_id: offer._id }));
    for (const pol of polEvents) {
      const evType =
        pol.company_type === "SUPER_DREAM"
          ? "SUPER_DREAM_POLICY_APPLIED"
          : "DREAM_POLICY_APPLIED";
      pushUnique({
        _id: pol._id,
        institute_id: pol.institute_id,
        offer_id: pol.offer_id,
        student_id: pol.student_id,
        event_type: evType,
        event_category: OFFER_HISTORY_CATEGORIES.POLICY,
        title: `${pol.company_type} Policy (${pol.allowed ? "Allowed" : "Restricted"})`,
        description: pol.reason || "",
        previous_status: "",
        new_status: pol.allowed ? "ALLOWED" : "BLOCKED",
        actor_role: pol.checkpoint === "OVERRIDE" ? "TPO" : "SYSTEM",
        event_at: pol.evaluation_timestamp || pol.createdAt,
        sequence_number: 2,
        visibility: ROUND_HISTORY_VISIBILITY.CANDIDATE,
        snapshot: { policy_version: pol.policy_version || null },
      });
    }
  }

  let filtered = collected
    .map((ev) => sanitizeEventForRole(ev, actor.role))
    .filter(Boolean);

  const eventTypeFilter = query.eventType || query.event_type;
  if (eventTypeFilter) {
    const target = String(eventTypeFilter).trim().toUpperCase();
    filtered = filtered.filter((ev) => String(ev.event_type).toUpperCase() === target);
  }
  const catFilter = query.category || query.event_category;
  if (catFilter) {
    const targetCat = String(catFilter).trim().toUpperCase();
    filtered = filtered.filter((ev) => String(ev.event_category).toUpperCase() === targetCat);
  }
  if (query.from) {
    const fromTs = new Date(query.from).getTime();
    if (!Number.isNaN(fromTs)) {
      filtered = filtered.filter((ev) => new Date(ev.event_at).getTime() >= fromTs);
    }
  }
  if (query.to) {
    const toTs = new Date(query.to).getTime();
    if (!Number.isNaN(toTs)) {
      filtered = filtered.filter((ev) => new Date(ev.event_at).getTime() <= toTs);
    }
  }

  const ordered = deterministicSort(filtered, query.order || "asc");
  const page = Math.max(1, Number(query.page || 1));
  const limit = Math.min(100, Math.max(1, Number(query.limit || 50)));
  const total = ordered.length;
  const items = ordered.slice((page - 1) * limit, page * limit);

  return {
    offer_summary: {
      _id: String(offer._id),
      offer_number: offer.offer_number,
      company_name: offer.company_name || offer?.offer_snapshot?.company_name || "",
      job_title: offer.job_title || offer?.offer_snapshot?.job_title || "",
      status: offer.status,
      response_status: offer.response_status,
      ctc: offer?.package_breakdown?.total_ctc ?? offer.ctc ?? 0,
    },
    items,
    pagination: {
      page,
      limit,
      total,
      total_pages: Math.max(1, Math.ceil(total / limit)),
    },
  };
}

export async function listInstituteOfferHistory(query = {}, actor = {}) {
  const scope = await authorizeOfferActor(actor, {
    instituteId: query.institute_id || query.instituteId,
    companyId: query.company_id || query.companyId,
  });

  if (query.offer_id) {
    const validOfferId = toObjectId(query.offer_id, "offer_id");
    const offer = await tbl_offer.findById(validOfferId);
    if (!offer) {
      throw httpError(404, "Offer not found");
    }
    await authorizeOfferActor(actor, {
      instituteId: offer.institute_id,
      companyId: offer.company_id,
    });
  }

  const filter = {};
  if (scope.scopeType === "INSTITUTE") filter.institute_id = scope.instituteId;
  else if (scope.scopeType === "COMPANY") filter.company_id = scope.companyId;
  else {
    if (query.institute_id) filter.institute_id = toObjectId(query.institute_id, "institute_id");
    if (query.company_id) filter.company_id = toObjectId(query.company_id, "company_id");
  }

  if (query.offer_id) filter.offer_id = toObjectId(query.offer_id, "offer_id");
  if (query.student_id) filter.student_id = toObjectId(query.student_id, "student_id");
  if (query.job_id) filter.job_id = toObjectId(query.job_id, "job_id");
  if (query.placement_drive_id) {
    filter.placement_drive_id = toObjectId(query.placement_drive_id, "placement_drive_id");
  }
  if (query.actor_id) filter.actor_id = toObjectId(query.actor_id, "actor_id");
  if (query.event_type || query.eventType) {
    filter.event_type = String(query.event_type || query.eventType).trim().toUpperCase();
  }
  if (query.event_category || query.category) {
    filter.event_category = String(query.event_category || query.category).trim().toUpperCase();
  }

  const rawEvents = await resolveQuery(tbl_offer_history_event.find(filter));
  let filtered = rawEvents
    .map((ev) => sanitizeEventForRole(ev, actor.role))
    .filter(Boolean);

  if (query.from) {
    const fromTs = new Date(query.from).getTime();
    if (!Number.isNaN(fromTs)) {
      filtered = filtered.filter((ev) => new Date(ev.event_at).getTime() >= fromTs);
    }
  }
  if (query.to) {
    const toTs = new Date(query.to).getTime();
    if (!Number.isNaN(toTs)) {
      filtered = filtered.filter((ev) => new Date(ev.event_at).getTime() <= toTs);
    }
  }
  if (query.search) {
    const needle = String(query.search).trim().toLowerCase();
    filtered = filtered.filter((ev) =>
      `${ev.title || ""} ${ev.description || ""} ${ev.snapshot?.offer_number || ""} ${
        ev.snapshot?.company_name || ""
      } ${ev.snapshot?.job_title || ""}`
        .toLowerCase()
        .includes(needle),
    );
  }

  const ordered = deterministicSort(filtered, query.order || "desc");
  const page = Math.max(1, Number(query.page || 1));
  const limit = Math.min(100, Math.max(1, Number(query.limit || 25)));
  const total = ordered.length;
  const items = ordered.slice((page - 1) * limit, page * limit);

  return {
    items,
    pagination: {
      page,
      limit,
      total,
      total_pages: Math.max(1, Math.ceil(total / limit)),
    },
  };
}
