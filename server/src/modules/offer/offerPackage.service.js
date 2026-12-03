import tbl_offer from "./offer.model.js";
import { authorizeOfferActor } from "./offer.service.js";
import { toObjectId, writeAptitudeAudit } from "../exam/aptitude.service.js";
import {
  OFFER_STATUS,
  PACKAGE_COMPONENT_CLASS,
  PACKAGE_FREQUENCY,
} from "../../utils/constants.js";

const STUDENT_VISIBLE_OFFER_STATUSES = new Set([
  OFFER_STATUS.SENT,
  OFFER_STATUS.ACCEPTED,
  OFFER_STATUS.DECLINED,
  OFFER_STATUS.EXPIRED,
]);

function httpError(statusCode, message, code = null) {
  const err = new Error(message);
  err.statusCode = statusCode;
  if (code) err.code = code;
  return err;
}

export function toMinorUnits(value, label = "amount") {
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) {
    throw httpError(400, `${label} must be a non-negative finite number`);
  }
  const scaled = num * 100;
  const rounded = Math.round(scaled);
  if (Math.abs(scaled - rounded) > 1e-6) {
    throw httpError(400, `${label} cannot have more than 2 decimal places`);
  }
  return rounded;
}

export function fromMinorUnits(minor) {
  return Number((Number(minor || 0) / 100).toFixed(2));
}

export function calculatePackageBreakdown(rawInput = {}, offer = {}) {
  const currency = String(rawInput.currency || offer.currency || "INR")
    .trim()
    .toUpperCase();
  if (!currency || currency.length < 3 || currency.length > 5) {
    throw httpError(400, "Invalid currency code");
  }
  if (offer.currency && currency !== String(offer.currency).toUpperCase()) {
    throw httpError(
      400,
      `Package currency '${currency}' must match offer currency '${offer.currency}'`,
    );
  }

  const payPeriod = String(rawInput.pay_period || "ANNUAL").trim().toUpperCase();
  if (!["MONTHLY", "ANNUAL"].includes(payPeriod)) {
    throw httpError(400, "pay_period must be MONTHLY or ANNUAL");
  }

  const rawComponents = rawInput.components;
  if (!Array.isArray(rawComponents) || rawComponents.length === 0) {
    throw httpError(400, "At least one package component is required");
  }

  const seenNames = new Set();
  const normalizedComponents = [];

  let fixedMinor = 0;
  let variableMinor = 0;
  let joiningBonusMinor = 0;
  let retentionBonusMinor = 0;
  let otherMinor = 0;
  let nonCtcMinor = 0;

  rawComponents.forEach((comp, idx) => {
    const name = String(comp?.name || "").trim();
    if (!name) {
      throw httpError(400, `Component at index ${idx} is missing a name`);
    }
    const lowerName = name.toLowerCase();
    if (seenNames.has(lowerName)) {
      throw httpError(400, `Duplicate package component: ${name}`);
    }
    seenNames.add(lowerName);

    const componentType = String(
      comp?.component_type || PACKAGE_COMPONENT_CLASS.FIXED,
    )
      .trim()
      .toUpperCase();
    if (!Object.values(PACKAGE_COMPONENT_CLASS).includes(componentType)) {
      throw httpError(400, `Invalid component_type '${componentType}' for '${name}'`);
    }

    const frequency = String(comp?.frequency || payPeriod).trim().toUpperCase();
    if (!Object.values(PACKAGE_FREQUENCY).includes(frequency)) {
      throw httpError(400, `Invalid frequency '${frequency}' for '${name}'`);
    }

    const amountMinor = toMinorUnits(comp?.amount, `Component '${name}' amount`);
    const expectedAnnualMinor =
      frequency === PACKAGE_FREQUENCY.MONTHLY ? amountMinor * 12 : amountMinor;

    if (comp?.annualized_amount !== undefined && comp?.annualized_amount !== null) {
      const providedAnnualMinor = toMinorUnits(
        comp.annualized_amount,
        `Component '${name}' annualized_amount`,
      );
      if (providedAnnualMinor !== expectedAnnualMinor) {
        throw httpError(
          400,
          `Component '${name}' annualized_amount (${fromMinorUnits(providedAnnualMinor)}) does not match expected ${fromMinorUnits(expectedAnnualMinor)}`,
        );
      }
    }

    const includedInCtc = comp?.included_in_ctc !== false;
    const isFixed =
      comp?.is_fixed !== undefined
        ? Boolean(comp.is_fixed)
        : [
            PACKAGE_COMPONENT_CLASS.FIXED,
            PACKAGE_COMPONENT_CLASS.EMPLOYER_CONTRIBUTION,
          ].includes(componentType);

    if (!includedInCtc) {
      nonCtcMinor += expectedAnnualMinor;
    } else if (componentType === PACKAGE_COMPONENT_CLASS.BONUS) {
      if (lowerName.includes("retention")) {
        retentionBonusMinor += expectedAnnualMinor;
      } else {
        joiningBonusMinor += expectedAnnualMinor;
      }
    } else if (isFixed) {
      fixedMinor += expectedAnnualMinor;
    } else if (componentType === PACKAGE_COMPONENT_CLASS.VARIABLE) {
      variableMinor += expectedAnnualMinor;
    } else {
      otherMinor += expectedAnnualMinor;
    }

    normalizedComponents.push({
      ...(comp?._id ? { _id: comp._id } : {}),
      name,
      component_type: componentType,
      amount: fromMinorUnits(amountMinor),
      frequency,
      annualized_amount: fromMinorUnits(expectedAnnualMinor),
      is_fixed: isFixed,
      is_guaranteed: comp?.is_guaranteed !== false,
      included_in_ctc: includedInCtc,
      description: String(comp?.description || "").trim(),
      order: Number(comp?.order ?? idx + 1),
    });
  });

  normalizedComponents.sort((a, b) => a.order - b.order);

  const totalMinor =
    fixedMinor + variableMinor + joiningBonusMinor + retentionBonusMinor + otherMinor;

  if (rawInput.total_ctc !== undefined && rawInput.total_ctc !== null && rawInput.total_ctc !== "") {
    const declaredMinor = toMinorUnits(rawInput.total_ctc, "total_ctc");
    if (declaredMinor !== totalMinor) {
      throw httpError(
        400,
        `Declared total_ctc (${fromMinorUnits(declaredMinor)}) does not match sum of included components (${fromMinorUnits(totalMinor)})`,
        "CTC_MISMATCH",
      );
    }
  }

  return {
    currency,
    pay_period: payPeriod,
    fixed_ctc: fromMinorUnits(fixedMinor),
    variable_ctc: fromMinorUnits(variableMinor),
    joining_bonus: fromMinorUnits(joiningBonusMinor),
    retention_bonus: fromMinorUnits(retentionBonusMinor),
    other_components: fromMinorUnits(otherMinor),
    total_ctc: fromMinorUnits(totalMinor),
    non_ctc_benefits: fromMinorUnits(nonCtcMinor),
    components: normalizedComponents,
  };
}

