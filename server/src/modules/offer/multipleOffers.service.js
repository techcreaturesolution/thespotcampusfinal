import mongoose from "mongoose";
import tbl_offer from "./offer.model.js";
import tbl_offer_letter from "./offerLetter.model.js";
import tbl_joining_status from "./joiningStatus.model.js";
import tbl_placement_record from "./placementRecord.model.js";
import { authorizeOfferActor } from "./offer.service.js";
import { toObjectId, writeAptitudeAudit } from "../exam/aptitude.service.js";
import { recordRoundHistoryEvent } from "../interview/roundHistory.service.js";
import { dispatchApplicationNotification } from "../notifications/notification.service.js";
import {
  JOINING_STATUS,
  OFFER_LETTER_STATUS,
  OFFER_RESPONSE_STATUS,
  OFFER_STATUS,
  PLACEMENT_RECORD_STATUS,
  ROUND_HISTORY_EVENT_SOURCE,
  ROUND_HISTORY_VISIBILITY,
} from "../../utils/constants.js";

const STUDENT_ACCESSIBLE_LETTER_STATUSES = [
  OFFER_LETTER_STATUS.ISSUED,
  OFFER_LETTER_STATUS.VIEWED,
  OFFER_LETTER_STATUS.ACCEPTED,
  OFFER_LETTER_STATUS.DECLINED,
  OFFER_LETTER_STATUS.EXPIRED,
  OFFER_LETTER_STATUS.WITHDRAWN,
];

function isModelMethodActive(model, method = "find") {
  return mongoose.connection.readyState === 1 || model[method] !== mongoose.Model[method];
}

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

function getOfferCtc(offer) {
  const breakdownTotal = offer?.package_breakdown?.total_ctc;
  if (breakdownTotal !== undefined && breakdownTotal !== null) {
    return Number(breakdownTotal) || 0;
  }
  return Number(offer?.ctc || 0);
}

export function summarizeOffersPortfolio(offers = []) {
  const summary = {
    total: 0,
    pending: 0,
    accepted: 0,
    declined: 0,
    expired: 0,
    withdrawn: 0,
    draft_or_internal: 0,
    has_accepted_offer: false,
    has_accepted_conflict: false,
    accepted_offer_ids: [],
  };

  for (const offer of offers) {
    summary.total += 1;
    const status = String(offer?.status || "").toUpperCase();
    const responseStatus = String(offer?.response_status || "").toUpperCase();

    if (status === OFFER_STATUS.ACCEPTED) {
      summary.accepted += 1;
      if (offer?._id) summary.accepted_offer_ids.push(String(offer._id));
    } else if (status === OFFER_STATUS.DECLINED) {
      summary.declined += 1;
    } else if (status === OFFER_STATUS.EXPIRED) {
      summary.expired += 1;
    } else if (status === OFFER_STATUS.WITHDRAWN) {
      summary.withdrawn += 1;
    } else if (
      status === OFFER_STATUS.SENT &&
      (!responseStatus || responseStatus === OFFER_RESPONSE_STATUS.PENDING)
    ) {
      summary.pending += 1;
    } else {
      summary.draft_or_internal += 1;
    }
  }

  summary.has_accepted_offer = summary.accepted > 0;
  summary.has_accepted_conflict = summary.accepted > 1;
  return summary;
}

export function sortOffersList(offers = [], sortBy = "newest") {
  const copy = [...offers];
  const key = String(sortBy || "newest").toLowerCase();

  copy.sort((a, b) => {
    if (key === "highest_ctc") {
      return getOfferCtc(b) - getOfferCtc(a);
    }
    if (key === "lowest_ctc") {
      return getOfferCtc(a) - getOfferCtc(b);
    }
    if (key === "deadline") {
      const aTime = a?.response_deadline ? new Date(a.response_deadline).getTime() : Number.MAX_SAFE_INTEGER;
      const bTime = b?.response_deadline ? new Date(b.response_deadline).getTime() : Number.MAX_SAFE_INTEGER;
      return aTime - bTime;
    }
    const aCreated = a?.createdAt ? new Date(a.createdAt).getTime() : 0;
    const bCreated = b?.createdAt ? new Date(b.createdAt).getTime() : 0;
    return key === "oldest" ? aCreated - bCreated : bCreated - aCreated;
  });

  return copy;
}

