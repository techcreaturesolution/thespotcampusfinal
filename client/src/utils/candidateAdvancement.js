export const ADVANCEMENT_STATUS_META = {
  ADVANCED: { label: "Advanced", badgeClass: "bg-emerald-100 text-emerald-800 border-emerald-200" },
  READY: { label: "Ready for Approval", badgeClass: "bg-indigo-100 text-indigo-800 border-indigo-200" },
  ELIGIBLE: { label: "Eligible", badgeClass: "bg-sky-100 text-sky-800 border-sky-200" },
  PENDING: { label: "Pending", badgeClass: "bg-slate-100 text-slate-700 border-slate-200" },
  BLOCKED: { label: "Blocked", badgeClass: "bg-rose-100 text-rose-800 border-rose-200" },
  ON_HOLD: { label: "On Hold", badgeClass: "bg-amber-100 text-amber-800 border-amber-200" },
  REVIEW_REQUIRED: {
    label: "Review Required",
    badgeClass: "bg-orange-100 text-orange-800 border-orange-200",
  },
  REJECTED: { label: "Rejected", badgeClass: "bg-rose-100 text-rose-800 border-rose-200" },
  CANCELLED: { label: "Cancelled", badgeClass: "bg-slate-100 text-slate-600 border-slate-200" },
};

export function formatStudentAdvancementNextStep(advancement) {
  if (!advancement) return "Awaiting stage evaluation";
  if (advancement.is_terminal_selection && advancement.status === "ADVANCED") {
    return "Final selection confirmed";
  }
  if (advancement.status === "ADVANCED") {
    return advancement.scheduling_required
      ? `Advanced to Round ${advancement.to_round_number} (Interview scheduling pending)`
      : `Advanced to Round ${advancement.to_round_number}`;
  }
  if (advancement.status === "ON_HOLD") return "Application currently on hold";
  if (advancement.status === "REVIEW_REQUIRED") return "Evaluation under review";
  return "Under evaluation";
}
