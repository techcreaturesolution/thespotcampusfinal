import mongoose from "mongoose";
import tbl_offer from "./offer.model.js";
import tbl_joining_status from "./joiningStatus.model.js";
import tbl_placement_record, { tbl_placement_record_history } from "./placementRecord.model.js";
import tbl_student from "../student/student.model.js";
import tbl_company from "../company/company.model.js";
import tbl_jobpost from "../job/job.model.js";
import { authorizeOfferActor } from "./offer.service.js";
import { evaluateDreamCompanyPolicy } from "./dreamCompanyPolicy.service.js";
import { verifyPlacement } from "./placementVerification.service.js";
import { toObjectId, writeAptitudeAudit } from "../exam/aptitude.service.js";
import { recordRoundHistoryEvent } from "../interview/roundHistory.service.js";
import { dispatchApplicationNotification } from "../notifications/notification.service.js";
import {
  DREAM_COMPANY_CLASSIFICATION,
  JOINING_STATUS,
  OFFER_STATUS,
  PLACEMENT_HISTORY_EVENTS,
  PLACEMENT_RECORD_STATUS,
  PLACEMENT_TYPE,
  ROUND_HISTORY_EVENT_SOURCE,
  ROUND_HISTORY_VISIBILITY,
} from "../../utils/constants.js";

const ACTIVE_PLACEMENT_STATUSES = [
  PLACEMENT_RECORD_STATUS.DRAFT,
  PLACEMENT_RECORD_STATUS.PENDING_VERIFICATION,
  PLACEMENT_RECORD_STATUS.CONFIRMED,
];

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

function buildPackageSnapshot(offer) {
  const b = offer?.package_breakdown || null;
  const currency = b?.currency || offer?.currency || "INR";
  return {
    total_ctc: Number(b?.total_ctc ?? offer?.ctc ?? 0),
    fixed_ctc: Number(b?.fixed_ctc ?? offer?.fixed_compensation ?? 0),
    variable_ctc: Number(b?.variable_pay ?? offer?.variable_compensation ?? 0),
    joining_bonus: Number(b?.joining_bonus ?? offer?.bonus ?? 0),
    stipend: Number(b?.stipend ?? offer?.stipend ?? 0),
    currency,
    pay_period: b?.compensation_frequency || offer?.compensation_frequency || "ANNUAL",
  };
}

function resolvePlacementType(rawType, offer) {
  if (rawType) {
    const upper = String(rawType).trim().toUpperCase();
    if (!Object.values(PLACEMENT_TYPE).includes(upper)) {
      throw httpError(400, `Invalid placement_type: ${rawType}`);
    }
    return upper;
  }
  const emp = String(offer?.employment_type || "").toUpperCase();
  if (emp.includes("INTERN")) return PLACEMENT_TYPE.INTERNSHIP;
  if (emp.includes("CONTRACT")) return PLACEMENT_TYPE.CONTRACT;
  return PLACEMENT_TYPE.FULL_TIME;
}

