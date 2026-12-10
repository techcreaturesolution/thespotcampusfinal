import mongoose from "mongoose";
import tbl_company from "../company/company.model.js";
import tbl_offer from "./offer.model.js";
import tbl_joining_status from "./joiningStatus.model.js";
import tbl_dream_company_policy, {
  tbl_dream_company_entry,
  tbl_dream_policy_evaluation,
} from "./dreamCompanyPolicy.model.js";
import { authorizeOfferActor } from "./offer.service.js";
import { toObjectId, writeAptitudeAudit } from "../exam/aptitude.service.js";
import { dispatchApplicationNotification } from "../notifications/notification.service.js";
import {
  DREAM_COMPANY_CLASSIFICATION,
  DREAM_POLICY_AUDIT_EVENTS,
  DREAM_POLICY_JOB_SCOPE,
  DREAM_POLICY_STATUS,
  JOINING_STATUS,
  OFFER_STATUS,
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

function getOfferCtc(offer) {
  const breakdownTotal = offer?.package_breakdown?.total_ctc;
  if (breakdownTotal !== undefined && breakdownTotal !== null) {
    return Number(breakdownTotal) || 0;
  }
  return Number(offer?.ctc || 0);
}

function parseOptionalDate(raw, fieldName) {
  if (raw === undefined || raw === null || raw === "") return null;
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) {
    throw httpError(400, `Invalid date for ${fieldName}`);
  }
  return d;
}

function validateDateWindow(effectiveFrom, effectiveTo) {
  if (effectiveFrom && effectiveTo && effectiveTo.getTime() < effectiveFrom.getTime()) {
    throw httpError(400, "effective_to cannot precede effective_from");
  }
}

export function isWithinEffectiveDates(doc, atDate = new Date()) {
  const ts = new Date(atDate).getTime();
  if (doc?.effective_from && ts < new Date(doc.effective_from).getTime()) return false;
  if (doc?.effective_to && ts > new Date(doc.effective_to).getTime()) return false;
  return true;
}

function matchesJobScope(policyScope, employmentType) {
  const scope = String(policyScope || DREAM_POLICY_JOB_SCOPE.ALL).toUpperCase();
  if (scope === DREAM_POLICY_JOB_SCOPE.ALL) return true;
  const type = String(employmentType || "FULL_TIME").toUpperCase();
  if (scope === DREAM_POLICY_JOB_SCOPE.FULL_TIME_ONLY) {
    return !type.includes("INTERN");
  }
  if (scope === DREAM_POLICY_JOB_SCOPE.INTERNSHIP_ONLY) {
    return type.includes("INTERN");
  }
  return true;
}

async function authorizePolicyManager(actor, { instituteId, allowAdminAll = false } = {}) {
  if (!actor || !actor.userId) {
    throw httpError(401, "Authentication required");
  }
  if (!["Admin", "TPO", "College"].includes(actor.role)) {
    throw httpError(403, "Only Admin, TPO, or College can manage Dream Company Policy");
  }
  const scope = await authorizeOfferActor(actor, { instituteId });
  const resolvedInstituteId = scope.instituteId || instituteId || null;
  if (!resolvedInstituteId) {
    if (allowAdminAll && scope.scopeType === "ADMIN") {
      return null;
    }
    throw httpError(400, "institute_id is required");
  }
  return toObjectId(resolvedInstituteId, "institute_id");
}

