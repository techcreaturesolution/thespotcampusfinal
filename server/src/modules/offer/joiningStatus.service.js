import mongoose from "mongoose";
import tbl_offer from "./offer.model.js";
import tbl_joining_status, { tbl_joining_status_history } from "./joiningStatus.model.js";
import tbl_placement_record from "./placementRecord.model.js";
import { createPlacementRecordFromOffer } from "./placementRecord.service.js";
import { authorizeOfferActor } from "./offer.service.js";
import { toObjectId, writeAptitudeAudit } from "../exam/aptitude.service.js";
import { recordRoundHistoryEvent } from "../interview/roundHistory.service.js";
import { dispatchApplicationNotification } from "../notifications/notification.service.js";
import {
  JOINING_HISTORY_EVENTS,
  JOINING_MODE,
  JOINING_STATUS,
  NON_JOINING_REASONS,
  OFFER_STATUS,
  ROUND_HISTORY_EVENT_SOURCE,
  ROUND_HISTORY_VISIBILITY,
} from "../../utils/constants.js";

const ALLOWED_JOINING_TRANSITIONS = Object.freeze({
  [JOINING_STATUS.NOT_STARTED]: [
    JOINING_STATUS.NOT_STARTED,
    JOINING_STATUS.EXPECTED,
    JOINING_STATUS.JOINED,
    JOINING_STATUS.NOT_JOINED,
    JOINING_STATUS.DEFERRED,
    JOINING_STATUS.CANCELLED,
  ],
  [JOINING_STATUS.EXPECTED]: [
    JOINING_STATUS.EXPECTED,
    JOINING_STATUS.DEFERRED,
    JOINING_STATUS.JOINED,
    JOINING_STATUS.NOT_JOINED,
    JOINING_STATUS.CANCELLED,
  ],
  [JOINING_STATUS.DEFERRED]: [
    JOINING_STATUS.DEFERRED,
    JOINING_STATUS.EXPECTED,
    JOINING_STATUS.JOINED,
    JOINING_STATUS.NOT_JOINED,
    JOINING_STATUS.CANCELLED,
  ],
  [JOINING_STATUS.JOINED]: [JOINING_STATUS.JOINED],
  [JOINING_STATUS.NOT_JOINED]: [JOINING_STATUS.NOT_JOINED],
  [JOINING_STATUS.CANCELLED]: [JOINING_STATUS.CANCELLED],
});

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

function startOfUtcDay(date) {
  const d = new Date(date);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}

function parseOptionalDate(raw, fieldName, { notBefore = null } = {}) {
  if (raw === undefined || raw === null || raw === "") return null;
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) {
    throw httpError(400, `Invalid date format for ${fieldName}`);
  }
  if (notBefore && startOfUtcDay(parsed) < startOfUtcDay(notBefore)) {
    throw httpError(
      400,
      `${fieldName} cannot precede the offer acceptance date`,
      "INVALID_DATE_ORDER",
    );
  }
  return parsed;
}

function normalizeJoiningMode(rawMode, fallback = JOINING_MODE.ONSITE) {
  if (!rawMode) return fallback;
  const upper = String(rawMode).trim().toUpperCase();
  if (!Object.values(JOINING_MODE).includes(upper)) {
    throw httpError(400, `Invalid joining_mode: ${rawMode}`);
  }
  return upper;
}

function normalizeNonJoiningReason(payload = {}) {
  const reason = String(payload.non_joining_reason || payload.reason || "").trim();
  const detail = String(payload.reason_detail || payload.remarks || "").trim();
  if (!reason) {
    throw httpError(400, "A non_joining_reason is required when marking NOT_JOINED");
  }
  const upper = reason.toUpperCase();
  if (NON_JOINING_REASONS.includes(upper)) {
    return detail ? `${upper}: ${detail}` : upper;
  }
  if (reason.length < 5) {
    throw httpError(400, "non_joining_reason must be at least 5 characters");
  }
  return reason;
}