function assertMutableOfferForPackage(offer) {
  if (![OFFER_STATUS.DRAFT, OFFER_STATUS.CREATED].includes(offer.status)) {
    throw httpError(
      409,
      `Package breakdown is locked because offer is in '${offer.status}' status`,
      "OFFER_LOCKED",
    );
  }
}

export async function getOfferPackage(offerId, actor = {}) {
  const validOfferId = toObjectId(offerId, "offerId");
  const offer = await tbl_offer.findById(validOfferId);
  if (!offer) throw httpError(404, "Offer not found");

  if (!actor?.userId) throw httpError(401, "Authentication required");

  if (actor.role === "Student") {
    if (String(offer.student_id) !== String(actor.userId)) {
      throw httpError(403, "Access denied to another student's offer package");
    }
    if (!STUDENT_VISIBLE_OFFER_STATUSES.has(offer.status)) {
      throw httpError(403, "Offer package is not yet visible to the student");
    }
    return {
      offerId: offer._id,
      offerNumber: offer.offer_number,
      status: offer.status,
      package: offer.package_breakdown || null,
    };
  }

  await authorizeOfferActor(actor, {
    instituteId: offer.institute_id,
    companyId: offer.company_id,
  });

  return {
    offerId: offer._id,
    offerNumber: offer.offer_number,
    status: offer.status,
    offer_version: offer.offer_version,
    package_configured: Boolean(offer.package_configured),
    package: offer.package_breakdown || null,
  };
}

