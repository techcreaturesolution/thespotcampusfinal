export const SCHEDULING_STRATEGY_OPTIONS = [
  { value: "ROUND_ROBIN", label: "Round Robin" },
  { value: "LOAD_BALANCED", label: "Load Balanced" },
  { value: "EARLIEST_AVAILABLE", label: "Earliest Available" },
];

export function validateScheduleForm(form = {}) {
  if (!String(form.student_id || "").trim()) {
    return { valid: false, error: "Candidate selection is required." };
  }
  if (!form.scheduled_at || Number.isNaN(new Date(form.scheduled_at).getTime())) {
    return { valid: false, error: "Valid interview date/time is required." };
  }
  const dur = Number(form.duration_minutes ?? 30);
  if (!Number.isFinite(dur) || dur <= 0 || dur > 240) {
    return { valid: false, error: "Duration must be between 1 and 240 minutes." };
  }
  return { valid: true };
}