async function loadAndAuthorizeOffer(
  offerId,
  actor,
  { allowStudentRead = false, requireAccepted = true } = {},
) {
  if (!actor || !actor.userId) {
    throw httpError(401, "Authentication required");
  }
  const validOfferId = toObjectId(offerId, "offer_id");
  const offer = await tbl_offer.findById(validOfferId);
  if (!offer) {
    throw httpError(404, "Offer not found");
  }

  if (actor.role === "Student") {
    if (!allowStudentRead) {
      throw httpError(403, "Students cannot perform administrative joining updates");
    }
    if (String(offer.student_id) !== String(actor.userId)) {
      throw httpError(403, "Access denied to another student's joining status");
    }
  } else {
    await authorizeOfferActor(actor, {
      instituteId: offer.institute_id,
      companyId: offer.company_id,
    });
  }

  if (
    !offer.institute_id ||
    !offer.student_id ||
    !offer.company_id ||
    !offer.job_id ||
    !offer.application_id
  ) {
    throw httpError(409, "Offer is missing required authoritative relationships");
  }

  if (requireAccepted && offer.status !== OFFER_STATUS.ACCEPTED) {
    throw httpError(
      409,
      `Joining lifecycle requires an ACCEPTED offer (current status: ${offer.status})`,
      "OFFER_NOT_ACCEPTED",
    );
  }

  return offer;
}

async function appendJoiningHistory({
  joiningRecord,
  eventType,
  previousStatus = "",
  newStatus = "",
  reason = "",
  actor,
  metadata = {},
}) {
  return await tbl_joining_status_history.create({
    joining_status_id: joiningRecord._id,
    institute_id: joiningRecord.institute_id,
    offer_id: joiningRecord.offer_id,
    student_id: joiningRecord.student_id,
    event_type: eventType,
    previous_status: previousStatus,
    new_status: newStatus,
    reason,
    actor_id: actor.userId,
    actor_role: actor.role,
    metadata,
    timestamp: new Date(),
  });
}

async function emitJoiningEffects({
  offer,
  joiningRecord,
  eventType,
  previousStatus,
  newStatus,
  reason = "",
  actor,
  title,
  message,
  idempotencySuffix,
  metadata = {},
}) {
  await appendJoiningHistory({
    joiningRecord,
    eventType,
    previousStatus,
    newStatus,
    reason,
    actor,
    metadata,
  });

  await writeAptitudeAudit({
    actor,
    targetId: joiningRecord._id,
    targetModel: "tbl_joining_status",
    instituteId: offer.institute_id,
    companyId: offer.company_id,
    action: eventType,
    changedFields: ["status", "expected_joining_date", "joining_date", "verified", "remarks"],
    metadata: {
      offer_id: String(offer._id),
      offer_number: offer.offer_number,
      previous_status: previousStatus,
      new_status: newStatus,
      reason,
      ...metadata,
    },
  });

  await recordRoundHistoryEvent({
    institute_id: offer.institute_id,
    application_id: offer.application_id,
    student_id: offer.student_id,
    placement_drive_id: offer.placement_drive_id,
    job_id: offer.job_id,
    event_type: eventType,
    event_status: newStatus,
    title,
    summary: message,
    actor_id: actor.userId,
    actor_role: actor.role,
    event_source: ROUND_HISTORY_EVENT_SOURCE.OFFER,
    source_entity: "tbl_joining_status",
    source_entity_id: joiningRecord._id,
    visibility: ROUND_HISTORY_VISIBILITY.CANDIDATE,
  });

  await dispatchApplicationNotification({
    instituteId: offer.institute_id,
    applicationId: offer.application_id,
    driveId: offer.placement_drive_id,
    eventType,
    recipients: [{ userId: offer.student_id, role: "Student" }],
    context: {
      title,
      message,
      link: "/dashboard/student/joining",
    },
    idempotencySuffix: idempotencySuffix || `${joiningRecord._id}_${eventType}_${Date.now()}`,
  }).catch(() => {});
}