export async function upsertOfferPackage(offerId, payload = {}, actor = {}) {
  const validOfferId = toObjectId(offerId, "offerId");
  const offer = await tbl_offer.findById(validOfferId);
  if (!offer) throw httpError(404, "Offer not found");

  await authorizeOfferActor(actor, {
    instituteId: offer.institute_id,
    companyId: offer.company_id,
  });

  assertMutableOfferForPackage(offer);

  if (
    payload.expected_version !== undefined &&
    Number(payload.expected_version) !== Number(offer.offer_version)
  ) {
    throw httpError(409, "Offer version conflict; please refresh before updating package");
  }

  const wasConfigured = Boolean(offer.package_configured);
  const previousTotal = offer.package_breakdown?.total_ctc ?? offer.ctc ?? 0;

  const calculated = calculatePackageBreakdown(payload, offer);

  offer.package_breakdown = calculated;
  offer.package_configured = true;
  offer.package_updated_at = new Date();
  offer.ctc = calculated.total_ctc;
  offer.fixed_compensation = calculated.fixed_ctc;
  offer.variable_compensation = calculated.variable_ctc;
  offer.bonus = Number((calculated.joining_bonus + calculated.retention_bonus).toFixed(2));
  offer.compensation_frequency = calculated.pay_period;
  offer.currency = calculated.currency;
  offer.updated_by = actor.userId;
  offer.offer_version = Number(offer.offer_version || 1) + 1;

  offer.offer_snapshot = {
    ...(offer.offer_snapshot || {}),
    compensation: {
      ...(offer.offer_snapshot?.compensation || {}),
      ctc: calculated.total_ctc,
      fixed_compensation: calculated.fixed_ctc,
      variable_compensation: calculated.variable_ctc,
      bonus: offer.bonus,
      frequency: calculated.pay_period,
      currency: calculated.currency,
    },
    package_breakdown: calculated,
    package_updated_at: offer.package_updated_at.toISOString(),
  };

  await offer.save();

  await writeAptitudeAudit({
    actor,
    targetId: offer._id,
    targetModel: "tbl_offer",
    instituteId: offer.institute_id,
    companyId: offer.company_id,
    action: wasConfigured ? "PACKAGE_UPDATED" : "PACKAGE_CREATED",
    changedFields: ["package_breakdown", "ctc", "fixed_compensation", "variable_compensation"],
    metadata: {
      offer_number: offer.offer_number,
      previous_total_ctc: previousTotal,
      new_total_ctc: calculated.total_ctc,
      component_count: calculated.components.length,
    },
  });

  return {
    offerId: offer._id,
    offerNumber: offer.offer_number,
    offer_version: offer.offer_version,
    package: offer.package_breakdown,
  };
}

export async function reorderOfferPackageComponents(offerId, payload = {}, actor = {}) {
  const validOfferId = toObjectId(offerId, "offerId");
  const offer = await tbl_offer.findById(validOfferId);
  if (!offer) throw httpError(404, "Offer not found");

  await authorizeOfferActor(actor, {
    instituteId: offer.institute_id,
    companyId: offer.company_id,
  });

  assertMutableOfferForPackage(offer);

  const components = offer.package_breakdown?.components || [];
  if (components.length === 0) {
    throw httpError(400, "No package components to reorder");
  }

  const orderedNames = Array.isArray(payload.ordered_names) ? payload.ordered_names : [];
  if (orderedNames.length !== components.length) {
    throw httpError(400, "ordered_names must include every existing package component");
  }

  const byLowerName = new Map(
    components.map((c) => [String(c.name).trim().toLowerCase(), typeof c.toObject === "function" ? c.toObject() : { ...c }]),
  );

  const reordered = orderedNames.map((name, idx) => {
    const item = byLowerName.get(String(name).trim().toLowerCase());
    if (!item) {
      throw httpError(400, `Unknown package component in reorder list: ${name}`);
    }
    return { ...item, order: idx + 1 };
  });

  offer.package_breakdown.components = reordered;
  offer.offer_version = Number(offer.offer_version || 1) + 1;
  offer.updated_by = actor.userId;
  if (offer.offer_snapshot?.package_breakdown) {
    offer.offer_snapshot.package_breakdown.components = reordered;
  }
  await offer.save();

  await writeAptitudeAudit({
    actor,
    targetId: offer._id,
    targetModel: "tbl_offer",
    instituteId: offer.institute_id,
    companyId: offer.company_id,
    action: "PACKAGE_REORDERED",
    changedFields: ["package_breakdown.components"],
    metadata: { ordered_names: orderedNames },
  });

  return {
    offerId: offer._id,
    offer_version: offer.offer_version,
    package: offer.package_breakdown,
  };
}