function normalizeRules(raw = {}, existing = {}) {
  const maxDream = Number(
    raw.max_dream_offers_accepted ?? existing.max_dream_offers_accepted ?? 1,
  );
  if (!Number.isFinite(maxDream) || maxDream < 1) {
    throw httpError(400, "max_dream_offers_accepted must be at least 1");
  }
  const maxSuperDream = Number(
    raw.max_super_dream_offers_accepted ?? existing.max_super_dream_offers_accepted ?? 1,
  );
  if (!Number.isFinite(maxSuperDream) || maxSuperDream < 1) {
    throw httpError(400, "max_super_dream_offers_accepted must be at least 1");
  }
  const thresholdCtc = Number(
    raw.package_threshold_ctc ?? existing.package_threshold_ctc ?? 0,
  );
  if (!Number.isFinite(thresholdCtc) || thresholdCtc < 0) {
    throw httpError(400, "package_threshold_ctc must be non-negative");
  }
  const superDreamThresholdCtc = Number(
    raw.super_dream_package_threshold_ctc ?? existing.super_dream_package_threshold_ctc ?? 0,
  );
  if (!Number.isFinite(superDreamThresholdCtc) || superDreamThresholdCtc < 0) {
    throw httpError(400, "super_dream_package_threshold_ctc must be non-negative");
  }
  const supersedeAction = String(
    raw.supersede_action || existing.supersede_action || OFFER_STATUS.WITHDRAWN,
  )
    .trim()
    .toUpperCase();
  if (![OFFER_STATUS.WITHDRAWN, OFFER_STATUS.CANCELLED].includes(supersedeAction)) {
    throw httpError(400, "supersede_action must be WITHDRAWN or CANCELLED");
  }

  return {
    max_dream_offers_accepted: maxDream,
    max_super_dream_offers_accepted: maxSuperDream,
    allow_dream_after_normal_accept: Boolean(
      raw.allow_dream_after_normal_accept ?? existing.allow_dream_after_normal_accept ?? true,
    ),
    allow_super_dream_after_normal_accept: Boolean(
      raw.allow_super_dream_after_normal_accept ??
        existing.allow_super_dream_after_normal_accept ??
        true,
    ),
    allow_super_dream_after_dream_accept: Boolean(
      raw.allow_super_dream_after_dream_accept ??
        existing.allow_super_dream_after_dream_accept ??
        true,
    ),
    block_lower_priority_after_dream_accept: Boolean(
      raw.block_lower_priority_after_dream_accept ??
        existing.block_lower_priority_after_dream_accept ??
        true,
    ),
    block_lower_tier_after_super_dream_accept: Boolean(
      raw.block_lower_tier_after_super_dream_accept ??
        existing.block_lower_tier_after_super_dream_accept ??
        true,
    ),
    block_new_offers_after_dream_joined: Boolean(
      raw.block_new_offers_after_dream_joined ??
        existing.block_new_offers_after_dream_joined ??
        true,
    ),
    block_new_offers_after_super_dream_joined: Boolean(
      raw.block_new_offers_after_super_dream_joined ??
        existing.block_new_offers_after_super_dream_joined ??
        true,
    ),
    package_threshold_enabled: Boolean(
      raw.package_threshold_enabled ?? existing.package_threshold_enabled ?? false,
    ),
    package_threshold_ctc: thresholdCtc,
    super_dream_package_threshold_enabled: Boolean(
      raw.super_dream_package_threshold_enabled ??
        existing.super_dream_package_threshold_enabled ??
        false,
    ),
    super_dream_package_threshold_ctc: superDreamThresholdCtc,
    supersede_action: supersedeAction,
  };
}

export async function listPolicies(query = {}, actor = {}) {
  const instituteId = await authorizePolicyManager(actor, {
    instituteId: query.institute_id || query.instituteId,
    allowAdminAll: true,
  });
  const filter = {};
  if (instituteId) filter.institute_id = instituteId;
  if (query.status) filter.status = String(query.status).trim().toUpperCase();
  const items = await resolveQuery(tbl_dream_company_policy.find(filter));
  return { items };
}

export async function createPolicy(payload = {}, actor = {}) {
  const instituteId = await authorizePolicyManager(actor, {
    instituteId: payload.institute_id || payload.instituteId,
  });
  const policyName = String(payload.policy_name || payload.name || "").trim();
  if (policyName.length < 3) {
    throw httpError(400, "policy_name must be at least 3 characters");
  }

  const effectiveFrom = parseOptionalDate(payload.effective_from, "effective_from");
  const effectiveTo = parseOptionalDate(payload.effective_to, "effective_to");
  validateDateWindow(effectiveFrom, effectiveTo);

  const jobScope = String(
    payload.job_scope || DREAM_POLICY_JOB_SCOPE.FULL_TIME_ONLY,
  )
    .trim()
    .toUpperCase();
  if (!Object.values(DREAM_POLICY_JOB_SCOPE).includes(jobScope)) {
    throw httpError(400, `Invalid job_scope: ${jobScope}`);
  }

  const created = await tbl_dream_company_policy.create({
    institute_id: instituteId,
    policy_name: policyName,
    description: String(payload.description || "").trim(),
    enabled: false,
    status: DREAM_POLICY_STATUS.DRAFT,
    version: 1,
    effective_from: effectiveFrom,
    effective_to: effectiveTo,
    placement_drive_id: payload.placement_drive_id
      ? toObjectId(payload.placement_drive_id, "placement_drive_id")
      : null,
    job_scope: jobScope,
    rules: normalizeRules(payload.rules || payload),
    created_by: actor.userId,
    updated_by: actor.userId,
  });

  await writeAptitudeAudit({
    actor,
    targetId: created._id,
    targetModel: "tbl_dream_company_policy",
    instituteId,
    action: DREAM_POLICY_AUDIT_EVENTS.CREATED,
    metadata: { policy_name: created.policy_name, version: created.version },
  });

  return created;
}