export async function createJoiningStatus(offerId, payload = {}, actor = {}) {
  const offer = await loadAndAuthorizeOffer(offerId, actor, {
    allowStudentRead: false,
    requireAccepted: true,
  });

  const existing = await tbl_joining_status.findOne({ offer_id: offer._id });
  if (existing) {
    throw httpError(
      409,
      "Joining status record already exists for this offer",
      "DUPLICATE_JOINING_STATUS",
    );
  }

  const acceptanceAnchor = offer.responded_at || offer.createdAt || new Date();
  const expectedJoiningDate = parseOptionalDate(
    payload.expected_joining_date || offer.joining_date,
    "expected_joining_date",
    { notBefore: acceptanceAnchor },
  );
  const actualJoiningDate = parseOptionalDate(payload.joining_date, "joining_date", {
    notBefore: acceptanceAnchor,
  });

  let initialStatus = payload.status
    ? String(payload.status).trim().toUpperCase()
    : expectedJoiningDate
      ? JOINING_STATUS.EXPECTED
      : JOINING_STATUS.NOT_STARTED;

  if (!Object.values(JOINING_STATUS).includes(initialStatus)) {
    throw httpError(400, `Invalid joining status: ${initialStatus}`);
  }
  if (initialStatus === JOINING_STATUS.JOINED && !actualJoiningDate) {
    throw httpError(400, "joining_date is required when creating with JOINED status");
  }

  const joiningMode = normalizeJoiningMode(
    payload.joining_mode || offer.work_mode,
    JOINING_MODE.ONSITE,
  );
  const joiningLocation = String(
    payload.joining_location || offer.joining_location || offer.location || "",
  ).trim();

  let created;
  try {
    created = await tbl_joining_status.create({
      institute_id: offer.institute_id,
      offer_id: offer._id,
      student_id: offer.student_id,
      company_id: offer.company_id,
      job_id: offer.job_id,
      placement_drive_id: offer.placement_drive_id || null,
      application_id: offer.application_id,
      status: initialStatus,
      expected_joining_date: expectedJoiningDate,
      original_expected_joining_date: expectedJoiningDate,
      joining_date: actualJoiningDate,
      joining_location: joiningLocation,
      joining_mode: joiningMode,
      verified: false,
      remarks: String(payload.remarks || "").trim(),
      non_joining_reason:
        initialStatus === JOINING_STATUS.NOT_JOINED ? normalizeNonJoiningReason(payload) : "",
      created_by: actor.userId,
      updated_by: actor.userId,
      version: 1,
    });
  } catch (err) {
    if (err?.code === 11000) {
      throw httpError(
        409,
        "Joining status record already exists for this offer",
        "DUPLICATE_JOINING_STATUS",
      );
    }
    throw err;
  }

  await emitJoiningEffects({
    offer,
    joiningRecord: created,
    eventType: JOINING_HISTORY_EVENTS.CREATED,
    previousStatus: "",
    newStatus: initialStatus,
    reason: String(payload.remarks || "").trim(),
    actor,
    title: `Joining Tracking Started (${offer.offer_number})`,
    message: expectedJoiningDate
      ? `Expected joining date set to ${expectedJoiningDate.toISOString().slice(0, 10)}.`
      : `Joining status initialized as ${initialStatus}.`,
    idempotencySuffix: `${created._id}_created`,
    metadata: {
      expected_joining_date: expectedJoiningDate,
      joining_location: joiningLocation,
      joining_mode: joiningMode,
    },
  });

  return created;
}

