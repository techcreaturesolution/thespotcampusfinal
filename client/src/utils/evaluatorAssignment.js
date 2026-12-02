export const ASSIGNMENT_STRATEGY_OPTIONS = [
  { value: "ROUND_ROBIN", label: "Round Robin" },
  { value: "LOAD_BALANCED", label: "Load Balanced" },
  { value: "RANDOM", label: "Random" },
  { value: "MANUAL", label: "Manual" },
];

export function validateManualAssignmentForm(form = {}) {
  if (!String(form.evaluator_id || "").trim()) {
    return { valid: false, error: "Please select an evaluator." };
  }
  const cap = Number(form.max_capacity ?? 20);
  if (!Number.isInteger(cap) || cap < 1) {
    return { valid: false, error: "Evaluator capacity must be at least 1." };
  }
  return { valid: true };
}