export async function updatePolicy(policyId, payload = {}, actor = {}) {
  const validId = toObjectId(policyId, "policy_id");
  const existing = await tbl_dream_company_policy.findById(validId);
  if (!existing) {
    throw httpError(404, "Dream Company Policy not found");
  }
  const instituteId = await authorizePolicyManager(actor, {
    instituteId: existing.institute_id,
  });
  if (String(existing.institute_id) !== String(instituteId)) {
    throw httpError(403, "Cross-institute policy access denied");
  }

  const effectiveFrom =
    payload.effective_from !== undefined
      ? parseOptionalDate(payload.effective_from, "effective_from")
      : existing.effective_from;
  const effectiveTo =
    payload.effective_to !== undefined
      ? parseOptionalDate(payload.effective_to, "effective_to")
      : existing.effective_to;
  validateDateWindow(effectiveFrom, effectiveTo);

  if (payload.policy_name || payload.name) {
    existing.policy_name = String(payload.policy_name || payload.name).trim();
  }
  if (payload.description !== undefined) {
    existing.description = String(payload.description || "").trim();
  }
  if (payload.job_scope) {
    const scope = String(payload.job_scope).trim().toUpperCase();
    if (!Object.values(DREAM_POLICY_JOB_SCOPE).includes(scope)) {
      throw httpError(400, `Invalid job_scope: ${scope}`);
    }
    existing.job_scope = scope;
  }
  existing.effective_from = effectiveFrom;
  existing.effective_to = effectiveTo;
  existing.rules = normalizeRules(payload.rules || payload, existing.rules || {});
  existing.version = Number(existing.version || 1) + 1;
  existing.updated_by = actor.userId;

  const saved = typeof existing.save === "function" ? await existing.save() : existing;

  await writeAptitudeAudit({
    actor,
    targetId: saved._id,
    targetModel: "tbl_dream_company_policy",
    instituteId,
    action: DREAM_POLICY_AUDIT_EVENTS.UPDATED,
    metadata: { version: saved.version },
  });

  return saved;
}

export async function activatePolicy(policyId, actor = {}) {
  const validId = toObjectId(policyId, "policy_id");
  const policy = await tbl_dream_company_policy.findById(validId);
  if (!policy) {
    throw httpError(404, "Dream Company Policy not found");
  }
  const instituteId = await authorizePolicyManager(actor, {
    instituteId: policy.institute_id,
  });
  if (String(policy.institute_id) !== String(instituteId)) {
    throw httpError(403, "Cross-institute policy access denied");
  }

  if (
    mongoose.connection.readyState === 1 ||
    tbl_dream_company_policy.updateMany !== mongoose.Model.updateMany
  ) {
    await tbl_dream_company_policy.updateMany(
      {
        institute_id: instituteId,
        placement_drive_id: policy.placement_drive_id || null,
        status: DREAM_POLICY_STATUS.ACTIVE,
        _id: { $ne: policy._id },
      },
      {
        $set: {
          status: DREAM_POLICY_STATUS.INACTIVE,
          enabled: false,
          updated_by: actor.userId,
        },
      },
    );
  }

  policy.status = DREAM_POLICY_STATUS.ACTIVE;
  policy.enabled = true;
  policy.updated_by = actor.userId;
  const saved = typeof policy.save === "function" ? await policy.save() : policy;

  await writeAptitudeAudit({
    actor,
    targetId: saved._id,
    targetModel: "tbl_dream_company_policy",
    instituteId,
    action: DREAM_POLICY_AUDIT_EVENTS.ACTIVATED,
    metadata: { version: saved.version },
  });

  return saved;
}

export async function deactivatePolicy(policyId, actor = {}) {
  const validId = toObjectId(policyId, "policy_id");
  const policy = await tbl_dream_company_policy.findById(validId);
  if (!policy) {
    throw httpError(404, "Dream Company Policy not found");
  }
  const instituteId = await authorizePolicyManager(actor, {
    instituteId: policy.institute_id,
  });
  if (String(policy.institute_id) !== String(instituteId)) {
    throw httpError(403, "Cross-institute policy access denied");
  }

  policy.status = DREAM_POLICY_STATUS.INACTIVE;
  policy.enabled = false;
  policy.updated_by = actor.userId;
  const saved = typeof policy.save === "function" ? await policy.save() : policy;

  await writeAptitudeAudit({
    actor,
    targetId: saved._id,
    targetModel: "tbl_dream_company_policy",
    instituteId,
    action: DREAM_POLICY_AUDIT_EVENTS.DEACTIVATED,
    metadata: { version: saved.version },
  });

  return saved;
}

export async function listDreamCompanies(query = {}, actor = {}) {
  const instituteId = await authorizePolicyManager(actor, {
    instituteId: query.institute_id || query.instituteId,
    allowAdminAll: true,
  });
  const filter = { active: true };
  if (instituteId) filter.institute_id = instituteId;
  if (query.policy_id) filter.policy_id = toObjectId(query.policy_id, "policy_id");
  const items = await resolveQuery(tbl_dream_company_entry.find(filter));
  return { items };
}

