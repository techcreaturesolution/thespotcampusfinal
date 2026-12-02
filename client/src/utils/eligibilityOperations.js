export const ELIGIBILITY_RESULT_META = {
  ELIGIBLE: {
    label: "Eligible",
    badgeClass: "bg-emerald-100 text-emerald-800 border-emerald-200",
  },
  INELIGIBLE: {
    label: "Ineligible",
    badgeClass: "bg-rose-100 text-rose-800 border-rose-200",
  },
  NOT_ELIGIBLE: {
    label: "Ineligible",
    badgeClass: "bg-rose-100 text-rose-800 border-rose-200",
  },
  INCOMPLETE_PROFILE: {
    label: "Incomplete Profile",
    badgeClass: "bg-amber-100 text-amber-800 border-amber-200",
  },
  OVERRIDDEN: {
    label: "Overridden",
    badgeClass: "bg-indigo-100 text-indigo-800 border-indigo-200",
  },
  UNCHECKED: {
    label: "Unchecked",
    badgeClass: "bg-slate-100 text-slate-700 border-slate-200",
  },
};

const OVERRIDE_ALLOWED_ROLES = new Set(["TPO", "College", "Admin", "Company", "Recruiter"]);

export function canManageEligibilityOverrides(role) {
  return OVERRIDE_ALLOWED_ROLES.has(String(role || ""));
}

export function getEligibilityBadgeMeta(status) {
  const key = String(status || "UNCHECKED").toUpperCase();
  return ELIGIBILITY_RESULT_META[key] || ELIGIBILITY_RESULT_META.UNCHECKED;
}

export function formatEligibilityReasons(result = {}) {
  const reasons = [];
  const rawReasons =
    result.rejection_reasons ||
    result.reasons ||
    result.failed_reasons ||
    result.failedRules ||
    [];

  for (const item of Array.isArray(rawReasons) ? rawReasons : []) {
    if (typeof item === "string" && item.trim()) {
      reasons.push(item.trim());
    } else if (item && typeof item === "object") {
      const msg = item.reason || item.message || item.label;
      if (msg && String(msg).trim()) reasons.push(String(msg).trim());
    }
  }

  const missingFields = Array.isArray(result.missing_fields)
    ? result.missing_fields
    : Array.isArray(result.missingFields)
      ? result.missingFields
      : [];

  return {
    reasons,
    missingFields: missingFields.map((f) => String(f)).filter(Boolean),
  };
}

export function sanitizeStudentEligibilityDisplay(result = {}) {
  const { reasons, missingFields } = formatEligibilityReasons(result);
  return {
    status: result.effective_status || result.status || result.result || "UNCHECKED",
    eligible: Boolean(result.eligible ?? result.effective_eligible),
    evaluated_at: result.evaluated_at || null,
    reasons,
    missingFields,
  };
}

export function buildOverridePayload({ decision, reason, comment }) {
  const cleanReason = String(reason || "").trim();
  if (cleanReason.length < 5) {
    return {
      valid: false,
      error: "Override reason must be at least 5 characters",
      payload: null,
    };
  }
  const normalizedDecision = String(decision || "ELIGIBLE").toUpperCase();
  if (!["ELIGIBLE", "INELIGIBLE"].includes(normalizedDecision)) {
    return {
      valid: false,
      error: "Decision must be ELIGIBLE or INELIGIBLE",
      payload: null,
    };
  }
  return {
    valid: true,
    error: null,
    payload: {
      decision: normalizedDecision,
      eligible: normalizedDecision === "ELIGIBLE",
      reason: cleanReason,
      ...(comment && String(comment).trim() ? { comment: String(comment).trim() } : {}),
    },
  };
}
