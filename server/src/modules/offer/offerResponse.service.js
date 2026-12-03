import mongoose from "mongoose";
import tbl_offer from "./offer.model.js";
import tbl_offer_letter from "./offerLetter.model.js";
import tbl_dream_company_policy from "./dreamCompanyPolicy.model.js";
import { evaluateDreamCompanyPolicy } from "./dreamCompanyPolicy.service.js";
import { authorizeOfferActor } from "./offer.service.js";
import { toObjectId, writeAptitudeAudit } from "../exam/aptitude.service.js";
import { recordRoundHistoryEvent } from "../interview/roundHistory.service.js";
import { dispatchApplicationNotification } from "../notifications/notification.service.js";
import {
  OFFER_DECLINE_REASONS,
  OFFER_LETTER_STATUS,
  OFFER_RESPONSE_STATUS,
  OFFER_STATUS,
  ROUND_HISTORY_EVENT_SOURCE,
  ROUND_HISTORY_VISIBILITY,
} from "../../utils/constants.js";

function httpError(statusCode, message, code = null) {
  const err = new Error(message);
  err.statusCode = statusCode;
  if (code) err.code = code;
  return err;
}

export function validateDeclineReason(payload = {}) {
  const reason = String(payload.reason || "").trim();
  const detail = String(payload.reason_detail || payload.comment || "").trim();
  if (!reason) {
    throw httpError(400, "A decline reason is required");
  }
  const upper = reason.toUpperCase();
  if (OFFER_DECLINE_REASONS.includes(upper)) {
    return detail ? `${upper}: ${detail}` : upper;
  }
  if (reason.length < 5) {
    throw httpError(400, "Decline reason must be at least 5 characters");
  }
  return reason;
}

export function validateOfferResponseEligibility(offer, letter, actor, now = new Date()) {
  if (!actor || !actor.userId) {
    throw httpError(401, "Authentication required");
  }
  if (actor.role !== "Student") {
    throw httpError(403, "Only the recipient student can accept or decline an offer");
  }
  if (!offer) {
    throw httpError(404, "Offer not found");
  }
  if (String(offer.student_id) !== String(actor.userId)) {
    throw httpError(403, "Access denied: offer belongs to another student");
  }
  if (
    actor.instituteId &&
    offer.institute_id &&
    String(actor.instituteId) !== String(offer.institute_id)
  ) {
    throw httpError(403, "Cross-institute offer response blocked");
  }

  if (
    [OFFER_STATUS.ACCEPTED, OFFER_STATUS.DECLINED].includes(offer.status) ||
    [OFFER_RESPONSE_STATUS.ACCEPTED, OFFER_RESPONSE_STATUS.DECLINED].includes(
      offer.response_status,
    )
  ) {
    throw httpError(
      409,
      `Offer has already been ${String(offer.response_status || offer.status).toLowerCase()}`,
      "ALREADY_RESPONDED",
    );
  }

  if (offer.status === OFFER_STATUS.EXPIRED) {
    throw httpError(409, "Offer has expired and can no longer be responded to", "OFFER_EXPIRED");
  }

  if (offer.status !== OFFER_STATUS.SENT) {
    throw httpError(
      409,
      `Offer is in '${offer.status}' status and is not open for student response`,
      "OFFER_NOT_ISSUED",
    );
  }

  if (
    !letter ||
    ![OFFER_LETTER_STATUS.ISSUED, OFFER_LETTER_STATUS.VIEWED].includes(letter.status)
  ) {
    throw httpError(
      409,
      "Official offer letter has not been issued yet",
      "OFFER_LETTER_NOT_ISSUED",
    );
  }

  const deadline = offer.response_deadline || letter.expiry_date || null;
  if (deadline && now.getTime() > new Date(deadline).getTime()) {
    throw httpError(
      409,
      "Offer response deadline has passed",
      "OFFER_EXPIRED",
    );
  }
}

