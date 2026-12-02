export const DECISION_BADGE_META = {
  PASS: { label: "Pass", badgeClass: "bg-emerald-100 text-emerald-800 border-emerald-200" },
  FAIL: { label: "Fail", badgeClass: "bg-rose-100 text-rose-800 border-rose-200" },
  HOLD: { label: "On Hold", badgeClass: "bg-amber-100 text-amber-800 border-amber-200" },
  REVIEW_REQUIRED: {
    label: "Review Required",
    badgeClass: "bg-orange-100 text-orange-800 border-orange-200",
  },
  PENDING: { label: "Pending", badgeClass: "bg-slate-100 text-slate-700 border-slate-200" },
  MANUAL_DECISION: {
    label: "Manual Decision",
    badgeClass: "bg-indigo-100 text-indigo-800 border-indigo-200",
  },
};

export function mapStudentDecisionLabel(decision, published = false) {
  if (!published) return "Under Evaluation";
  switch (decision) {
    case "PASS":
      return "Passed";
    case "FAIL":
      return "Not Selected";
    case "HOLD":
      return "On Hold";
    case "REVIEW_REQUIRED":
      return "Review in Progress";
    default:
      return "Under Evaluation";
  }
}

export function formatExplanationChecks(explanation = []) {
  return (Array.isArray(explanation) ? explanation : []).map((item) => ({
    code: item.code || "",
    icon: item.passed ? "✓" : "✗",
    label: item.label || "",
    passed: Boolean(item.passed),
  }));
}
