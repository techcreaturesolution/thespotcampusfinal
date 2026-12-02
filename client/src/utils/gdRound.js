export const GD_ASSIGNMENT_MODE_OPTIONS = [
  { value: "automatic", label: "Automatic Grouping" },
  { value: "random", label: "Random Grouping" },
  { value: "manual", label: "Manual Assignment" },
];

export function validateGdConfigForm(form = {}) {
  const title = String(form.title || "").trim();
  if (!title || title.length > 200) {
    return { valid: false, error: "GD round title must be between 1 and 200 characters." };
  }
  const prep = Number(form.prep_time_minutes ?? 5);
  const disc = Number(form.discussion_duration_minutes ?? 20);
  if (!Number.isFinite(prep) || prep < 0) {
    return { valid: false, error: "Preparation time cannot be negative." };
  }
  if (!Number.isFinite(disc) || disc <= 0) {
    return { valid: false, error: "Discussion duration must be greater than 0." };
  }
  const minP = Number(form.min_participants_per_group ?? 4);
  const maxP = Number(form.max_participants_per_group ?? 10);
  if (!Number.isInteger(minP) || minP < 1 || !Number.isInteger(maxP) || maxP < minP) {
    return { valid: false, error: "Min participants (>= 1) must not exceed max participants." };
  }
  return { valid: true };
}