export async function updateJoiningStatus(offerId, payload = {}, actor = {}) {
  const offer = await loadAndAuthorizeOffer(offerId, actor, {
    allowStudentRead: false,
    requireAccepted: true,
  });

  const current = await tbl_joining_status.findOne({ offer_id: offer._id });
  if (!current) {
    throw httpError(404, "Joining status record not found for this offer");
  }

  const idempotencyKey = payload.idempotency_key
    ? String(payload.idempotency_key).trim()
    : undefined;
  if (idempotencyKey && current.last_idempotency_key === idempotencyKey) {
    return { joining_status: current, idempotent_replay: true };
  }

  if (
    payload.expected_version !== undefined &&
    Number(payload.expected_version) !== Number(current.version || 1)
  ) {
    throw httpError(
      409,
      "Concurrent modification detected on joining status",
      "CONCURRENT_JOINING_CONFLICT",
    );
  }

  const previousStatus = current.status;
  const targetStatus = payload.status
    ? String(payload.status).trim().toUpperCase()
    : previousStatus;

  if (!Object.values(JOINING_STATUS).includes(targetStatus)) {
    throw httpError(400, `Invalid joining status: ${targetStatus}`);
  }

  const allowedTargets = ALLOWED_JOINING_TRANSITIONS[previousStatus] || [];
  if (!allowedTargets.includes(targetStatus)) {
    throw httpError(
      409,
      `Invalid joining status transition from ${previousStatus} to ${targetStatus}`,
      "INVALID_JOINING_TRANSITION",
    );
  }

  const acceptanceAnchor = offer.responded_at || offer.createdAt || new Date();
  const nextExpectedDate =
    payload.expected_joining_date !== undefined
      ? parseOptionalDate(payload.expected_joining_date, "expected_joining_date", {
          notBefore: acceptanceAnchor,
        })
      : current.expected_joining_date;

  const nextJoiningDate =
    payload.joining_date !== undefined
      ? parseOptionalDate(payload.joining_date, "joining_date", {
          notBefore: acceptanceAnchor,
        })
      : current.joining_date;

  const nextEffectiveDate =
    payload.effective_date !== undefined
      ? parseOptionalDate(payload.effective_date, "effective_date")
      : current.effective_date;

  if (targetStatus === JOINING_STATUS.JOINED && !nextJoiningDate) {
    throw httpError(400, "joining_date is required when marking status as JOINED");
  }

  let defermentReason = current.deferment_reason || "";
  if (targetStatus === JOINING_STATUS.DEFERRED) {
    defermentReason = String(payload.deferment_reason || payload.reason || "").trim();
    if (defermentReason.length < 5) {
      throw httpError(400, "A deferment_reason of at least 5 characters is required");
    }
    if (!nextExpectedDate) {
      throw httpError(
        400,
        "A revised expected_joining_date is required when deferring joining",
      );
    }
  }

  let nonJoiningReason = current.non_joining_reason || "";
  if (targetStatus === JOINING_STATUS.NOT_JOINED) {
    nonJoiningReason = normalizeNonJoiningReason(payload);
  }

  const remarks =
    payload.remarks !== undefined ? String(payload.remarks).trim() : current.remarks;
  const joiningLocation =
    payload.joining_location !== undefined
      ? String(payload.joining_location).trim()
      : current.joining_location;
  const joiningMode =
    payload.joining_mode !== undefined
      ? normalizeJoiningMode(payload.joining_mode, current.joining_mode)
      : current.joining_mode;

  const originalExpectedDate =
    current.original_expected_joining_date || current.expected_joining_date || nextExpectedDate;

  const updateFields = {
    status: targetStatus,
    expected_joining_date: nextExpectedDate,
    original_expected_joining_date: originalExpectedDate,
    joining_date: nextJoiningDate,
    effective_date: nextEffectiveDate,
    joining_location: joiningLocation,
    joining_mode: joiningMode,
    remarks,
    deferment_reason: defermentReason,
    non_joining_reason: nonJoiningReason,
    updated_by: actor.userId,
    ...(idempotencyKey ? { last_idempotency_key: idempotencyKey } : {}),
  };

  let updated;
  const hasAtomicUpdate =
    mongoose.connection.readyState === 1 ||
    tbl_joining_status.findOneAndUpdate !== mongoose.Model.findOneAndUpdate;

  if (hasAtomicUpdate) {
    updated = await tbl_joining_status.findOneAndUpdate(
      {
        _id: current._id,
        status: previousStatus,
        version: current.version || 1,
      },
      {
        $set: updateFields,
        $inc: { version: 1 },
      },
      { new: true },
    );
    if (!updated) {
      throw httpError(
        409,
        "Concurrent joining status update conflict",
        "CONCURRENT_JOINING_CONFLICT",
      );
    }
  } else {
    Object.assign(current, updateFields);
    current.version = Number(current.version || 1) + 1;
    updated = typeof current.save === "function" ? await current.save() : current;
  }

  let eventType = JOINING_HISTORY_EVENTS.REMARKS_UPDATED;
  let title = `Joining Updated (${offer.offer_number})`;
  let message = `Joining status updated (${targetStatus}).`;

  if (targetStatus === JOINING_STATUS.JOINED && previousStatus !== JOINING_STATUS.JOINED) {
    eventType = JOINING_HISTORY_EVENTS.MARKED_JOINED;
    title = `Candidate Joined (${offer.offer_number})`;
    message = `Marked as JOINED on ${nextJoiningDate.toISOString().slice(0, 10)}.`;
  } else if (
    targetStatus === JOINING_STATUS.NOT_JOINED &&
    previousStatus !== JOINING_STATUS.NOT_JOINED
  ) {
    eventType = JOINING_HISTORY_EVENTS.MARKED_NOT_JOINED;
    title = `Candidate Did Not Join (${offer.offer_number})`;
    message = `Marked as NOT_JOINED (${nonJoiningReason}).`;
  } else if (targetStatus === JOINING_STATUS.DEFERRED) {
    eventType = JOINING_HISTORY_EVENTS.DEFERRED;
    title = `Joining Deferred (${offer.offer_number})`;
    message = `Joining deferred to ${nextExpectedDate.toISOString().slice(0, 10)}: ${defermentReason}`;
  } else if (
    targetStatus === JOINING_STATUS.CANCELLED &&
    previousStatus !== JOINING_STATUS.CANCELLED
  ) {
    eventType = JOINING_HISTORY_EVENTS.CANCELLED;
    title = `Joining Cancelled (${offer.offer_number})`;
    message = remarks || "Joining lifecycle cancelled.";
  } else if (
    payload.expected_joining_date !== undefined &&
    String(nextExpectedDate) !== String(current.expected_joining_date)
  ) {
    eventType = current.expected_joining_date
      ? JOINING_HISTORY_EVENTS.DATE_UPDATED
      : JOINING_HISTORY_EVENTS.EXPECTED_DATE_SET;
    title = `Expected Joining Date Updated (${offer.offer_number})`;
    message = `Expected joining date set to ${nextExpectedDate.toISOString().slice(0, 10)}.`;
  }

  await emitJoiningEffects({
    offer,
    joiningRecord: updated,
    eventType,
    previousStatus,
    newStatus: targetStatus,
    reason: defermentReason || nonJoiningReason || remarks,
    actor,
    title,
    message,
    idempotencySuffix: idempotencyKey || `${updated._id}_v${updated.version}`,
    metadata: {
      previous_expected_date: current.expected_joining_date,
      expected_joining_date: nextExpectedDate,
      joining_date: nextJoiningDate,
    },
  });

  if (
    targetStatus === JOINING_STATUS.JOINED &&
    (mongoose.connection.readyState === 1 ||
      tbl_placement_record.create !== mongoose.Model.create)
  ) {
    await createPlacementRecordFromOffer(offer._id, {}, actor, {
      autoTriggered: true,
    }).catch(() => {});
  }

  return { joining_status: updated, idempotent_replay: false };
}

