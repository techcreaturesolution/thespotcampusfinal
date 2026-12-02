export const SCORING_OUTCOME_META = {
  PASS: { label: "Pass", badgeClass: "bg-emerald-100 text-emerald-800 border-emerald-200" },
  FAIL: { label: "Fail", badgeClass: "bg-rose-100 text-rose-800 border-rose-200" },
  HOLD: { label: "Hold", badgeClass: "bg-amber-100 text-amber-800 border-amber-200" },
  REVIEW_REQUIRED: {
    label: "Review Required",
    badgeClass: "bg-orange-100 text-orange-800 border-orange-200",
  },
  NOT_EVALUATED: {
    label: "Not Evaluated",
    badgeClass: "bg-slate-100 text-slate-700 border-slate-200",
  },
};

export function validateCriteriaWeights(criteria = []) {
  if (!Array.isArray(criteria) || criteria.length === 0) {
    return { valid: false, totalWeight: 0, error: "At least one criterion is required" };
  }
  const totalWeight = criteria.reduce((sum, item) => sum + Number(item?.weight || 0), 0);
  const valid = Math.abs(totalWeight - 100) <= 0.001;
  return {
    valid,
    totalWeight: Number(totalWeight.toFixed(2)),
    error: valid ? null : `Total criteria weight must equal 100% (currently ${totalWeight}%)`,
  };
}

export function computeWeightedPreview(criteria = [], entries = {}, config = {}) {
  let totalWeighted = 0;
  let allCriteriaPassed = true;

  for (const criterion of criteria) {
    const key = String(criterion._id || criterion.criterion_id || criterion.name);
    const entry = entries[key] || {};
    const minScore = Number(criterion.min_score ?? config.scale_min ?? 0);
    const maxScore = Number(criterion.max_score ?? config.scale_max ?? 10);
    let numericScore = entry.score;

    if (
      (config.scale_type === "RATING" || entry.raw_rating) &&
      (numericScore === undefined || numericScore === null || numericScore === "")
    ) {
      numericScore = config.rating_map?.[entry.raw_rating];
    }

    const parsed = Number(numericScore);
    if (!Number.isFinite(parsed) || maxScore <= minScore) {
      allCriteriaPassed = false;
      continue;
    }

    const clamped = Math.min(Math.max(parsed, minScore), maxScore);
    const normalizedPct = ((clamped - minScore) / (maxScore - minScore)) * 100;
    const weighted = (normalizedPct * Number(criterion.weight || 0)) / 100;
    totalWeighted += weighted;

    if (normalizedPct < Number(criterion.min_passing_pct || 0)) {
      allCriteriaPassed = false;
    }
  }

  const calculatedScore = Number(totalWeighted.toFixed(2));
  const threshold = Number(config.passing_threshold ?? 60);
  const passingResult = calculatedScore >= threshold && allCriteriaPassed ? "PASS" : "FAIL";

  return {
    calculatedScore,
    passingResult,
    allCriteriaPassed,
  };
}