export function buildOfferComparisonPayload(offers = []) {
  return offers.map((offer) => {
    const breakdown = offer?.package_breakdown || null;
    const snapshot = offer?.offer_snapshot || {};
    return {
      _id: offer?._id ? String(offer._id) : "",
      offer_number: offer?.offer_number || "",
      status: offer?.status || "",
      response_status: offer?.response_status || OFFER_RESPONSE_STATUS.PENDING,
      company_name: offer?.company_name || snapshot?.company_name || "",
      job_title: offer?.job_title || snapshot?.job_title || "",
      employment_type: offer?.employment_type || snapshot?.job_type || "",
      work_mode: offer?.work_mode || snapshot?.work_mode || "",
      location: offer?.location || snapshot?.location || "",
      joining_location: offer?.joining_location || snapshot?.joining_location || "",
      joining_date: offer?.joining_date || snapshot?.joining_date || null,
      response_deadline: offer?.response_deadline || null,
      ctc: getOfferCtc(offer),
      fixed_compensation: Number(
        breakdown?.fixed_ctc ?? offer?.fixed_compensation ?? 0,
      ),
      variable_compensation: Number(
        breakdown?.variable_pay ?? offer?.variable_compensation ?? 0,
      ),
      stipend: Number(breakdown?.stipend ?? offer?.stipend ?? 0),
      bonus: Number(breakdown?.joining_bonus ?? offer?.bonus ?? 0),
      currency: breakdown?.currency || offer?.currency || "INR",
      compensation_frequency:
        breakdown?.compensation_frequency || offer?.compensation_frequency || "ANNUAL",
      package_breakdown: breakdown,
      has_package_breakdown: Boolean(breakdown),
      responded_at: offer?.responded_at || null,
      response_reason: offer?.response_reason || "",
      createdAt: offer?.createdAt || null,
    };
  });
}

function normalizeComparisonIds(rawIds) {
  const list = Array.isArray(rawIds)
    ? rawIds
    : String(rawIds || "")
        .split(",")
        .map((id) => id.trim())
        .filter(Boolean);
  return [...new Set(list.map((id) => String(id).trim()).filter(Boolean))];
}

function assertStudentActor(actor) {
  if (!actor || !actor.userId) {
    throw httpError(401, "Authentication required");
  }
  if (actor.role !== "Student") {
    throw httpError(403, "Only students can access their personal offer portfolio");
  }
  return toObjectId(actor.userId, "student_id");
}