export async function verifyJoiningStatus(offerId, payload = {}, actor = {}) {
  if (!actor || !actor.userId) {
    throw httpError(401, "Authentication required");
  }
  if (!["Admin", "TPO"].includes(actor.role)) {
    throw httpError(403, "Only Admin or TPO can verify joining status");
  }

  const offer = await loadAndAuthorizeOffer(offerId, actor, {
    allowStudentRead: false,
    requireAccepted: true,
  });

  const current = await tbl_joining_status.findOne({ offer_id: offer._id });
  if (!current) {
    throw httpError(404, "Joining status record not found");
  }

  const shouldVerify = payload.verified !== undefined ? Boolean(payload.verified) : true;
  if (shouldVerify && current.status !== JOINING_STATUS.JOINED) {
    throw httpError(
      409,
      `Only JOINED records can be officially verified (current status: ${current.status})`,
      "JOINING_NOT_JOINED_FOR_VERIFICATION",
    );
  }

  const reason = String(payload.reason || payload.remarks || "").trim();
  if (!shouldVerify && reason.length < 5) {
    throw httpError(400, "A reason of at least 5 characters is required to revoke verification");
  }

  const now = new Date();
  const updateFields = {
    verified: shouldVerify,
    verified_by: shouldVerify ? actor.userId : null,
    verified_at: shouldVerify ? now : null,
    updated_by: actor.userId,
    ...(reason ? { remarks: reason } : {}),
  };

  let updated;
  const hasAtomicUpdate =
    mongoose.connection.readyState === 1 ||
    tbl_joining_status.findOneAndUpdate !== mongoose.Model.findOneAndUpdate;

  if (hasAtomicUpdate) {
    updated = await tbl_joining_status.findOneAndUpdate(
      { _id: current._id, version: current.version || 1 },
      { $set: updateFields, $inc: { version: 1 } },
      { new: true },
    );
    if (!updated) {
      throw httpError(409, "Concurrent joining verification conflict", "CONCURRENT_JOINING_CONFLICT");
    }
  } else {
    Object.assign(current, updateFields);
    current.version = Number(current.version || 1) + 1;
    updated = typeof current.save === "function" ? await current.save() : current;
  }

  const eventType = shouldVerify
    ? JOINING_HISTORY_EVENTS.VERIFIED
    : JOINING_HISTORY_EVENTS.VERIFICATION_REVOKED;

  await emitJoiningEffects({
    offer,
    joiningRecord: updated,
    eventType,
    previousStatus: current.status,
    newStatus: updated.status,
    reason,
    actor,
    title: shouldVerify
      ? `Joining Verified (${offer.offer_number})`
      : `Joining Verification Revoked (${offer.offer_number})`,
    message: shouldVerify
      ? `Institute verified your joining for ${offer.company_name || "company"}.`
      : `Joining verification revoked: ${reason}`,
    idempotencySuffix: `${updated._id}_${eventType}_v${updated.version}`,
    metadata: { verified: shouldVerify },
  });

  return updated;
}

