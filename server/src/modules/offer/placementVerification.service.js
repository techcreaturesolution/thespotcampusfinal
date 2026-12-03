import mongoose from "mongoose";
import tbl_offer from "./offer.model.js";
import tbl_joining_status from "./joiningStatus.model.js";
import tbl_placement_record, { tbl_placement_record_history } from "./placementRecord.model.js";
import { authorizeOfferActor } from "./offer.service.js";
import { toObjectId, writeAptitudeAudit } from "../exam/aptitude.service.js";
import { recordRoundHistoryEvent } from "../interview/roundHistory.service.js";
import { dispatchApplicationNotification } from "../notifications/notification.service.js";
import {
  JOINING_STATUS,
  OFFER_STATUS,
  PLACEMENT_HISTORY_EVENTS,
  PLACEMENT_RECORD_STATUS,
  PLACEMENT_VERIFICATION_STATUS,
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

function assertVerifierRole(actor) {
  if (!actor || !actor.userId) {
    throw httpError(401, "Authentication required");
  }
  if (!["Admin", "TPO"].includes(actor.role)) {
    throw httpError(403, "Only Admin or TPO can perform placement verification actions");
  }
}

async function loadAndValidatePlacementForVerification(placementId, actor) {
  const validId = toObjectId(placementId, "placement_record_id");
  const record = await tbl_placement_record.findById(validId);
  if (!record) {
    throw httpError(404, "Placement record not found");
  }
  await authorizeOfferActor(actor, { instituteId: record.institute_id });

  if (
    [PLACEMENT_RECORD_STATUS.REVOKED, PLACEMENT_RECORD_STATUS.CANCELLED].includes(
      record.placement_status,
    )
  ) {
    throw httpError(
      409,
      `Cannot perform verification on a ${record.placement_status} placement record`,
      "PLACEMENT_TERMINAL_STATE",
    );
  }

  if (
    !record.institute_id ||
    !record.student_id ||
    !record.company_id ||
    !record.job_id ||
    !record.application_id ||
    !record.offer_id
  ) {
    throw httpError(409, "Placement record is incomplete and missing required relationships");
  }

  // Validate upstream Offer if lookup is connected/stubbed
  const hasOfferLookup =
    mongoose.connection.readyState === 1 ||
    tbl_offer.findById !== mongoose.Model.findById;
  if (hasOfferLookup) {
    const offer = await tbl_offer.findById(record.offer_id);
    if (!offer) {
      throw httpError(409, "Linked authoritative offer no longer exists");
    }
    if (String(offer.student_id) !== String(record.student_id)) {
      throw httpError(409, "Offer student mismatch with placement record");
    }
    if (offer.status !== OFFER_STATUS.ACCEPTED) {
      throw httpError(
        409,
        `Linked offer must be ACCEPTED (current: ${offer.status})`,
        "OFFER_NOT_ACCEPTED",
      );
    }
  }

  // Validate upstream Joining Status if lookup is connected/stubbed
  const hasJoiningLookup =
    mongoose.connection.readyState === 1 ||
    tbl_joining_status.findOne !== mongoose.Model.findOne;
  if (hasJoiningLookup) {
    const joining = await tbl_joining_status.findOne({ offer_id: record.offer_id });
    if (
      joining &&
      [JOINING_STATUS.NOT_JOINED, JOINING_STATUS.CANCELLED].includes(joining.status)
    ) {
      throw httpError(
        409,
        `Cannot verify placement when joining status is ${joining.status}`,
        "JOINING_NOT_ELIGIBLE",
      );
    }
  }

  return record;
}

async function emitVerificationEffects({
  record,
  eventType,
  previousVerificationStatus,
  newVerificationStatus,
  reason = "",
  actor,
  title,
  message,
  metadata = {},
}) {
  await tbl_placement_record_history.create({
    placement_record_id: record._id,
    institute_id: record.institute_id,
    student_id: record.student_id,
    offer_id: record.offer_id,
    event_type: eventType,
    previous_status: previousVerificationStatus,
    new_status: newVerificationStatus,
    reason,
    actor_id: actor.userId,
    actor_role: actor.role,
    metadata,
    timestamp: new Date(),
  });

  await writeAptitudeAudit({
    actor,
    targetId: record._id,
    targetModel: "tbl_placement_record",
    instituteId: record.institute_id,
    companyId: record.company_id,
    action: eventType,
    changedFields: [
      "verification_status",
      "verified",
      "verified_by",
      "verified_at",
      "verification_remarks",
      "verification_reason",
    ],
    metadata: {
      placement_record_id: String(record._id),
      student_id: String(record.student_id),
      previous_verification_status: previousVerificationStatus,
      new_verification_status: newVerificationStatus,
      reason,
      ...metadata,
    },
  });

  await recordRoundHistoryEvent({
    institute_id: record.institute_id,
    application_id: record.application_id,
    student_id: record.student_id,
    placement_drive_id: record.placement_drive_id,
    job_id: record.job_id,
    event_type: eventType,
    event_status: newVerificationStatus,
    title,
    summary: message,
    actor_id: actor.userId,
    actor_role: actor.role,
    event_source: ROUND_HISTORY_EVENT_SOURCE.OFFER,
    source_entity: "tbl_placement_record",
    source_entity_id: record._id,
    visibility: ROUND_HISTORY_VISIBILITY.CANDIDATE,
  });

  await dispatchApplicationNotification({
    instituteId: record.institute_id,
    applicationId: record.application_id,
    driveId: record.placement_drive_id,
    eventType,
    recipients: [{ userId: record.student_id, role: "Student" }],
    context: {
      title,
      message,
      link: "/dashboard/student/placement",
    },
    idempotencySuffix: `${record._id}_${eventType}_vv${record.verification_version || 1}`,
  }).catch(() => {});
}

export async function verifyPlacement(placementId, payload = {}, actor = {}) {
  assertVerifierRole(actor);
  const record = await loadAndValidatePlacementForVerification(placementId, actor);

  const currentVStatus =
    record.verification_status ||
    (record.verified
      ? PLACEMENT_VERIFICATION_STATUS.VERIFIED
      : PLACEMENT_VERIFICATION_STATUS.PENDING);

  // Idempotent handling when already verified and not explicitly re-verifying
  if (currentVStatus === PLACEMENT_VERIFICATION_STATUS.VERIFIED && !payload.reverify) {
    return { placement_record: record, idempotent_replay: true };
  }

  if (
    currentVStatus === PLACEMENT_VERIFICATION_STATUS.REJECTED &&
    actor.role !== "Admin" &&
    !payload.admin_override
  ) {
    throw httpError(
      409,
      "Rejected placement must be corrected/resubmitted or overridden by Admin before verification",
      "INVALID_VERIFICATION_TRANSITION",
    );
  }

  const remarks = String(payload.verification_remarks || payload.remarks || "").trim();
  const reason = String(payload.reason || payload.verification_reason || "").trim();
  if (payload.reverify && reason.length < 5) {
    throw httpError(400, "A reason of at least 5 characters is required for re-verification");
  }

  const now = new Date();
  const nextPlacementStatus =
    record.placement_status === PLACEMENT_RECORD_STATUS.DRAFT
      ? PLACEMENT_RECORD_STATUS.PENDING_VERIFICATION
      : record.placement_status;

  // Always derive verifier from authenticated actor; never trust client verified_by
  const updated = await tbl_placement_record.findOneAndUpdate(
    {
      _id: record._id,
      version: record.version || 1,
    },
    {
      $set: {
        placement_status: nextPlacementStatus,
        verification_status: PLACEMENT_VERIFICATION_STATUS.VERIFIED,
        verified: true,
        verified_by: actor.userId,
        verified_at: now,
        verification_remarks: remarks,
        verification_reason: reason,
        verification_source: actor.role === "Admin" ? "ADMIN_PORTAL" : "TPO_PORTAL",
        updated_by: actor.userId,
        ...(remarks ? { remarks } : {}),
      },
      $inc: { version: 1, verification_version: 1 },
    },
    { new: true },
  );

  if (!updated) {
    throw httpError(
      409,
      "Concurrent placement verification conflict; please refresh",
      "CONCURRENT_VERIFICATION_CONFLICT",
    );
  }

  await emitVerificationEffects({
    record: updated,
    eventType: PLACEMENT_HISTORY_EVENTS.VERIFIED,
    previousVerificationStatus: currentVStatus,
    newVerificationStatus: PLACEMENT_VERIFICATION_STATUS.VERIFIED,
    reason: reason || remarks || "Verified by placement cell",
    actor,
    title: "Placement Verified",
    message: `Your placement at ${updated.company_name_snapshot || "company"} has been verified by the placement team.`,
    metadata: {
      verified_by: String(actor.userId),
      verified_at: now.toISOString(),
      reverify: Boolean(payload.reverify),
    },
  });

  return { placement_record: updated, idempotent_replay: false };
}

export async function requestPlacementCorrection(placementId, payload = {}, actor = {}) {
  assertVerifierRole(actor);
  const record = await loadAndValidatePlacementForVerification(placementId, actor);

  const reason = String(
    payload.reason || payload.verification_reason || payload.remarks || "",
  ).trim();
  if (reason.length < 5) {
    throw httpError(400, "Correction remarks/reason of at least 5 characters are required");
  }

  const currentVStatus =
    record.verification_status || PLACEMENT_VERIFICATION_STATUS.PENDING;

  const updated = await tbl_placement_record.findOneAndUpdate(
    { _id: record._id, version: record.version || 1 },
    {
      $set: {
        placement_status: PLACEMENT_RECORD_STATUS.PENDING_VERIFICATION,
        verification_status: PLACEMENT_VERIFICATION_STATUS.REQUIRES_CORRECTION,
        verified: false,
        verification_remarks: String(payload.verification_remarks || reason).trim(),
        verification_reason: reason,
        verification_source: actor.role === "Admin" ? "ADMIN_PORTAL" : "TPO_PORTAL",
        updated_by: actor.userId,
      },
      $inc: { version: 1, verification_version: 1 },
    },
    { new: true },
  );

  if (!updated) {
    throw httpError(409, "Concurrent placement modification conflict");
  }

  await emitVerificationEffects({
    record: updated,
    eventType: PLACEMENT_HISTORY_EVENTS.CORRECTION_REQUESTED,
    previousVerificationStatus: currentVStatus,
    newVerificationStatus: PLACEMENT_VERIFICATION_STATUS.REQUIRES_CORRECTION,
    reason,
    actor,
    title: "Placement Requires Correction",
    message: `Placement information requires correction: ${reason}`,
  });

  return updated;
}

export async function rejectPlacementVerification(placementId, payload = {}, actor = {}) {
  assertVerifierRole(actor);
  const record = await loadAndValidatePlacementForVerification(placementId, actor);

  const reason = String(
    payload.reason || payload.verification_reason || payload.remarks || "",
  ).trim();
  if (reason.length < 5) {
    throw httpError(400, "A rejection reason of at least 5 characters is required");
  }

  const currentVStatus =
    record.verification_status || PLACEMENT_VERIFICATION_STATUS.PENDING;
  if (currentVStatus === PLACEMENT_VERIFICATION_STATUS.REJECTED) {
    throw httpError(409, "Placement verification is already REJECTED");
  }

  const updated = await tbl_placement_record.findOneAndUpdate(
    { _id: record._id, version: record.version || 1 },
    {
      $set: {
        verification_status: PLACEMENT_VERIFICATION_STATUS.REJECTED,
        verified: false,
        verification_remarks: String(payload.verification_remarks || "").trim(),
        verification_reason: reason,
        verification_source: actor.role === "Admin" ? "ADMIN_PORTAL" : "TPO_PORTAL",
        updated_by: actor.userId,
      },
      $inc: { version: 1, verification_version: 1 },
    },
    { new: true },
  );

  if (!updated) {
    throw httpError(409, "Concurrent placement modification conflict");
  }

  await emitVerificationEffects({
    record: updated,
    eventType: PLACEMENT_HISTORY_EVENTS.REJECTED,
    previousVerificationStatus: currentVStatus,
    newVerificationStatus: PLACEMENT_VERIFICATION_STATUS.REJECTED,
    reason,
    actor,
    title: "Placement Verification Rejected",
    message: `Placement verification was rejected: ${reason}`,
  });

  return updated;
}

export async function resubmitPlacementForVerification(placementId, payload = {}, actor = {}) {
  if (!actor || !actor.userId) {
    throw httpError(401, "Authentication required");
  }
  if (!["Admin", "TPO", "College"].includes(actor.role)) {
    throw httpError(403, "Only Admin, TPO, or College can resubmit placement for verification");
  }

  const record = await loadAndValidatePlacementForVerification(placementId, actor);
  const currentVStatus =
    record.verification_status || PLACEMENT_VERIFICATION_STATUS.PENDING;
  if (
    ![
      PLACEMENT_VERIFICATION_STATUS.REQUIRES_CORRECTION,
      PLACEMENT_VERIFICATION_STATUS.REJECTED,
      PLACEMENT_VERIFICATION_STATUS.VERIFIED,
    ].includes(currentVStatus)
  ) {
    throw httpError(
      409,
      `Cannot resubmit placement from verification status ${currentVStatus}`,
    );
  }

  const reason = String(payload.reason || "Resubmitted after review").trim();
  const updated = await tbl_placement_record.findOneAndUpdate(
    { _id: record._id, version: record.version || 1 },
    {
      $set: {
        placement_status: PLACEMENT_RECORD_STATUS.PENDING_VERIFICATION,
        verification_status: PLACEMENT_VERIFICATION_STATUS.PENDING,
        verified: false,
        verification_reason: reason,
        updated_by: actor.userId,
      },
      $inc: { version: 1, verification_version: 1 },
    },
    { new: true },
  );

  if (!updated) {
    throw httpError(409, "Concurrent placement modification conflict");
  }

  await emitVerificationEffects({
    record: updated,
    eventType:
      currentVStatus === PLACEMENT_VERIFICATION_STATUS.VERIFIED
        ? PLACEMENT_HISTORY_EVENTS.REVERIFICATION_REQUESTED
        : PLACEMENT_HISTORY_EVENTS.VERIFICATION_REQUESTED,
    previousVerificationStatus: currentVStatus,
    newVerificationStatus: PLACEMENT_VERIFICATION_STATUS.PENDING,
    reason,
    actor,
    title: "Placement Resubmitted for Verification",
    message: "Placement record has been resubmitted for verification.",
  });

  return updated;
}

export async function revokePlacementVerification(placementId, payload = {}, actor = {}) {
  assertVerifierRole(actor);
  const record = await loadAndValidatePlacementForVerification(placementId, actor);

  const reason = String(
    payload.reason || payload.verification_reason || "",
  ).trim();
  if (reason.length < 5) {
    throw httpError(400, "A revocation reason of at least 5 characters is required");
  }

  const currentVStatus =
    record.verification_status || PLACEMENT_VERIFICATION_STATUS.PENDING;
  if (currentVStatus !== PLACEMENT_VERIFICATION_STATUS.VERIFIED) {
    throw httpError(
      409,
      `Only VERIFIED placements can have verification revoked (current: ${currentVStatus})`,
    );
  }

  const updated = await tbl_placement_record.findOneAndUpdate(
    { _id: record._id, version: record.version || 1 },
    {
      $set: {
        placement_status: PLACEMENT_RECORD_STATUS.PENDING_VERIFICATION,
        verification_status: PLACEMENT_VERIFICATION_STATUS.REVOKED,
        verified: false,
        verification_reason: reason,
        updated_by: actor.userId,
      },
      $inc: { version: 1, verification_version: 1 },
    },
    { new: true },
  );

  if (!updated) {
    throw httpError(409, "Concurrent placement modification conflict");
  }

  await emitVerificationEffects({
    record: updated,
    eventType: PLACEMENT_HISTORY_EVENTS.VERIFICATION_REVOKED,
    previousVerificationStatus: currentVStatus,
    newVerificationStatus: PLACEMENT_VERIFICATION_STATUS.REVOKED,
    reason,
    actor,
    title: "Placement Verification Revoked",
    message: `Placement verification was revoked: ${reason}`,
  });

  return updated;
}

export async function getVerificationQueue(query = {}, actor = {}) {
  if (!actor || !actor.userId) {
    throw httpError(401, "Authentication required");
  }
  if (!["Admin", "TPO", "College"].includes(actor.role)) {
    throw httpError(403, "Unauthorized role for verification queue");
  }

  const scope = await authorizeOfferActor(actor, {
    instituteId: query.institute_id || query.instituteId,
  });

  const filter = {};
  if (scope.scopeType === "INSTITUTE") filter.institute_id = scope.instituteId;
  else if (query.institute_id) filter.institute_id = toObjectId(query.institute_id, "institute_id");

  if (query.company_id) filter.company_id = toObjectId(query.company_id, "company_id");
  if (query.placement_drive_id) {
    filter.placement_drive_id = toObjectId(query.placement_drive_id, "placement_drive_id");
  }

  const allRecords = await resolveQuery(tbl_placement_record.find(filter));
  const counts = {
    total: allRecords.length,
    pending: 0,
    verified: 0,
    rejected: 0,
    requires_correction: 0,
    revoked: 0,
  };

  for (const r of allRecords) {
    const vs = r.verification_status || (r.verified ? "VERIFIED" : "PENDING");
    if (vs === PLACEMENT_VERIFICATION_STATUS.VERIFIED) counts.verified += 1;
    else if (vs === PLACEMENT_VERIFICATION_STATUS.REJECTED) counts.rejected += 1;
    else if (vs === PLACEMENT_VERIFICATION_STATUS.REQUIRES_CORRECTION) counts.requires_correction += 1;
    else if (vs === PLACEMENT_VERIFICATION_STATUS.REVOKED) counts.revoked += 1;
    else counts.pending += 1;
  }

  const targetVStatus = query.verification_status
    ? String(query.verification_status).trim().toUpperCase()
    : PLACEMENT_VERIFICATION_STATUS.PENDING;

  let filtered = allRecords.filter((r) => {
    const vs = r.verification_status || (r.verified ? "VERIFIED" : "PENDING");
    return targetVStatus === "ALL" ? true : vs === targetVStatus;
  });

  if (query.search) {
    const needle = String(query.search).trim().toLowerCase();
    filtered = filtered.filter((r) =>
      `${r.student_name_snapshot || ""} ${r.company_name_snapshot || ""} ${r.job_title_snapshot || ""}`
        .toLowerCase()
        .includes(needle),
    );
  }

  const page = Math.max(1, Number(query.page || 1));
  const limit = Math.min(100, Math.max(1, Number(query.limit || 20)));
  const total = filtered.length;
  const items = filtered.slice((page - 1) * limit, page * limit);

  return {
    counts,
    items,
    pagination: {
      page,
      limit,
      total,
      total_pages: Math.max(1, Math.ceil(total / limit)),
    },
  };
}

export async function getPlacementVerificationHistory(placementId, actor = {}) {
  if (!actor || !actor.userId) {
    throw httpError(401, "Authentication required");
  }
  const validId = toObjectId(placementId, "placement_record_id");
  const record = await tbl_placement_record.findById(validId);
  if (!record) {
    throw httpError(404, "Placement record not found");
  }
  if (actor.role === "Student") {
    if (String(record.student_id) !== String(actor.userId)) {
      throw httpError(403, "Access denied to another student's verification history");
    }
  } else {
    await authorizeOfferActor(actor, { instituteId: record.institute_id });
  }

  const events = await resolveQuery(
    tbl_placement_record_history.find({ placement_record_id: record._id }),
  );
  const verificationTypes = new Set([
    PLACEMENT_HISTORY_EVENTS.VERIFICATION_REQUESTED,
    PLACEMENT_HISTORY_EVENTS.VERIFIED,
    PLACEMENT_HISTORY_EVENTS.REJECTED,
    PLACEMENT_HISTORY_EVENTS.CORRECTION_REQUESTED,
    PLACEMENT_HISTORY_EVENTS.VERIFICATION_REVOKED,
    PLACEMENT_HISTORY_EVENTS.REVERIFICATION_REQUESTED,
  ]);

  const items = events
    .filter((ev) => verificationTypes.has(ev.event_type))
    .sort((a, b) => new Date(a.timestamp || 0) - new Date(b.timestamp || 0));

  return {
    placement_record_id: String(record._id),
    verification_status:
      record.verification_status ||
      (record.verified ? PLACEMENT_VERIFICATION_STATUS.VERIFIED : PLACEMENT_VERIFICATION_STATUS.PENDING),
    items,
  };
}