export async function getStudentOffersPortfolio(query = {}, actor = {}) {
  const studentId = assertStudentActor(actor);
  const allOffers = await resolveQuery(tbl_offer.find({ student_id: studentId }));
  const summary = summarizeOffersPortfolio(allOffers);

  const offerIds = allOffers.map((o) => o._id).filter(Boolean);
  const [joiningRecords, placementRecords, letters] = await Promise.all([
    isModelMethodActive(tbl_joining_status)
      ? resolveQuery(tbl_joining_status.find({ student_id: studentId }))
      : [],
    isModelMethodActive(tbl_placement_record)
      ? resolveQuery(tbl_placement_record.find({ student_id: studentId }))
      : [],
    offerIds.length > 0 && isModelMethodActive(tbl_offer_letter)
      ? resolveQuery(tbl_offer_letter.find({ offer_id: { $in: offerIds }, is_current: true }))
      : [],
  ]);

  const joiningByOffer = new Map(joiningRecords.map((j) => [String(j.offer_id), j]));
  const placementByOffer = new Map(placementRecords.map((p) => [String(p.offer_id), p]));
  const letterByOffer = new Map(letters.map((l) => [String(l.offer_id), l]));

  summary.joining_pending = joiningRecords.filter((j) =>
    [JOINING_STATUS.NOT_STARTED, JOINING_STATUS.EXPECTED, JOINING_STATUS.DEFERRED].includes(j.status),
  ).length;
  summary.joined = joiningRecords.filter((j) => j.status === JOINING_STATUS.JOINED).length;
  summary.placement_confirmed = placementRecords.filter(
    (p) => p.placement_status === PLACEMENT_RECORD_STATUS.CONFIRMED,
  ).length;

  let filtered = [...allOffers];
  if (query.status) {
    const targetStatus = String(query.status).trim().toUpperCase();
    filtered = filtered.filter((o) => String(o.status || "").toUpperCase() === targetStatus);
  }
  if (query.response_status) {
    const targetResp = String(query.response_status).trim().toUpperCase();
    filtered = filtered.filter(
      (o) => String(o.response_status || OFFER_RESPONSE_STATUS.PENDING).toUpperCase() === targetResp,
    );
  }
  if (query.classification) {
    const targetCls = String(query.classification).trim().toUpperCase();
    filtered = filtered.filter(
      (o) =>
        String(o?.dream_policy_evaluation?.company_type || "NORMAL").toUpperCase() === targetCls,
    );
  }
  if (query.search) {
    const needle = String(query.search).trim().toLowerCase();
    filtered = filtered.filter((o) => {
      const hay = `${o.offer_number || ""} ${o.company_name || ""} ${o.job_title || ""}`.toLowerCase();
      return hay.includes(needle);
    });
  }

  const sorted = sortOffersList(filtered, query.sort || "newest").map((o) => {
    const plain = typeof o.toObject === "function" ? o.toObject() : o;
    const j = joiningByOffer.get(String(plain._id)) || null;
    const p = placementByOffer.get(String(plain._id)) || null;
    const l = letterByOffer.get(String(plain._id)) || null;
    const accessibleLetter =
      l && STUDENT_ACCESSIBLE_LETTER_STATUSES.includes(String(l.status || "").toUpperCase())
        ? l
        : null;

    return {
      ...plain,
      dream_classification: plain?.dream_policy_evaluation?.company_type || "NORMAL",
      joining_summary: j
        ? {
            status: j.status,
            expected_joining_date: j.expected_joining_date,
            joining_date: j.joining_date,
            joining_location: j.joining_location,
            joining_mode: j.joining_mode,
            verified: Boolean(j.verified),
          }
        : null,
      placement_summary: p
        ? {
            _id: String(p._id),
            placement_status: p.placement_status,
            verification_status:
              p.verification_status || (p.verified ? "VERIFIED" : "PENDING"),
            verified: Boolean(p.verified),
            verified_at: p.verified_at || null,
            verification_remarks:
              p.verification_status === "REQUIRES_CORRECTION"
                ? p.verification_remarks || ""
                : "",
          }
        : null,
      offer_letter_available: Boolean(accessibleLetter),
      offer_letter_id: accessibleLetter?._id ? String(accessibleLetter._id) : null,
      can_accept:
        String(plain.status || "").toUpperCase() === OFFER_STATUS.SENT &&
        (!plain.response_status || plain.response_status === OFFER_RESPONSE_STATUS.PENDING) &&
        !summary.has_accepted_offer,
      can_decline:
        String(plain.status || "").toUpperCase() === OFFER_STATUS.SENT &&
        (!plain.response_status || plain.response_status === OFFER_RESPONSE_STATUS.PENDING),
    };
  });

  const page = Math.max(1, Number(query.page || 1));
  const limit = Math.min(100, Math.max(1, Number(query.limit || 20)));
  const total = sorted.length;
  const items = sorted.slice((page - 1) * limit, page * limit);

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

export async function getStudentOfferDetail(offerId, actor = {}) {
  const studentId = assertStudentActor(actor);
  const validOfferId = toObjectId(offerId, "offer_id");
  const offer = await tbl_offer.findById(validOfferId);
  if (!offer) {
    throw httpError(404, "Offer not found");
  }
  if (String(offer.student_id) !== String(studentId)) {
    throw httpError(403, "Access denied to another student's offer");
  }

  const rawLetter = await tbl_offer_letter.findOne({ offer_id: offer._id, is_current: true });
  const letter =
    rawLetter &&
    STUDENT_ACCESSIBLE_LETTER_STATUSES.includes(String(rawLetter.status || "").toUpperCase())
      ? rawLetter
      : null;

  const [joiningStatus, placementRecord] = await Promise.all([
    isModelMethodActive(tbl_joining_status, "findOne")
      ? tbl_joining_status.findOne({ offer_id: offer._id })
      : null,
    isModelMethodActive(tbl_placement_record, "findOne")
      ? tbl_placement_record.findOne({ offer_id: offer._id })
      : null,
  ]);

  let hasOtherAcceptedOffer = false;
  if (isModelMethodActive(tbl_offer, "find")) {
    const acceptedOffers = await resolveQuery(
      tbl_offer.find({ student_id: studentId, status: OFFER_STATUS.ACCEPTED }),
    );
    hasOtherAcceptedOffer = acceptedOffers.some(
      (item) => String(item._id) !== String(offer._id),
    );
  }

  return {
    offer,
    letter,
    joining_status: joiningStatus || null,
    placement_record: placementRecord
      ? {
          _id: String(placementRecord._id),
          placement_status: placementRecord.placement_status,
          verification_status:
            placementRecord.verification_status ||
            (placementRecord.verified ? "VERIFIED" : "PENDING"),
          verified: Boolean(placementRecord.verified),
          verified_at: placementRecord.verified_at || null,
          placement_type: placementRecord.placement_type,
          joining_date: placementRecord.joining_date || null,
          package_snapshot: placementRecord.package_snapshot || null,
        }
      : null,
    has_other_accepted_offer: hasOtherAcceptedOffer,
  };
}

export async function compareStudentOffers(rawOfferIds, actor = {}) {
  const studentId = assertStudentActor(actor);
  const normalizedIds = normalizeComparisonIds(rawOfferIds);
  if (normalizedIds.length < 2) {
    throw httpError(400, "Select at least 2 offers to compare");
  }
  if (normalizedIds.length > 10) {
    throw httpError(400, "Cannot compare more than 10 offers at once");
  }

  const validIds = normalizedIds.map((id) => toObjectId(id, "offer_id"));
  const foundOffers = await resolveQuery(tbl_offer.find({ _id: { $in: validIds } }));

  const byId = new Map(foundOffers.map((o) => [String(o._id), o]));
  const ordered = [];
  for (const id of validIds) {
    const match = byId.get(String(id));
    if (!match) {
      throw httpError(404, `Offer ${id} not found`);
    }
    if (String(match.student_id) !== String(studentId)) {
      throw httpError(403, "Access denied: cannot compare another student's offer");
    }
    ordered.push(match);
  }

  return {
    summary: summarizeOffersPortfolio(ordered),
    items: buildOfferComparisonPayload(ordered),
  };
}

export async function getTpoMultipleOffersDashboard(query = {}, actor = {}) {
  const scope = await authorizeOfferActor(actor, {
    instituteId: query.institute_id || query.instituteId,
    companyId: query.company_id || query.companyId,
  });

  const filter = {};
  if (scope.scopeType === "INSTITUTE") {
    filter.institute_id = scope.instituteId;
  } else if (scope.scopeType === "COMPANY") {
    filter.company_id = scope.companyId;
  } else {
    if (query.institute_id) filter.institute_id = toObjectId(query.institute_id, "institute_id");
    if (query.company_id) filter.company_id = toObjectId(query.company_id, "company_id");
  }

  if (query.student_id) filter.student_id = toObjectId(query.student_id, "student_id");
  if (query.job_id) filter.job_id = toObjectId(query.job_id, "job_id");
  if (query.placement_drive_id) {
    filter.placement_drive_id = toObjectId(query.placement_drive_id, "placement_drive_id");
  }
  if (query.status) filter.status = String(query.status).trim().toUpperCase();
  if (query.response_status) {
    filter.response_status = String(query.response_status).trim().toUpperCase();
  }

  const offers = await resolveQuery(tbl_offer.find(filter));
  const grouped = new Map();

  for (const offer of offers) {
    const sid = String(offer.student_id || "");
    if (!sid) continue;
    if (!grouped.has(sid)) {
      grouped.set(sid, {
        student_id: sid,
        student_name: offer?.offer_snapshot?.candidate_name || "",
        student_email: offer?.offer_snapshot?.candidate_email || "",
        offers: [],
      });
    }
    const entry = grouped.get(sid);
    if (!entry.student_name && offer?.offer_snapshot?.candidate_name) {
      entry.student_name = offer.offer_snapshot.candidate_name;
    }
    if (!entry.student_email && offer?.offer_snapshot?.candidate_email) {
      entry.student_email = offer.offer_snapshot.candidate_email;
    }
    entry.offers.push(offer);
  }

  let portfolios = Array.from(grouped.values()).map((group) => {
    const sorted = sortOffersList(group.offers, query.sort || "newest");
    const summary = summarizeOffersPortfolio(sorted);
    return {
      student_id: group.student_id,
      student_name: group.student_name,
      student_email: group.student_email,
      summary,
      has_multiple_offers: summary.total > 1,
      has_accepted_conflict: summary.has_accepted_conflict,
      offers: sorted,
    };
  });

  if (String(query.only_multiple) === "true") {
    portfolios = portfolios.filter((p) => p.has_multiple_offers);
  }
  if (String(query.only_conflicts) === "true") {
    portfolios = portfolios.filter((p) => p.has_accepted_conflict);
  }

  portfolios.sort((a, b) => {
    if (a.has_accepted_conflict !== b.has_accepted_conflict) {
      return a.has_accepted_conflict ? -1 : 1;
    }
    return b.summary.total - a.summary.total;
  });

  const page = Math.max(1, Number(query.page || 1));
  const limit = Math.min(100, Math.max(1, Number(query.limit || 20)));
  const total = portfolios.length;
  const items = portfolios.slice((page - 1) * limit, page * limit);

  return {
    items,
    overall_summary: summarizeOffersPortfolio(offers),
    pagination: {
      page,
      limit,
      total,
      total_pages: Math.max(1, Math.ceil(total / limit)),
    },
  };
}

export async function getManagerStudentOffers(studentId, query = {}, actor = {}) {
  const validStudentId = toObjectId(studentId, "student_id");
  const scope = await authorizeOfferActor(actor, {
    instituteId: query.institute_id || query.instituteId,
    companyId: query.company_id || query.companyId,
  });

  const filter = { student_id: validStudentId };
  if (scope.scopeType === "INSTITUTE") {
    filter.institute_id = scope.instituteId;
  } else if (scope.scopeType === "COMPANY") {
    filter.company_id = scope.companyId;
  }

  const offers = await resolveQuery(tbl_offer.find(filter));
  if (scope.scopeType === "INSTITUTE") {
    const crossTenant = offers.find(
      (o) => String(o.institute_id) !== String(scope.instituteId),
    );
    if (crossTenant) {
      throw httpError(403, "Cross-institute offer access denied");
    }
  }

  const sorted = sortOffersList(offers, query.sort || "newest");
  return {
    student_id: String(validStudentId),
    summary: summarizeOffersPortfolio(sorted),
    offers: sorted,
    comparison: buildOfferComparisonPayload(sorted),
  };
}

export async function resolveMultipleAcceptedOffersConflict(studentId, payload = {}, actor = {}) {
  if (!actor || !actor.userId) {
    throw httpError(401, "Authentication required");
  }
  if (!["Admin", "TPO"].includes(actor.role)) {
    throw httpError(403, "Only Admin or TPO can resolve multiple accepted offer conflicts");
  }

  const validStudentId = toObjectId(studentId, "student_id");
  const winningOfferId = toObjectId(payload.winning_offer_id, "winning_offer_id");
  const reason = String(payload.reason || "").trim();
  if (reason.length < 5) {
    throw httpError(400, "A resolution reason of at least 5 characters is required");
  }

  const scope = await authorizeOfferActor(actor, {
    instituteId: payload.institute_id,
  });

  const filter = {
    student_id: validStudentId,
    ...(scope.scopeType === "INSTITUTE" ? { institute_id: scope.instituteId } : {}),
  };

  const studentOffers = await resolveQuery(tbl_offer.find(filter));
  const winningOffer = studentOffers.find(
    (o) => String(o._id) === String(winningOfferId),
  );
  if (!winningOffer) {
    throw httpError(404, "Winning offer not found for this student");
  }
  if (
    scope.scopeType === "INSTITUTE" &&
    String(winningOffer.institute_id) !== String(scope.instituteId)
  ) {
    throw httpError(403, "Cross-institute offer conflict resolution denied");
  }
  if (
    ![OFFER_STATUS.ACCEPTED, OFFER_STATUS.SENT].includes(winningOffer.status)
  ) {
    throw httpError(
      400,
      `Winning offer must be ACCEPTED or SENT (current: ${winningOffer.status})`,
    );
  }

  const now = new Date();
  const supersededOffers = [];

  for (const offer of studentOffers) {
    if (String(offer._id) === String(winningOfferId)) continue;
    if (offer.status !== OFFER_STATUS.ACCEPTED) continue;

    const historyEntry = {
      action: "OFFER_CONFLICT_RESOLVED",
      previous_status: offer.status,
      new_status: OFFER_STATUS.WITHDRAWN,
      previous_response: offer.response_status || OFFER_RESPONSE_STATUS.ACCEPTED,
      new_response: OFFER_RESPONSE_STATUS.WITHDRAWN,
      reason,
      actor_id: actor.userId,
      actor_role: actor.role,
      source: "TPO_CONFLICT_RESOLUTION",
      timestamp: now,
    };

    const hasAtomicUpdate =
      mongoose.connection.readyState === 1 ||
      tbl_offer.findOneAndUpdate !== mongoose.Model.findOneAndUpdate;

    let updated = offer;
    if (hasAtomicUpdate) {
      updated = await tbl_offer.findOneAndUpdate(
        { _id: offer._id },
        {
          $set: {
            status: OFFER_STATUS.WITHDRAWN,
            response_status: OFFER_RESPONSE_STATUS.WITHDRAWN,
            response_reason: reason,
            updated_by: actor.userId,
          },
          $inc: { offer_version: 1 },
          $push: { response_history: historyEntry },
        },
        { new: true },
      );
    } else {
      offer.status = OFFER_STATUS.WITHDRAWN;
      offer.response_status = OFFER_RESPONSE_STATUS.WITHDRAWN;
      offer.response_reason = reason;
      offer.updated_by = actor.userId;
      offer.offer_version = Number(offer.offer_version || 1) + 1;
      offer.response_history = [...(offer.response_history || []), historyEntry];
      if (typeof offer.save === "function") {
        updated = await offer.save();
      }
    }

    supersededOffers.push(updated);

    await writeAptitudeAudit({
      actor,
      targetId: offer._id,
      targetModel: "tbl_offer",
      instituteId: offer.institute_id,
      companyId: offer.company_id,
      action: "OFFER_CONFLICT_RESOLVED",
      changedFields: ["status", "response_status", "response_reason"],
      metadata: {
        winning_offer_id: String(winningOfferId),
        superseded_offer_id: String(offer._id),
        reason,
      },
    });

    await recordRoundHistoryEvent({
      institute_id: offer.institute_id,
      application_id: offer.application_id,
      student_id: offer.student_id,
      placement_drive_id: offer.placement_drive_id,
      job_id: offer.job_id,
      event_type: "OFFER_CONFLICT_RESOLVED",
      event_status: OFFER_STATUS.WITHDRAWN,
      title: `Offer Conflict Resolved (${offer.offer_number})`,
      summary: `Superseded in favor of ${winningOffer.offer_number}: ${reason}`,
      actor_id: actor.userId,
      actor_role: actor.role,
      event_source: ROUND_HISTORY_EVENT_SOURCE.OFFER,
      source_entity: "tbl_offer",
      source_entity_id: offer._id,
      visibility: ROUND_HISTORY_VISIBILITY.INTERNAL,
    });
  }

  await dispatchApplicationNotification({
    instituteId: winningOffer.institute_id,
    applicationId: winningOffer.application_id,
    driveId: winningOffer.placement_drive_id,
    eventType: "OFFER_CONFLICT_RESOLVED",
    recipients: [{ userId: validStudentId, role: "Student" }],
    context: {
      title: "Offer Portfolio Updated",
      message: `Placement office resolved multiple accepted offers. Active offer retained: ${winningOffer.offer_number}.`,
      link: "/dashboard/student/offers-portfolio",
    },
    idempotencySuffix: `${winningOffer._id}_${now.getTime()}`,
  }).catch(() => {});

  return {
    student_id: String(validStudentId),
    winning_offer_id: String(winningOfferId),
    superseded_count: supersededOffers.length,
    superseded_offers: supersededOffers,
  };
}