export async function assignDreamCompany(payload = {}, actor = {}) {
  const policyId = toObjectId(payload.policy_id, "policy_id");
  const companyId = toObjectId(payload.company_id, "company_id");

  const policy = await tbl_dream_company_policy.findById(policyId);
  if (!policy) {
    throw httpError(404, "Dream Company Policy not found");
  }
  const instituteId = await authorizePolicyManager(actor, {
    instituteId: policy.institute_id,
  });
  if (String(policy.institute_id) !== String(instituteId)) {
    throw httpError(403, "Cross-institute policy access denied");
  }

  const company = await tbl_company.findById(companyId);
  if (!company) {
    throw httpError(404, "Company not found in Company Master");
  }

  const priority = Number(payload.priority ?? 1);
  if (!Number.isInteger(priority) || priority < 1) {
    throw httpError(400, "priority must be a positive integer (1 = highest priority)");
  }
  const classification = String(
    payload.classification || DREAM_COMPANY_CLASSIFICATION.DREAM_COMPANY,
  )
    .trim()
    .toUpperCase();
  if (
    ![
      DREAM_COMPANY_CLASSIFICATION.DREAM_COMPANY,
      DREAM_COMPANY_CLASSIFICATION.SUPER_DREAM,
    ].includes(classification)
  ) {
    throw httpError(400, `Invalid classification: ${classification}`);
  }

  const effectiveFrom = parseOptionalDate(payload.effective_from, "effective_from");
  const effectiveTo = parseOptionalDate(payload.effective_to, "effective_to");
  validateDateWindow(effectiveFrom, effectiveTo);

  const entry = await tbl_dream_company_entry.findOneAndUpdate(
    { institute_id: instituteId, policy_id: policyId, company_id: companyId },
    {
      $set: {
        classification,
        priority,
        effective_from: effectiveFrom,
        effective_to: effectiveTo,
        active: true,
        updated_by: actor.userId,
      },
      $setOnInsert: {
        institute_id: instituteId,
        policy_id: policyId,
        company_id: companyId,
        created_by: actor.userId,
      },
    },
    { upsert: true, new: true },
  );

  await writeAptitudeAudit({
    actor,
    targetId: entry._id,
    targetModel: "tbl_dream_company_entry",
    instituteId,
    companyId,
    action: DREAM_POLICY_AUDIT_EVENTS.COMPANY_ASSIGNED,
    metadata: { policy_id: String(policyId), priority, classification },
  });

  return entry;
}

export async function removeDreamCompany(companyId, query = {}, actor = {}) {
  const validCompanyId = toObjectId(companyId, "company_id");
  const instituteId = await authorizePolicyManager(actor, {
    instituteId: query.institute_id || query.instituteId,
  });
  const filter = { institute_id: instituteId, company_id: validCompanyId, active: true };
  if (query.policy_id) filter.policy_id = toObjectId(query.policy_id, "policy_id");

  const updated = await tbl_dream_company_entry.findOneAndUpdate(
    filter,
    { $set: { active: false, updated_by: actor.userId } },
    { new: true },
  );
  if (!updated) {
    throw httpError(404, "Dream company mapping not found");
  }

  await writeAptitudeAudit({
    actor,
    targetId: updated._id,
    targetModel: "tbl_dream_company_entry",
    instituteId,
    companyId: validCompanyId,
    action: DREAM_POLICY_AUDIT_EVENTS.COMPANY_REMOVED,
  });

  return updated;
}

export async function resolveActivePolicy({
  instituteId,
  placementDriveId = null,
  atDate = new Date(),
}) {
  const policies = await resolveQuery(
    tbl_dream_company_policy.find({
      institute_id: instituteId,
      status: DREAM_POLICY_STATUS.ACTIVE,
      enabled: true,
    }),
  );
  const valid = policies.filter((p) => isWithinEffectiveDates(p, atDate));
  if (placementDriveId) {
    const driveSpecific = valid.find(
      (p) => p.placement_drive_id && String(p.placement_drive_id) === String(placementDriveId),
    );
    if (driveSpecific) return driveSpecific;
  }
  return valid.find((p) => !p.placement_drive_id) || null;
}

function classifyCompanyForOffer({ policy, offer, entries = [], atDate = new Date() }) {
  const match = entries.find(
    (e) =>
      e.active !== false &&
      String(e.policy_id) === String(policy._id) &&
      String(e.company_id) === String(offer.company_id) &&
      isWithinEffectiveDates(e, atDate),
  );
  if (match) {
    return {
      companyType: match.classification || DREAM_COMPANY_CLASSIFICATION.DREAM_COMPANY,
      priority: Number(match.priority || 1),
    };
  }
  const rules = policy.rules || {};
  const ctc = getOfferCtc(offer);
  if (
    rules.super_dream_package_threshold_enabled &&
    ctc >= Number(rules.super_dream_package_threshold_ctc || 0)
  ) {
    return {
      companyType: DREAM_COMPANY_CLASSIFICATION.SUPER_DREAM,
      priority: 1,
    };
  }
  if (
    rules.package_threshold_enabled &&
    ctc >= Number(rules.package_threshold_ctc || 0)
  ) {
    return {
      companyType: DREAM_COMPANY_CLASSIFICATION.DREAM_COMPANY,
      priority: 2,
    };
  }
  return {
    companyType: DREAM_COMPANY_CLASSIFICATION.NORMAL,
    priority: 9999,
  };
}