export async function reportStudentJoining(offerId, payload = {}, actor = {}) {
  if (!actor || !actor.userId) {
    throw httpError(401, "Authentication required");
  }
  if (actor.role !== "Student") {
    throw httpError(403, "Only the candidate student can submit a joining report");
  }

  const offer = await loadAndAuthorizeOffer(offerId, actor, {
    allowStudentRead: true,
    requireAccepted: true,
  });

  const now = new Date();
  const note = String(payload.note || payload.remarks || "").trim();
  const existing = await tbl_joining_status.findOne({ offer_id: offer._id });

  let record;
  if (!existing) {
    record = await tbl_joining_status.create({
      institute_id: offer.institute_id,
      offer_id: offer._id,
      student_id: offer.student_id,
      company_id: offer.company_id,
      job_id: offer.job_id,
      placement_drive_id: offer.placement_drive_id || null,
      application_id: offer.application_id,
      status: JOINING_STATUS.EXPECTED,
      expected_joining_date: offer.joining_date || null,
      original_expected_joining_date: offer.joining_date || null,
      verified: false,
      student_reported_joined: true,
      student_reported_at: now,
      student_report_note: note,
      created_by: actor.userId,
      updated_by: actor.userId,
      version: 1,
    });
  } else {
    if ([JOINING_STATUS.NOT_JOINED, JOINING_STATUS.CANCELLED].includes(existing.status)) {
      throw httpError(409, `Cannot report joining when status is ${existing.status}`);
    }
    const updateFields = {
      student_reported_joined: true,
      student_reported_at: now,
      student_report_note: note,
      updated_by: actor.userId,
    };
    const hasAtomicUpdate =
      mongoose.connection.readyState === 1 ||
      tbl_joining_status.findOneAndUpdate !== mongoose.Model.findOneAndUpdate;
    if (hasAtomicUpdate) {
      record = await tbl_joining_status.findOneAndUpdate(
        { _id: existing._id },
        { $set: updateFields, $inc: { version: 1 } },
        { new: true },
      );
    } else {
      Object.assign(existing, updateFields);
      existing.version = Number(existing.version || 1) + 1;
      record = typeof existing.save === "function" ? await existing.save() : existing;
    }
  }

  await emitJoiningEffects({
    offer,
    joiningRecord: record,
    eventType: JOINING_HISTORY_EVENTS.STUDENT_REPORTED,
    previousStatus: existing?.status || "",
    newStatus: record.status,
    reason: note,
    actor,
    title: `Student Reported Joining (${offer.offer_number})`,
    message: note || "Student reported joining; awaiting TPO/institute verification.",
    idempotencySuffix: `${record._id}_student_report_v${record.version}`,
    metadata: { student_reported_joined: true, verified: Boolean(record.verified) },
  });

  return record;
}

export async function getJoiningStatusByOffer(offerId, actor = {}) {
  const offer = await loadAndAuthorizeOffer(offerId, actor, {
    allowStudentRead: true,
    requireAccepted: false,
  });

  const joiningStatus = await tbl_joining_status.findOne({ offer_id: offer._id });
  return {
    offer_id: String(offer._id),
    offer_number: offer.offer_number,
    offer_status: offer.status,
    joining_eligible: offer.status === OFFER_STATUS.ACCEPTED,
    joining_status: joiningStatus || null,
  };
}