async function appendPlacementHistory({
  record,
  eventType,
  previousStatus = "",
  newStatus = "",
  reason = "",
  actor,
  metadata = {},
}) {
  return await tbl_placement_record_history.create({
    placement_record_id: record._id,
    institute_id: record.institute_id,
    student_id: record.student_id,
    offer_id: record.offer_id,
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

async function emitPlacementEffects({
  record,
  offer,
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
  await appendPlacementHistory({
    record,
    eventType,
    previousStatus,
    newStatus,
    reason,
    actor,
    metadata,
  });

  await writeAptitudeAudit({
    actor,
    targetId: record._id,
    targetModel: "tbl_placement_record",
    instituteId: record.institute_id,
    companyId: record.company_id,
    action: eventType,
    changedFields: ["placement_status", "verified", "confirmed_at", "revoked_at"],
    metadata: {
      offer_id: String(record.offer_id),
      student_id: String(record.student_id),
      previous_status: previousStatus,
      new_status: newStatus,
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
    event_status: newStatus,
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
    idempotencySuffix: idempotencySuffix || `${record._id}_${eventType}_v${record.version}`,
  }).catch(() => {});
}

export async function createPlacementRecordFromOffer(
  offerId,
  payload = {},
  actor = {},
  { autoTriggered = false } = {},
) {
  if (!actor || !actor.userId) {
    throw httpError(401, "Authentication required");
  }
  if (actor.role === "Student") {
    throw httpError(403, "Students cannot create official placement records");
  }

  const validOfferId = toObjectId(offerId, "offer_id");
  const offer = await tbl_offer.findById(validOfferId);
  if (!offer) {
    throw httpError(404, "Offer not found");
  }

  await authorizeOfferActor(actor, {
    instituteId: offer.institute_id,
    companyId: offer.company_id,
  });

  if (
    !offer.institute_id ||
    !offer.student_id ||
    !offer.company_id ||
    !offer.job_id ||
    !offer.application_id
  ) {
    throw httpError(409, "Offer is missing required authoritative relationships");
  }

  if (offer.status !== OFFER_STATUS.ACCEPTED) {
    throw httpError(
      409,
      `Placement record requires an ACCEPTED offer (current status: ${offer.status})`,
      "OFFER_NOT_ACCEPTED",
    );
  }

  const idempotencyKey = payload.idempotency_key
    ? String(payload.idempotency_key).trim()
    : undefined;

  const existingActive = await tbl_placement_record.findOne({
    institute_id: offer.institute_id,
    student_id: offer.student_id,
    offer_id: offer._id,
    placement_status: { $in: ACTIVE_PLACEMENT_STATUSES },
  });
  if (existingActive) {
    if (autoTriggered || (idempotencyKey && existingActive.last_idempotency_key === idempotencyKey)) {
      return { placement_record: existingActive, idempotent_replay: true };
    }
    throw httpError(
      409,
      "An active placement record already exists for this offer",
      "DUPLICATE_PLACEMENT_RECORD",
    );
  }

  // S8-05 Multiple accepted offers protection: refuse ambiguous placement if >1 accepted offers exist
  const hasOfferFind =
    mongoose.connection.readyState === 1 || tbl_offer.find !== mongoose.Model.find;
  if (hasOfferFind) {
    const acceptedOffers = await resolveQuery(
      tbl_offer.find({
        institute_id: offer.institute_id,
        student_id: offer.student_id,
        status: OFFER_STATUS.ACCEPTED,
      }),
    );
    if (acceptedOffers.length > 1) {
      throw httpError(
        409,
        "Student has multiple ACCEPTED offers; resolve multiple-offer conflict before creating placement record",
        "MULTIPLE_ACCEPTED_OFFERS_CONFLICT",
      );
    }
  }

  const joiningStatus = await tbl_joining_status.findOne({ offer_id: offer._id });
  const allowPendingJoining = Boolean(payload.allow_pending_joining);

  if (!joiningStatus && !allowPendingJoining) {
    throw httpError(
      409,
      "Joining status record not found; student must reach JOINED status or use pending-joining mode",
      "JOINING_STATUS_REQUIRED",
    );
  }
  if (
    joiningStatus &&
    [JOINING_STATUS.NOT_JOINED, JOINING_STATUS.CANCELLED].includes(joiningStatus.status)
  ) {
    throw httpError(
      409,
      `Cannot create placement record when joining status is ${joiningStatus.status}`,
      "JOINING_NOT_ELIGIBLE",
    );
  }
  if (
    joiningStatus &&
    joiningStatus.status !== JOINING_STATUS.JOINED &&
    !allowPendingJoining
  ) {
    throw httpError(
      409,
      `Placement record requires JOINED status (current: ${joiningStatus.status})`,
      "JOINING_NOT_COMPLETED",
    );
  }

  // Resolve authoritative snapshots
  const [studentDoc, companyDoc, jobDoc] = await Promise.all([
    mongoose.connection.readyState === 1 || tbl_student.findById !== mongoose.Model.findById
      ? tbl_student.findById(offer.student_id).catch(() => null)
      : null,
    mongoose.connection.readyState === 1 || tbl_company.findById !== mongoose.Model.findById
      ? tbl_company.findById(offer.company_id).catch(() => null)
      : null,
    mongoose.connection.readyState === 1 || tbl_jobpost.findById !== mongoose.Model.findById
      ? tbl_jobpost.findById(offer.job_id).catch(() => null)
      : null,
  ]);

  let dreamType =
    offer?.dream_policy_evaluation?.company_type || DREAM_COMPANY_CLASSIFICATION.NORMAL;
  let policyId = offer?.dream_policy_evaluation?.policy_id || null;
  let policyVersion = offer?.dream_policy_evaluation?.policy_version || null;

  if (!offer?.dream_policy_evaluation) {
    const evalRes = await evaluateDreamCompanyPolicy({
      offer,
      studentId: offer.student_id,
      checkpoint: "MANUAL_EVALUATE",
      persist: false,
    }).catch(() => null);
    if (evalRes?.policyApplied) {
      dreamType = evalRes.companyType || DREAM_COMPANY_CLASSIFICATION.NORMAL;
      policyId = evalRes.policyId || null;
      policyVersion = evalRes.policyVersion || null;
    }
  }

  const pkgSnapshot = buildPackageSnapshot(offer);
  const initialStatus =
    payload.placement_status === PLACEMENT_RECORD_STATUS.DRAFT
      ? PLACEMENT_RECORD_STATUS.DRAFT
      : PLACEMENT_RECORD_STATUS.PENDING_VERIFICATION;

  const snap = offer.offer_snapshot || {};
  let created;
  try {
    created = await tbl_placement_record.create({
      institute_id: offer.institute_id,
      student_id: offer.student_id,
      application_id: offer.application_id,
      placement_drive_id: offer.placement_drive_id || null,
      company_id: offer.company_id,
      job_id: offer.job_id,
      offer_id: offer._id,
      joining_status_id: joiningStatus?._id || null,
      placement_status: initialStatus,
      placement_type: resolvePlacementType(payload.placement_type, offer),
      employment_type: offer.employment_type || jobDoc?.job_type || "FULL_TIME",
      student_name_snapshot:
        studentDoc?.student_name || studentDoc?.name || snap.candidate_name || "",
      student_email_snapshot:
        studentDoc?.student_email || studentDoc?.email || snap.candidate_email || "",
      department_snapshot: String(
        studentDoc?.department || payload.department || "",
      ).trim(),
      course_snapshot: String(studentDoc?.course || payload.course || "").trim(),
      batch_snapshot: String(studentDoc?.batch || payload.batch || "").trim(),
      company_name_snapshot:
        companyDoc?.company_name || companyDoc?.display_name || offer.company_name || snap.company_name || "",
      company_code_snapshot: companyDoc?.company_code || "",
      job_title_snapshot: jobDoc?.job_title || offer.job_title || snap.job_title || "",
      employment_type_snapshot: offer.employment_type || snap.job_type || "FULL_TIME",
      location_snapshot: offer.joining_location || offer.location || snap.location || "",
      package_snapshot: pkgSnapshot,
      currency_snapshot: pkgSnapshot.currency,
      offer_accepted_at: offer.responded_at || null,
      joining_date: joiningStatus?.joining_date || null,
      placement_date: payload.placement_date ? new Date(payload.placement_date) : new Date(),
      dream_company_type: dreamType,
      policy_id: policyId,
      policy_version: policyVersion,
      verified: false,
      remarks: String(payload.remarks || "").trim(),
      version: 1,
      ...(idempotencyKey ? { last_idempotency_key: idempotencyKey } : {}),
      created_by: actor.userId,
      updated_by: actor.userId,
    });
  } catch (err) {
    if (err?.code === 11000) {
      throw httpError(
        409,
        "Duplicate active placement record prevented",
        "DUPLICATE_PLACEMENT_RECORD",
      );
    }
    throw err;
  }

  await emitPlacementEffects({
    record: created,
    offer,
    eventType: PLACEMENT_HISTORY_EVENTS.CREATED,
    previousStatus: "",
    newStatus: created.placement_status,
    reason: created.remarks,
    actor,
    title: `Placement Record Created (${offer.offer_number})`,
    message: `Placement record created for ${created.company_name_snapshot || "company"} (${created.placement_status}).`,
    idempotencySuffix: idempotencyKey || `${created._id}_created`,
    metadata: { auto_triggered: autoTriggered, dream_company_type: dreamType },
  });

  return { placement_record: created, idempotent_replay: false };
}

export async function verifyPlacementRecord(id, payload = {}, actor = {}) {
  const result = await verifyPlacement(id, payload, actor);
  return result.placement_record;
}

export async function confirmPlacementRecord(id, payload = {}, actor = {}) {
  if (!actor || !actor.userId) {
    throw httpError(401, "Authentication required");
  }
  if (!["Admin", "TPO"].includes(actor.role)) {
    throw httpError(403, "Only Admin or TPO can confirm a placement record");
  }
  const validId = toObjectId(id, "placement_record_id");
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
    throw httpError(409, `Cannot confirm a ${record.placement_status} placement record`);
  }

  const joining = await tbl_joining_status.findOne({ offer_id: record.offer_id });
  if (!joining || joining.status !== JOINING_STATUS.JOINED) {
    throw httpError(
      409,
      "Cannot confirm placement until student joining status is JOINED",
      "JOINING_REQUIRED_FOR_CONFIRMATION",
    );
  }

  const prevStatus = record.placement_status;
  const now = new Date();
  const updated = await tbl_placement_record.findOneAndUpdate(
    { _id: record._id, version: record.version || 1 },
    {
      $set: {
        placement_status: PLACEMENT_RECORD_STATUS.CONFIRMED,
        joining_date: joining.joining_date || record.joining_date || now,
        verified: true,
        verified_by: record.verified_by || actor.userId,
        verified_at: record.verified_at || now,
        confirmed_by: actor.userId,
        confirmed_at: now,
        updated_by: actor.userId,
        ...(payload.remarks ? { remarks: String(payload.remarks).trim() } : {}),
      },
      $inc: { version: 1 },
    },
    { new: true },
  );
  if (!updated) {
    throw httpError(409, "Concurrent placement record modification detected");
  }

  await emitPlacementEffects({
    record: updated,
    offer: { _id: updated.offer_id },
    eventType: PLACEMENT_HISTORY_EVENTS.CONFIRMED,
    previousStatus: prevStatus,
    newStatus: PLACEMENT_RECORD_STATUS.CONFIRMED,
    reason: String(payload.remarks || "Placement confirmed").trim(),
    actor,
    title: "Placement Confirmed",
    message: `Your placement at ${updated.company_name_snapshot || "company"} is officially confirmed.`,
  });

  return updated;
}

export async function revokeOrCancelPlacementRecord(
  id,
  targetStatus,
  payload = {},
  actor = {},
) {
  if (!actor || !actor.userId) {
    throw httpError(401, "Authentication required");
  }
  if (!["Admin", "TPO"].includes(actor.role)) {
    throw httpError(403, "Only Admin or TPO can revoke or cancel a placement record");
  }
  const reason = String(payload.reason || payload.revocation_reason || "").trim();
  if (reason.length < 5) {
    throw httpError(400, "A reason of at least 5 characters is required");
  }
  const validId = toObjectId(id, "placement_record_id");
  const record = await tbl_placement_record.findById(validId);
  if (!record) {
    throw httpError(404, "Placement record not found");
  }
  await authorizeOfferActor(actor, { instituteId: record.institute_id });

  const prevStatus = record.placement_status;
  if ([PLACEMENT_RECORD_STATUS.REVOKED, PLACEMENT_RECORD_STATUS.CANCELLED].includes(prevStatus)) {
    throw httpError(409, `Placement record is already ${prevStatus}`);
  }

  const now = new Date();
  const updated = await tbl_placement_record.findOneAndUpdate(
    { _id: record._id, version: record.version || 1 },
    {
      $set: {
        placement_status: targetStatus,
        revoked_by: actor.userId,
        revoked_at: now,
        revocation_reason: reason,
        updated_by: actor.userId,
      },
      $inc: { version: 1 },
    },
    { new: true },
  );
  if (!updated) {
    throw httpError(409, "Concurrent placement record modification detected");
  }

  const eventType =
    targetStatus === PLACEMENT_RECORD_STATUS.REVOKED
      ? PLACEMENT_HISTORY_EVENTS.REVOKED
      : PLACEMENT_HISTORY_EVENTS.CANCELLED;

  await emitPlacementEffects({
    record: updated,
    offer: { _id: updated.offer_id },
    eventType,
    previousStatus: prevStatus,
    newStatus: targetStatus,
    reason,
    actor,
    title: `Placement ${targetStatus === PLACEMENT_RECORD_STATUS.REVOKED ? "Revoked" : "Cancelled"}`,
    message: `Placement record updated to ${targetStatus}: ${reason}`,
  });

  return updated;
}

export async function getPlacementRecordById(id, actor = {}) {
  if (!actor || !actor.userId) {
    throw httpError(401, "Authentication required");
  }
  const validId = toObjectId(id, "placement_record_id");
  const record = await tbl_placement_record.findById(validId);
  if (!record) {
    throw httpError(404, "Placement record not found");
  }
  if (actor.role === "Student") {
    if (String(record.student_id) !== String(actor.userId)) {
      throw httpError(403, "Access denied to another student's placement record");
    }
  } else {
    await authorizeOfferActor(actor, {
      instituteId: record.institute_id,
      companyId: record.company_id,
    });
  }
  return record;
}

export async function getPlacementRecordHistory(id, actor = {}) {
  const record = await getPlacementRecordById(id, actor);
  const events = await resolveQuery(
    tbl_placement_record_history.find({ placement_record_id: record._id }),
  );
  const items = [...events].sort(
    (a, b) => new Date(a.timestamp || a.createdAt || 0) - new Date(b.timestamp || b.createdAt || 0),
  );
  return { placement_record_id: String(record._id), items };
}

export function summarizePlacementsReporting(records = []) {
  const summary = {
    total_placements: records.length,
    confirmed_placements: 0,
    pending_verification: 0,
    verified_placements: 0,
    rejected_verification: 0,
    requires_correction: 0,
    revoked_verification: 0,
    draft_placements: 0,
    revoked_placements: 0,
    cancelled_placements: 0,
    joined_count: 0,
    dream_placements: 0,
    super_dream_placements: 0,
    highest_ctc: 0,
    average_ctc: 0,
  };

  let ctcSum = 0;
  let ctcCount = 0;

  for (const r of records) {
    const st = r.placement_status;
    if (st === PLACEMENT_RECORD_STATUS.CONFIRMED) summary.confirmed_placements += 1;
    else if (st === PLACEMENT_RECORD_STATUS.PENDING_VERIFICATION) summary.pending_verification += 1;
    else if (st === PLACEMENT_RECORD_STATUS.DRAFT) summary.draft_placements += 1;
    else if (st === PLACEMENT_RECORD_STATUS.REVOKED) summary.revoked_placements += 1;
    else if (st === PLACEMENT_RECORD_STATUS.CANCELLED) summary.cancelled_placements += 1;

    if (r.joining_date) summary.joined_count += 1;
    const vStatus = r.verification_status || (r.verified ? "VERIFIED" : "PENDING");
    if (vStatus === "VERIFIED") summary.verified_placements += 1;
    else if (vStatus === "REJECTED") summary.rejected_verification += 1;
    else if (vStatus === "REQUIRES_CORRECTION") summary.requires_correction += 1;
    else if (vStatus === "REVOKED") summary.revoked_verification += 1;
    if (r.dream_company_type === DREAM_COMPANY_CLASSIFICATION.DREAM_COMPANY) {
      summary.dream_placements += 1;
    } else if (r.dream_company_type === DREAM_COMPANY_CLASSIFICATION.SUPER_DREAM) {
      summary.super_dream_placements += 1;
    }

    const ctc = Number(r?.package_snapshot?.total_ctc || 0);
    if (ctc > 0 && ACTIVE_PLACEMENT_STATUSES.includes(st)) {
      ctcSum += ctc;
      ctcCount += 1;
      if (ctc > summary.highest_ctc) summary.highest_ctc = ctc;
    }
  }

  summary.average_ctc = ctcCount > 0 ? Math.round(ctcSum / ctcCount) : 0;
  return summary;
}

export async function listPlacementsDashboard(query = {}, actor = {}) {
  const scope = await authorizeOfferActor(actor, {
    instituteId: query.institute_id || query.instituteId,
    companyId: query.company_id || query.companyId,
  });

  const filter = {};
  if (scope.scopeType === "INSTITUTE") filter.institute_id = scope.instituteId;
  else if (scope.scopeType === "COMPANY") filter.company_id = scope.companyId;
  else {
    if (query.institute_id) filter.institute_id = toObjectId(query.institute_id, "institute_id");
    if (query.company_id) filter.company_id = toObjectId(query.company_id, "company_id");
  }

  if (query.student_id) filter.student_id = toObjectId(query.student_id, "student_id");
  if (query.placement_drive_id) {
    filter.placement_drive_id = toObjectId(query.placement_drive_id, "placement_drive_id");
  }
  if (query.job_id) filter.job_id = toObjectId(query.job_id, "job_id");
  if (query.placement_status) {
    filter.placement_status = String(query.placement_status).trim().toUpperCase();
  }
  if (query.verification_status) {
    filter.verification_status = String(query.verification_status).trim().toUpperCase();
  }
  if (query.dream_company_type) {
    filter.dream_company_type = String(query.dream_company_type).trim().toUpperCase();
  }
  if (query.placement_type) {
    filter.placement_type = String(query.placement_type).trim().toUpperCase();
  }

  const allMatching = await resolveQuery(tbl_placement_record.find(filter));
  const summary = summarizePlacementsReporting(allMatching);

  let filtered = [...allMatching];
  if (query.department) {
    const dept = String(query.department).trim().toLowerCase();
    filtered = filtered.filter((r) => String(r.department_snapshot || "").toLowerCase() === dept);
  }
  if (query.batch) {
    const batch = String(query.batch).trim().toLowerCase();
    filtered = filtered.filter((r) => String(r.batch_snapshot || "").toLowerCase() === batch);
  }
  if (query.search) {
    const needle = String(query.search).trim().toLowerCase();
    filtered = filtered.filter((r) =>
      `${r.student_name_snapshot || ""} ${r.company_name_snapshot || ""} ${r.job_title_snapshot || ""}`
        .toLowerCase()
        .includes(needle),
    );
  }

  filtered.sort(
    (a, b) => new Date(b.placement_date || b.createdAt || 0) - new Date(a.placement_date || a.createdAt || 0),
  );

  const page = Math.max(1, Number(query.page || 1));
  const limit = Math.min(100, Math.max(1, Number(query.limit || 20)));
  const total = filtered.length;
  const items = filtered.slice((page - 1) * limit, page * limit);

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

export async function getStudentPlacementOverview(actor = {}) {
  if (!actor || !actor.userId) {
    throw httpError(401, "Authentication required");
  }
  if (actor.role !== "Student") {
    throw httpError(403, "Only students can access their placement overview");
  }
  const studentId = toObjectId(actor.userId, "student_id");
  const items = await resolveQuery(tbl_placement_record.find({ student_id: studentId }));
  return {
    summary: summarizePlacementsReporting(items),
    items,
  };
}