export async function evaluateDreamCompanyPolicy({
  offer,
  studentId = null,
  checkpoint = "OFFER_ACCEPTANCE",
  atDate = new Date(),
  actor = null,
  persist = true,
}) {
  const targetStudentId = studentId || offer?.student_id;
  const policy = await resolveActivePolicy({
    instituteId: offer.institute_id,
    placementDriveId: offer.placement_drive_id,
    atDate,
  });

  if (!policy || !matchesJobScope(policy.job_scope, offer.employment_type)) {
    return {
      allowed: true,
      reason: null,
      policyApplied: false,
      policyId: null,
      policyVersion: null,
      companyType: DREAM_COMPANY_CLASSIFICATION.NORMAL,
      priority: 9999,
      conflictingOfferIds: [],
      supersedesOfferIds: [],
      supersedeAction: OFFER_STATUS.WITHDRAWN,
    };
  }

  const entries = await resolveQuery(
    tbl_dream_company_entry.find({
      institute_id: offer.institute_id,
      policy_id: policy._id,
      active: true,
    }),
  );

  const currentClass = classifyCompanyForOffer({ policy, offer, entries, atDate });
  const isCurrentDream = currentClass.companyType !== DREAM_COMPANY_CLASSIFICATION.NORMAL;

  const studentOffers = await resolveQuery(
    tbl_offer.find({
      institute_id: offer.institute_id,
      student_id: targetStudentId,
    }),
  );

  const joiningRecords = await resolveQuery(
    tbl_joining_status.find({
      institute_id: offer.institute_id,
      student_id: targetStudentId,
    }),
  );
  const joiningByOffer = new Map(joiningRecords.map((j) => [String(j.offer_id), j]));

  const rules = policy.rules || {};
  let allowed = true;
  let reason = null;
  const conflictingOfferIds = [];
  const supersedesOfferIds = [];

  const otherOffers = studentOffers.filter((o) => String(o._id) !== String(offer._id));

  for (const other of otherOffers) {
    const otherClass = classifyCompanyForOffer({ policy, offer: other, entries, atDate });
    const otherJoining = joiningByOffer.get(String(other._id));
    const isOtherJoined = otherJoining?.status === JOINING_STATUS.JOINED;

    if (
      rules.block_new_offers_after_super_dream_joined &&
      otherClass.companyType === DREAM_COMPANY_CLASSIFICATION.SUPER_DREAM &&
      isOtherJoined
    ) {
      allowed = false;
      reason = "Student has already joined a Super Dream Company offer";
      conflictingOfferIds.push(String(other._id));
      break;
    }

    if (
      rules.block_new_offers_after_dream_joined &&
      otherClass.companyType === DREAM_COMPANY_CLASSIFICATION.DREAM_COMPANY &&
      isOtherJoined
    ) {
      allowed = false;
      reason = "Student has already joined a Dream Company offer";
      conflictingOfferIds.push(String(other._id));
      break;
    }
  }

  if (allowed && checkpoint !== "OFFER_CREATION") {
    const acceptedOthers = otherOffers.filter((o) => o.status === OFFER_STATUS.ACCEPTED);
    const acceptedSuperDreamOthers = [];
    const acceptedDreamOthers = [];
    const acceptedNormalOthers = [];

    for (const other of acceptedOthers) {
      const otherClass = classifyCompanyForOffer({ policy, offer: other, entries, atDate });
      if (otherClass.companyType === DREAM_COMPANY_CLASSIFICATION.SUPER_DREAM) {
        acceptedSuperDreamOthers.push({ offer: other, ...otherClass });
      } else if (otherClass.companyType === DREAM_COMPANY_CLASSIFICATION.DREAM_COMPANY) {
        acceptedDreamOthers.push({ offer: other, ...otherClass });
      } else {
        acceptedNormalOthers.push(other);
      }
    }

    const isCurrentSuperDream =
      currentClass.companyType === DREAM_COMPANY_CLASSIFICATION.SUPER_DREAM;

    if (acceptedSuperDreamOthers.length > 0) {
      if (!isCurrentSuperDream && rules.block_lower_tier_after_super_dream_accept !== false) {
        allowed = false;
        reason = "Student already accepted a Super Dream Company offer";
        conflictingOfferIds.push(...acceptedSuperDreamOthers.map((d) => String(d.offer._id)));
      } else if (
        isCurrentSuperDream &&
        acceptedSuperDreamOthers.length >= Number(rules.max_super_dream_offers_accepted || 1)
      ) {
        allowed = false;
        reason = "Student already accepted a Super Dream Company offer";
        conflictingOfferIds.push(...acceptedSuperDreamOthers.map((d) => String(d.offer._id)));
      }
    } else if (acceptedDreamOthers.length > 0) {
      if (isCurrentSuperDream) {
        if (rules.allow_super_dream_after_dream_accept !== false) {
          supersedesOfferIds.push(...acceptedDreamOthers.map((d) => String(d.offer._id)));
        } else {
          allowed = false;
          reason = "Policy does not allow accepting a Super Dream offer after an accepted Dream offer";
          conflictingOfferIds.push(...acceptedDreamOthers.map((d) => String(d.offer._id)));
        }
      } else if (!isCurrentDream && rules.block_lower_priority_after_dream_accept) {
        allowed = false;
        reason = "Student already accepted a dream company offer";
        conflictingOfferIds.push(...acceptedDreamOthers.map((d) => String(d.offer._id)));
      } else if (
        isCurrentDream &&
        acceptedDreamOthers.length >= Number(rules.max_dream_offers_accepted || 1)
      ) {
        allowed = false;
        const higherOrEqual = acceptedDreamOthers.some(
          (d) => d.priority <= currentClass.priority,
        );
        reason = higherOrEqual
          ? "Student already accepted an equal or higher priority dream company offer"
          : "Student already accepted a dream company offer";
        conflictingOfferIds.push(...acceptedDreamOthers.map((d) => String(d.offer._id)));
      }
    } else if (acceptedNormalOthers.length > 0 && isCurrentDream) {
      const canUpgrade = isCurrentSuperDream
        ? rules.allow_super_dream_after_normal_accept !== false
        : Boolean(rules.allow_dream_after_normal_accept);
      if (canUpgrade) {
        supersedesOfferIds.push(...acceptedNormalOthers.map((o) => String(o._id)));
      } else {
        allowed = false;
        reason = isCurrentSuperDream
          ? "Policy does not allow accepting a Super Dream offer after an accepted normal offer"
          : "Policy does not allow accepting a dream offer after an accepted normal offer";
        conflictingOfferIds.push(...acceptedNormalOthers.map((o) => String(o._id)));
      }
    }
  }

  let overridden = false;
  let overrideId = null;
  if (!allowed && checkpoint === "OFFER_ACCEPTANCE") {
    const hasEvalLookup =
      mongoose.connection.readyState === 1 ||
      tbl_dream_policy_evaluation.findOne !== mongoose.Model.findOne;
    if (hasEvalLookup) {
      const approvedOverride = await tbl_dream_policy_evaluation.findOne({
        offer_id: offer._id,
        checkpoint: "OVERRIDE",
        approved_result: true,
      });
      if (approvedOverride) {
        allowed = true;
        overridden = true;
        overrideId = approvedOverride._id;
        reason = `Approved override: ${approvedOverride.override_reason}`;
      }
    }
  }

  if (persist) {
    const hasCreate =
      mongoose.connection.readyState === 1 ||
      tbl_dream_policy_evaluation.create !== mongoose.Model.create;
    if (hasCreate) {
      await tbl_dream_policy_evaluation.create({
        institute_id: offer.institute_id,
        student_id: targetStudentId,
        offer_id: offer._id,
        company_id: offer.company_id,
        policy_id: policy._id,
        policy_version: policy.version,
        checkpoint,
        company_type: currentClass.companyType,
        allowed,
        reason,
        conflicting_offer_ids: conflictingOfferIds,
        evaluation_timestamp: new Date(),
      });
    }

    await writeAptitudeAudit({
      actor: actor || { userId: targetStudentId, role: "Student" },
      targetId: offer._id,
      targetModel: "tbl_offer",
      instituteId: offer.institute_id,
      companyId: offer.company_id,
      action: allowed
        ? DREAM_POLICY_AUDIT_EVENTS.EVALUATED
        : DREAM_POLICY_AUDIT_EVENTS.BLOCKED_ACCEPTANCE,
      metadata: {
        policy_id: String(policy._id),
        policy_version: policy.version,
        company_type: currentClass.companyType,
        allowed,
        reason,
      },
    });
  }

  return {
    allowed,
    overridden,
    overrideId,
    reason,
    policyApplied: true,
    policyId: String(policy._id),
    policyVersion: policy.version,
    companyType: currentClass.companyType,
    priority: currentClass.priority,
    conflictingOfferIds,
    supersedesOfferIds,
    supersedeAction: rules.supersede_action || OFFER_STATUS.WITHDRAWN,
  };
}