export async function getJoiningStatusHistory(offerId, actor = {}) {
  const offer = await loadAndAuthorizeOffer(offerId, actor, {
    allowStudentRead: true,
    requireAccepted: false,
  });

  const events = await resolveQuery(tbl_joining_status_history.find({ offer_id: offer._id }));
  const sorted = [...events].sort(
    (a, b) => new Date(a.timestamp || a.createdAt || 0) - new Date(b.timestamp || b.createdAt || 0),
  );
  return {
    offer_id: String(offer._id),
    offer_number: offer.offer_number,
    items: sorted,
  };
}

export function summarizeJoiningReporting(offers = [], joiningRecords = []) {
  const joiningByOffer = new Map(joiningRecords.map((j) => [String(j.offer_id), j]));
  const summary = {
    total_offers: offers.length,
    offers_accepted: 0,
    offers_pending: 0,
    not_started: 0,
    expected: 0,
    deferred: 0,
    joined: 0,
    not_joined: 0,
    cancelled: 0,
    verified_joined: 0,
    unverified_joined: 0,
  };

  for (const offer of offers) {
    if (offer.status === OFFER_STATUS.ACCEPTED) {
      summary.offers_accepted += 1;
      const j = joiningByOffer.get(String(offer._id));
      const jStatus = j?.status || JOINING_STATUS.NOT_STARTED;
      if (jStatus === JOINING_STATUS.EXPECTED) summary.expected += 1;
      else if (jStatus === JOINING_STATUS.DEFERRED) summary.deferred += 1;
      else if (jStatus === JOINING_STATUS.JOINED) {
        summary.joined += 1;
        if (j?.verified) summary.verified_joined += 1;
        else summary.unverified_joined += 1;
      } else if (jStatus === JOINING_STATUS.NOT_JOINED) summary.not_joined += 1;
      else if (jStatus === JOINING_STATUS.CANCELLED) summary.cancelled += 1;
      else summary.not_started += 1;
    } else if (offer.status === OFFER_STATUS.SENT) {
      summary.offers_pending += 1;
    }
  }

  return summary;
}