async function executeStudentOfferResponse(offerId, decision, payload = {}, actor = {}) {
  const validOfferId = toObjectId(offerId, "offerId");
  const targetDecision = String(decision || "").toUpperCase();
  if (!["ACCEPT", "DECLINE"].includes(targetDecision)) {
    throw httpError(400, "Invalid offer response decision");
  }

  const targetResponseStatus =
    targetDecision === "ACCEPT"
      ? OFFER_RESPONSE_STATUS.ACCEPTED
      : OFFER_RESPONSE_STATUS.DECLINED;
  const targetOfferStatus =
    targetDecision === "ACCEPT" ? OFFER_STATUS.ACCEPTED : OFFER_STATUS.DECLINED;
  const targetLetterStatus =
    targetDecision === "ACCEPT"
      ? OFFER_LETTER_STATUS.ACCEPTED
      : OFFER_LETTER_STATUS.DECLINED;

  const idempotencyKey = payload.idempotency_key
    ? String(payload.idempotency_key).trim()
    : undefined;

  if (idempotencyKey) {
    const replay = await tbl_offer.findOne({ response_idempotency_key: idempotencyKey });
    if (replay) {
      if (String(replay.student_id) !== String(actor?.userId)) {
        throw httpError(403, "Access denied to another student's offer");
      }
      if (replay.response_status !== targetResponseStatus) {
        throw httpError(
          409,
          `Offer has already been ${String(replay.response_status).toLowerCase()}`,
          "ALREADY_RESPONDED",
        );
      }
      const letter = await tbl_offer_letter.findOne({ offer_id: replay._id, is_current: true });
      return { offer: replay, letter, idempotent_replay: true };
    }
  }

  const offer = await tbl_offer.findById(validOfferId);
  const letter = offer
    ? await tbl_offer_letter.findOne({ offer_id: offer._id, is_current: true })
    : null;

  validateOfferResponseEligibility(offer, letter, actor);

  let dreamPolicyResult = null;
  if (targetDecision === "ACCEPT") {
    const hasDreamPolicyHook =
      mongoose.connection.readyState === 1 ||
      tbl_dream_company_policy.find !== mongoose.Model.find;
    if (hasDreamPolicyHook) {
      dreamPolicyResult = await evaluateDreamCompanyPolicy({
        offer,
        studentId: offer.student_id,
        checkpoint: "OFFER_ACCEPTANCE",
        actor,
      });
      if (!dreamPolicyResult.allowed) {
        await dispatchApplicationNotification({
          instituteId: offer.institute_id,
          applicationId: offer.application_id,
          driveId: offer.placement_drive_id,
          eventType: "DREAM_POLICY_BLOCKED_ACCEPTANCE",
          recipients: [{ userId: offer.student_id, role: "Student" }],
          context: {
            title: `Offer Acceptance Restricted (${offer.offer_number})`,
            message: dreamPolicyResult.reason || "Blocked by active Dream Company Policy.",
            link: "/dashboard/student/offers-portfolio",
          },
          idempotencySuffix: `${offer._id}_dream_blocked_${Date.now()}`,
        }).catch(() => {});
        throw httpError(
          409,
          dreamPolicyResult.reason || "Acceptance blocked by active Dream Company Policy",
          "DREAM_POLICY_BLOCKED",
        );
      }

      if (dreamPolicyResult.supersedesOfferIds?.length > 0) {
        const supersedeStatus = dreamPolicyResult.supersedeAction || OFFER_STATUS.WITHDRAWN;
        for (const supersededId of dreamPolicyResult.supersedesOfferIds) {
          await tbl_offer.findOneAndUpdate(
            { _id: supersededId, status: OFFER_STATUS.ACCEPTED },
            {
              $set: {
                status: supersedeStatus,
                response_reason: `Superseded by Dream Company offer ${offer.offer_number}`,
                updated_by: actor.userId,
              },
              $inc: { offer_version: 1 },
              $push: {
                response_history: {
                  action: "OFFER_SUPERSEDED_BY_DREAM_POLICY",
                  previous_status: OFFER_STATUS.ACCEPTED,
                  new_status: supersedeStatus,
                  previous_response: OFFER_RESPONSE_STATUS.ACCEPTED,
                  new_response: supersedeStatus,
                  reason: `Superseded by Dream Company offer ${offer.offer_number}`,
                  actor_id: actor.userId,
                  actor_role: actor.role,
                  source: "DREAM_COMPANY_POLICY",
                  timestamp: new Date(),
                },
              },
            },
            { new: true },
          );
        }
      }
    }

    const supersededSet = new Set(dreamPolicyResult?.supersedesOfferIds || []);
    const hasOfferLookup =
      mongoose.connection.readyState === 1 ||
      tbl_offer.findOne !== mongoose.Model.findOne;
    if (hasOfferLookup) {
      const existingAccepted = await tbl_offer.findOne({
        institute_id: offer.institute_id,
        student_id: offer.student_id,
        status: OFFER_STATUS.ACCEPTED,
        _id: { $ne: offer._id },
      });
      if (existingAccepted && !supersededSet.has(String(existingAccepted._id))) {
        await dispatchApplicationNotification({
          instituteId: offer.institute_id,
          applicationId: offer.application_id,
          driveId: offer.placement_drive_id,
          eventType: "OFFER_ACCEPT_CONFLICT",
          recipients: [{ userId: offer.student_id, role: "Student" }],
          context: {
            title: `Cannot Accept ${offer.offer_number}`,
            message: `You already have an active accepted offer (${existingAccepted.offer_number || existingAccepted._id}). Only one accepted offer is permitted.`,
            link: "/dashboard/student/offers-portfolio",
          },
          idempotencySuffix: `${offer._id}_${existingAccepted._id}_conflict`,
        }).catch(() => {});
        throw httpError(
          409,
          `You already have an active accepted offer (${existingAccepted.offer_number || existingAccepted._id}). Only one accepted offer is allowed at a time.`,
          "EXISTING_ACCEPTED_OFFER",
        );
      }
    }
  }

  const declineReason =
    targetDecision === "DECLINE" ? validateDeclineReason(payload) : String(payload.reason || "").trim();

  const now = new Date();
  const historyEntry = {
    action: targetDecision === "ACCEPT" ? "OFFER_ACCEPTED" : "OFFER_DECLINED",
    previous_status: offer.status,
    new_status: targetOfferStatus,
    previous_response: offer.response_status || OFFER_RESPONSE_STATUS.PENDING,
    new_response: targetResponseStatus,
    reason: declineReason,
    actor_id: actor.userId,
    actor_role: actor.role,
    source: "STUDENT_PORTAL",
    timestamp: now,
  };

  let updatedOffer;
  const hasAtomicUpdate =
    mongoose.connection.readyState === 1 ||
    tbl_offer.findOneAndUpdate !== mongoose.Model.findOneAndUpdate;

  if (hasAtomicUpdate) {
    try {
      updatedOffer = await tbl_offer.findOneAndUpdate(
        {
          _id: offer._id,
          student_id: offer.student_id,
          status: OFFER_STATUS.SENT,
          response_status: OFFER_RESPONSE_STATUS.PENDING,
          offer_version: offer.offer_version,
        },
        {
          $set: {
            status: targetOfferStatus,
            response_status: targetResponseStatus,
            responded_at: now,
            responded_by: actor.userId,
            response_reason: declineReason,
            response_source: "STUDENT_PORTAL",
            updated_by: actor.userId,
            ...(idempotencyKey ? { response_idempotency_key: idempotencyKey } : {}),
            ...(dreamPolicyResult?.policyApplied
              ? {
                  dream_policy_evaluation: {
                    policy_id: dreamPolicyResult.policyId,
                    policy_version: dreamPolicyResult.policyVersion,
                    company_type: dreamPolicyResult.companyType,
                    overridden: Boolean(dreamPolicyResult.overridden),
                    override_id: dreamPolicyResult.overrideId || null,
                    evaluation_timestamp: now,
                  },
                }
              : {}),
          },
          $inc: { offer_version: 1 },
          $push: { response_history: historyEntry },
        },
        { new: true },
      );
    } catch (err) {
      if (err?.code === 11000) {
        throw httpError(
          409,
          "You already have an active accepted offer. Concurrent accept conflict.",
          "EXISTING_ACCEPTED_OFFER",
        );
      }
      throw err;
    }
    if (!updatedOffer) {
      throw httpError(
        409,
        "Offer response conflict: offer was already responded to or modified concurrently",
        "CONCURRENT_RESPONSE_CONFLICT",
      );
    }
  } else {
    offer.status = targetOfferStatus;
    offer.response_status = targetResponseStatus;
    offer.responded_at = now;
    offer.responded_by = actor.userId;
    offer.response_reason = declineReason;
    offer.response_source = "STUDENT_PORTAL";
    offer.updated_by = actor.userId;
    offer.offer_version = Number(offer.offer_version || 1) + 1;
    if (idempotencyKey) offer.response_idempotency_key = idempotencyKey;
    offer.response_history = [...(offer.response_history || []), historyEntry];
    try {
      updatedOffer = await offer.save();
    } catch (err) {
      if (err?.code === 11000) {
        throw httpError(
          409,
          "You already have an active accepted offer. Concurrent accept conflict.",
          "EXISTING_ACCEPTED_OFFER",
        );
      }
      throw err;
    }
  }

  letter.status = targetLetterStatus;
  letter.responded_at = now;
  await letter.save();

  await writeAptitudeAudit({
    actor,
    targetId: updatedOffer._id,
    targetModel: "tbl_offer",
    instituteId: updatedOffer.institute_id,
    companyId: updatedOffer.company_id,
    action: historyEntry.action,
    changedFields: ["status", "response_status", "responded_at", "response_reason"],
    metadata: {
      offer_number: updatedOffer.offer_number,
      decision: targetDecision,
      reason: declineReason,
    },
  });

  await recordRoundHistoryEvent({
    institute_id: updatedOffer.institute_id,
    application_id: updatedOffer.application_id,
    student_id: updatedOffer.student_id,
    placement_drive_id: updatedOffer.placement_drive_id,
    job_id: updatedOffer.job_id,
    event_type: historyEntry.action,
    event_status: targetOfferStatus,
    title:
      targetDecision === "ACCEPT"
        ? `Offer Accepted (${updatedOffer.offer_number})`
        : `Offer Declined (${updatedOffer.offer_number})`,
    summary:
      targetDecision === "ACCEPT"
        ? `Candidate accepted offer for ${updatedOffer.job_title}`
        : `Candidate declined offer (${declineReason})`,
    actor_id: actor.userId,
    actor_role: actor.role,
    event_source: ROUND_HISTORY_EVENT_SOURCE.OFFER,
    source_entity: "tbl_offer",
    source_entity_id: updatedOffer._id,
    event_key: `${historyEntry.action}:${updatedOffer._id}:v${updatedOffer.offer_version}`,
    visibility: ROUND_HISTORY_VISIBILITY.CANDIDATE_VISIBLE,
    metadata: { decision: targetDecision },
  });

  if (updatedOffer.created_by) {
    await dispatchApplicationNotification({
      eventType: historyEntry.action,
      applicationId: updatedOffer.application_id,
      driveId: updatedOffer.placement_drive_id,
      instituteId: updatedOffer.institute_id,
      recipients: [{ userId: updatedOffer.created_by, role: "TPO" }],
      idempotencySuffix: `${historyEntry.action}:${updatedOffer.offer_version}`,
      context: {
        title: targetDecision === "ACCEPT" ? "Candidate Accepted Offer" : "Candidate Declined Offer",
        message: `Offer ${updatedOffer.offer_number} (${updatedOffer.job_title}) was ${targetDecision === "ACCEPT" ? "accepted" : "declined"} by the candidate.`,
      },
    });
  }

  return { offer: updatedOffer, letter, idempotent_replay: false };
}