export async function overridePolicyDecision(payload = {}, actor = {}) {
  if (!actor || !actor.userId) {
    throw httpError(401, "Authentication required");
  }
  if (!["Admin", "TPO"].includes(actor.role)) {
    throw httpError(403, "Only Admin or TPO can override Dream Company Policy");
  }

  const offerId = toObjectId(payload.offer_id, "offer_id");
  const reason = String(payload.reason || payload.override_reason || "").trim();
  if (reason.length < 5) {
    throw httpError(400, "An override reason of at least 5 characters is required");
  }

  const offer = await tbl_offer.findById(offerId);
  if (!offer) {
    throw httpError(404, "Offer not found");
  }
  const instituteId = await authorizePolicyManager(actor, {
    instituteId: offer.institute_id,
  });
  if (String(offer.institute_id) !== String(instituteId)) {
    throw httpError(403, "Cross-institute policy override denied");
  }

  const original = await evaluateDreamCompanyPolicy({
    offer,
    studentId: offer.student_id,
    checkpoint: "MANUAL_EVALUATE",
    actor,
    persist: false,
  });

  const overrideRecord = await tbl_dream_policy_evaluation.create({
    institute_id: offer.institute_id,
    student_id: offer.student_id,
    offer_id: offer._id,
    company_id: offer.company_id,
    policy_id: original.policyId ? toObjectId(original.policyId, "policy_id") : null,
    policy_version: original.policyVersion,
    checkpoint: "OVERRIDE",
    company_type: original.companyType,
    allowed: true,
    reason,
    conflicting_offer_ids: original.conflictingOfferIds || [],
    override_by: actor.userId,
    override_reason: reason,
    override_timestamp: new Date(),
    original_policy_result: original,
    approved_result: true,
    evaluation_timestamp: new Date(),
  });

  await writeAptitudeAudit({
    actor,
    targetId: overrideRecord._id,
    targetModel: "tbl_dream_policy_evaluation",
    instituteId: offer.institute_id,
    companyId: offer.company_id,
    action: DREAM_POLICY_AUDIT_EVENTS.OVERRIDE,
    metadata: {
      offer_id: String(offer._id),
      student_id: String(offer.student_id),
      reason,
      original_allowed: original.allowed,
    },
  });

  await dispatchApplicationNotification({
    instituteId: offer.institute_id,
    applicationId: offer.application_id,
    driveId: offer.placement_drive_id,
    eventType: DREAM_POLICY_AUDIT_EVENTS.OVERRIDE,
    recipients: [{ userId: offer.student_id, role: "Student" }],
    context: {
      title: `Policy Override Approved (${offer.offer_number})`,
      message: `Placement cell approved a Dream Company Policy override for ${offer.company_name || "company"}.`,
      link: "/dashboard/student/offers-portfolio",
    },
    idempotencySuffix: `${overrideRecord._id}_override`,
  }).catch(() => {});

  return overrideRecord;
}