export async function listJoiningStatusesDashboard(query = {}, actor = {}) {
  const scope = await authorizeOfferActor(actor, {
    instituteId: query.institute_id || query.instituteId,
    companyId: query.company_id || query.companyId,
  });

  const offerFilter = {};
  if (scope.scopeType === "INSTITUTE") offerFilter.institute_id = scope.instituteId;
  else if (scope.scopeType === "COMPANY") offerFilter.company_id = scope.companyId;
  else {
    if (query.institute_id) offerFilter.institute_id = toObjectId(query.institute_id, "institute_id");
    if (query.company_id) offerFilter.company_id = toObjectId(query.company_id, "company_id");
  }
  if (query.student_id) offerFilter.student_id = toObjectId(query.student_id, "student_id");
  if (query.job_id) offerFilter.job_id = toObjectId(query.job_id, "job_id");
  if (query.placement_drive_id) {
    offerFilter.placement_drive_id = toObjectId(query.placement_drive_id, "placement_drive_id");
  }

  const offers = await resolveQuery(tbl_offer.find(offerFilter));
  const acceptedOffers = offers.filter((o) => o.status === OFFER_STATUS.ACCEPTED);

  const joiningFilter = { ...offerFilter };
  const joiningRecords = await resolveQuery(tbl_joining_status.find(joiningFilter));
  const joiningByOffer = new Map(joiningRecords.map((j) => [String(j.offer_id), j]));

  const summary = summarizeJoiningReporting(offers, joiningRecords);

  let rows = acceptedOffers.map((offer) => {
    const joining = joiningByOffer.get(String(offer._id)) || null;
    return {
      offer_id: String(offer._id),
      offer_number: offer.offer_number,
      student_id: String(offer.student_id),
      student_name: offer?.offer_snapshot?.candidate_name || "",
      student_email: offer?.offer_snapshot?.candidate_email || "",
      company_id: String(offer.company_id),
      company_name: offer.company_name || offer?.offer_snapshot?.company_name || "",
      job_id: String(offer.job_id),
      job_title: offer.job_title || offer?.offer_snapshot?.job_title || "",
      placement_drive_id: offer.placement_drive_id ? String(offer.placement_drive_id) : null,
      offer_accepted_at: offer.responded_at || null,
      joining_status_id: joining?._id ? String(joining._id) : null,
      status: joining?.status || JOINING_STATUS.NOT_STARTED,
      expected_joining_date: joining?.expected_joining_date || offer.joining_date || null,
      joining_date: joining?.joining_date || null,
      joining_location: joining?.joining_location || offer.joining_location || offer.location || "",
      joining_mode: joining?.joining_mode || offer.work_mode || JOINING_MODE.ONSITE,
      verified: Boolean(joining?.verified),
      verified_at: joining?.verified_at || null,
      student_reported_joined: Boolean(joining?.student_reported_joined),
      remarks: joining?.remarks || "",
      non_joining_reason: joining?.non_joining_reason || "",
      deferment_reason: joining?.deferment_reason || "",
      version: joining?.version || 1,
    };
  });

  if (query.status) {
    const target = String(query.status).trim().toUpperCase();
    rows = rows.filter((r) => r.status === target);
  }
  if (query.verified !== undefined && query.verified !== "") {
    const wantVerified = String(query.verified) === "true";
    rows = rows.filter((r) => r.verified === wantVerified);
  }
  if (query.search) {
    const needle = String(query.search).trim().toLowerCase();
    rows = rows.filter((r) =>
      `${r.offer_number} ${r.student_name} ${r.company_name} ${r.job_title}`
        .toLowerCase()
        .includes(needle),
    );
  }
  if (query.joining_date_from) {
    const from = new Date(query.joining_date_from).getTime();
    rows = rows.filter((r) => r.joining_date && new Date(r.joining_date).getTime() >= from);
  }
  if (query.joining_date_to) {
    const to = new Date(query.joining_date_to).getTime();
    rows = rows.filter((r) => r.joining_date && new Date(r.joining_date).getTime() <= to);
  }

  const page = Math.max(1, Number(query.page || 1));
  const limit = Math.min(100, Math.max(1, Number(query.limit || 20)));
  const total = rows.length;
  const items = rows.slice((page - 1) * limit, page * limit);

  return {
    summary,
    items,
    pagination: {
      page,
      limit,
      total,
      total_pages: Math.max(1, Math.ceil(total / limit)),
    },
  };
}

export async function getStudentJoiningOverview(actor = {}) {
  if (!actor || !actor.userId) {
    throw httpError(401, "Authentication required");
  }
  if (actor.role !== "Student") {
    throw httpError(403, "Only students can access their joining overview");
  }
  const studentId = toObjectId(actor.userId, "student_id");
  const offers = await resolveQuery(tbl_offer.find({ student_id: studentId }));
  const joiningRecords = await resolveQuery(tbl_joining_status.find({ student_id: studentId }));
  const joiningByOffer = new Map(joiningRecords.map((j) => [String(j.offer_id), j]));

  const items = offers.map((offer) => {
    const joining = joiningByOffer.get(String(offer._id)) || null;
    return {
      offer_id: String(offer._id),
      offer_number: offer.offer_number,
      company_name: offer.company_name || offer?.offer_snapshot?.company_name || "",
      job_title: offer.job_title || offer?.offer_snapshot?.job_title || "",
      offer_status: offer.status,
      offer_response_status: offer.response_status,
      joining_eligible: offer.status === OFFER_STATUS.ACCEPTED,
      joining_status: joining
        ? {
            _id: String(joining._id),
            status: joining.status,
            expected_joining_date: joining.expected_joining_date,
            joining_date: joining.joining_date,
            joining_location: joining.joining_location,
            joining_mode: joining.joining_mode,
            verified: Boolean(joining.verified),
            verified_at: joining.verified_at,
            student_reported_joined: Boolean(joining.student_reported_joined),
            student_reported_at: joining.student_reported_at,
            remarks: joining.remarks,
            deferment_reason: joining.deferment_reason,
            non_joining_reason: joining.non_joining_reason,
          }
        : null,
    };
  });

  return {
    summary: summarizeJoiningReporting(offers, joiningRecords),
    items,
  };
}