export async function acceptOffer(offerId, payload = {}, actor = {}) {
  return executeStudentOfferResponse(offerId, "ACCEPT", payload, actor);
}

export async function declineOffer(offerId, payload = {}, actor = {}) {
  return executeStudentOfferResponse(offerId, "DECLINE", payload, actor);
}

export async function getOfferResponse(offerId, actor = {}) {
  const validOfferId = toObjectId(offerId, "offerId");
  if (!actor?.userId) throw httpError(401, "Authentication required");

  const offer = await tbl_offer.findById(validOfferId);
  if (!offer) throw httpError(404, "Offer not found");

  if (actor.role === "Student") {
    if (String(offer.student_id) !== String(actor.userId)) {
      throw httpError(403, "Access denied to another student's offer response");
    }
    return {
      offer_id: offer._id,
      offer_number: offer.offer_number,
      status: offer.status,
      response_status: offer.response_status || OFFER_RESPONSE_STATUS.PENDING,
      response_deadline: offer.response_deadline || null,
      responded_at: offer.responded_at || null,
      response_reason: offer.response_reason || "",
    };
  }

  await authorizeOfferActor(actor, {
    instituteId: offer.institute_id,
    companyId: offer.company_id,
  });

  return {
    offer_id: offer._id,
    offer_number: offer.offer_number,
    status: offer.status,
    response_status: offer.response_status || OFFER_RESPONSE_STATUS.PENDING,
    response_deadline: offer.response_deadline || null,
    responded_at: offer.responded_at || null,
    responded_by: offer.responded_by || null,
    response_reason: offer.response_reason || "",
    response_source: offer.response_source || "",
    response_history: offer.response_history || [],
  };
}