export async function getStudentDreamState(studentId, actor = {}) {
  const validStudentId = toObjectId(studentId, "student_id");
  if (!actor || !actor.userId) {
    throw httpError(401, "Authentication required");
  }
  let instituteId;
  if (actor.role === "Student") {
    if (String(actor.userId) !== String(validStudentId)) {
      throw httpError(403, "Access denied to another student's dream company state");
    }
    instituteId = actor.instituteId || null;
  } else {
    instituteId = await authorizePolicyManager(actor, {});
  }

  const offers = await resolveQuery(
    tbl_offer.find({
      student_id: validStudentId,
      ...(instituteId ? { institute_id: instituteId } : {}),
    }),
  );
  const resolvedInstId = instituteId || offers[0]?.institute_id || null;
  const policy = resolvedInstId
    ? await resolveActivePolicy({ instituteId: resolvedInstId })
    : null;
  const entries =
    policy && resolvedInstId
      ? await resolveQuery(
          tbl_dream_company_entry.find({
            institute_id: resolvedInstId,
            policy_id: policy._id,
            active: true,
          }),
        )
      : [];

  const joiningRecords = await resolveQuery(
    tbl_joining_status.find({ student_id: validStudentId }),
  );
  const joiningByOffer = new Map(joiningRecords.map((j) => [String(j.offer_id), j]));

  let state = "NOT_PLACED";
  if (policy) {
    let hasSuperDreamPending = false;
    let hasSuperDreamAccepted = false;
    let hasSuperDreamJoined = false;
    let hasDreamPending = false;
    let hasDreamAccepted = false;
    let hasDreamJoined = false;
    for (const offer of offers) {
      const cls = classifyCompanyForOffer({ policy, offer, entries });
      if (cls.companyType === DREAM_COMPANY_CLASSIFICATION.NORMAL) continue;
      const joining = joiningByOffer.get(String(offer._id));
      if (cls.companyType === DREAM_COMPANY_CLASSIFICATION.SUPER_DREAM) {
        if (joining?.status === JOINING_STATUS.JOINED) hasSuperDreamJoined = true;
        else if (offer.status === OFFER_STATUS.ACCEPTED) hasSuperDreamAccepted = true;
        else if (offer.status === OFFER_STATUS.SENT) hasSuperDreamPending = true;
      } else {
        if (joining?.status === JOINING_STATUS.JOINED) hasDreamJoined = true;
        else if (offer.status === OFFER_STATUS.ACCEPTED) hasDreamAccepted = true;
        else if (offer.status === OFFER_STATUS.SENT) hasDreamPending = true;
      }
    }
    if (hasSuperDreamJoined) state = "SUPER_DREAM_OFFER_JOINED";
    else if (hasSuperDreamAccepted) state = "SUPER_DREAM_OFFER_ACCEPTED";
    else if (hasSuperDreamPending) state = "SUPER_DREAM_OFFER_PENDING";
    else if (hasDreamJoined) state = "DREAM_COMPANY_JOINED";
    else if (hasDreamAccepted) state = "DREAM_COMPANY_OFFER_ACCEPTED";
    else if (hasDreamPending) state = "DREAM_COMPANY_OFFER_PENDING";
    else state = "DREAM_COMPANY_ELIGIBLE";
  }

  return {
    student_id: String(validStudentId),
    state,
    active_policy_id: policy ? String(policy._id) : null,
    active_policy_version: policy?.version || null,
  };
}