export async function reopenOfferResponse(offerId, payload = {}, actor = {}) {
  if (!actor?.userId || !["Admin", "TPO", "College"].includes(actor.role)) {
    throw httpError(403, "Only authorized placement administrators can reopen an offer response");
  }
  const reason = String(payload.reason || "").trim();
  if (reason.length < 5) {
    throw httpError(400, "A clear reopen reason (minimum 5 characters) is required");
  }

  const validOfferId = toObjectId(offerId, "offerId");
  const offer = await tbl_offer.findById(validOfferId);
  if (!offer) throw httpError(404, "Offer not found");

  await authorizeOfferActor(actor, {
    instituteId: offer.institute_id,
    companyId: offer.company_id,
  });

  const prevStatus = offer.status;
  const prevResponse = offer.response_status;
  offer.status = OFFER_STATUS.SENT;
  offer.response_status = OFFER_RESPONSE_STATUS.PENDING;
  offer.responded_at = null;
  offer.responded_by = null;
  offer.response_reason = "";
  offer.response_source = "ADMIN_REOPEN";
  offer.response_idempotency_key = undefined;
  offer.offer_version = Number(offer.offer_version || 1) + 1;
  offer.response_history = [
    ...(offer.response_history || []),
    {
      action: "OFFER_RESPONSE_REOPENED",
      previous_status: prevStatus,
      new_status: OFFER_STATUS.SENT,
      previous_response: prevResponse,
      new_response: OFFER_RESPONSE_STATUS.PENDING,
      reason,
      actor_id: actor.userId,
      actor_role: actor.role,
      source: "ADMIN_REOPEN",
      timestamp: new Date(),
    },
  ];
  await offer.save();

  const letter = await tbl_offer_letter.findOne({ offer_id: offer._id, is_current: true });
  if (letter) {
    letter.status = OFFER_LETTER_STATUS.ISSUED;
    letter.responded_at = null;
    await letter.save();
  }

  await writeAptitudeAudit({
    actor,
    targetId: offer._id,
    targetModel: "tbl_offer",
    instituteId: offer.institute_id,
    action: "OFFER_RESPONSE_REOPENED",
    changedFields: ["status", "response_status"],
    metadata: { reason, previous_response: prevResponse },
  });

  return offer;
}