export async function getStudentEvaluationsHistory(studentId, actor = {}) {
  const validStudentId = toObjectId(studentId, "student_id");
  const instituteId = await authorizePolicyManager(actor, {});
  const items = await resolveQuery(
    tbl_dream_policy_evaluation.find({
      institute_id: instituteId,
      student_id: validStudentId,
    }),
  );
  return { items };
}

export async function getDreamPolicyReport(query = {}, actor = {}) {
  const instituteId = await authorizePolicyManager(actor, {
    instituteId: query.institute_id || query.instituteId,
    allowAdminAll: true,
  });

  const scopeFilter = instituteId ? { institute_id: instituteId } : {};
  const [policies, entries, offers, joiningRecords, evaluations] = await Promise.all([
    resolveQuery(tbl_dream_company_policy.find(scopeFilter)),
    resolveQuery(tbl_dream_company_entry.find({ ...scopeFilter, active: true })),
    resolveQuery(tbl_offer.find(scopeFilter)),
    resolveQuery(tbl_joining_status.find(scopeFilter)),
    resolveQuery(tbl_dream_policy_evaluation.find(scopeFilter)),
  ]);

  const activePolicy =
    policies.find((p) => p.status === DREAM_POLICY_STATUS.ACTIVE && p.enabled) || null;
  const joiningByOffer = new Map(joiningRecords.map((j) => [String(j.offer_id), j]));

  const dreamStudentSet = new Set();
  const superDreamStudentSet = new Set();
  let dreamOffersAccepted = 0;
  let dreamOffersJoined = 0;
  let dreamOffersNotJoined = 0;
  let superDreamOffersAccepted = 0;
  let superDreamOffersPending = 0;
  let superDreamOffersJoined = 0;
  let superDreamOffersNotJoined = 0;

  if (activePolicy) {
    for (const offer of offers) {
      const cls = classifyCompanyForOffer({ policy: activePolicy, offer, entries });
      if (cls.companyType === DREAM_COMPANY_CLASSIFICATION.NORMAL) continue;
      const j = joiningByOffer.get(String(offer._id));
      if (cls.companyType === DREAM_COMPANY_CLASSIFICATION.SUPER_DREAM) {
        superDreamStudentSet.add(String(offer.student_id));
        if (offer.status === OFFER_STATUS.SENT) superDreamOffersPending += 1;
        if (offer.status === OFFER_STATUS.ACCEPTED) {
          superDreamOffersAccepted += 1;
          if (j?.status === JOINING_STATUS.JOINED) superDreamOffersJoined += 1;
          if (j?.status === JOINING_STATUS.NOT_JOINED) superDreamOffersNotJoined += 1;
        }
      } else {
        dreamStudentSet.add(String(offer.student_id));
        if (offer.status === OFFER_STATUS.ACCEPTED) {
          dreamOffersAccepted += 1;
          if (j?.status === JOINING_STATUS.JOINED) dreamOffersJoined += 1;
          if (j?.status === JOINING_STATUS.NOT_JOINED) dreamOffersNotJoined += 1;
        }
      }
    }
  }

  return {
    total_dream_companies: entries.filter(
      (e) => e.classification !== DREAM_COMPANY_CLASSIFICATION.SUPER_DREAM,
    ).length,
    total_super_dream_companies: entries.filter(
      (e) => e.classification === DREAM_COMPANY_CLASSIFICATION.SUPER_DREAM,
    ).length,
    active_dream_company_policies: policies.filter(
      (p) => p.status === DREAM_POLICY_STATUS.ACTIVE && p.enabled,
    ).length,
    students_with_dream_offers: dreamStudentSet.size,
    students_with_super_dream_offers: superDreamStudentSet.size,
    dream_offers_accepted: dreamOffersAccepted,
    dream_offers_joined: dreamOffersJoined,
    dream_offers_not_joined: dreamOffersNotJoined,
    super_dream_offers_accepted: superDreamOffersAccepted,
    super_dream_offers_pending: superDreamOffersPending,
    super_dream_offers_joined: superDreamOffersJoined,
    super_dream_offers_not_joined: superDreamOffersNotJoined,
    dream_company_acceptance_restrictions: evaluations.filter(
      (e) => e.allowed === false,
    ).length,
    policy_overrides: evaluations.filter((e) => e.checkpoint === "OVERRIDE").length,
  };
}
