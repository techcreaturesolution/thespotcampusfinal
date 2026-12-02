export const APTITUDE_VISIBILITY_OPTIONS = [
  { value: "published_only", label: "Only After Result Publication" },
  { value: "immediate", label: "Immediate Upon Submission" },
  { value: "after_close", label: "After Test Window Closes" },
  { value: "hidden", label: "Hidden From Students" },
];

export function validateAptitudeConfigForm(form = {}) {
  const title = String(form.title || "").trim();
  if (!title || title.length > 200) {
    return { valid: false, error: "Test title must be between 1 and 200 characters." };
  }
  const duration = Number(form.duration_minutes ?? form.timeLimit ?? 60);
  if (!Number.isFinite(duration) || duration <= 0 || duration > 360) {
    return { valid: false, error: "Duration must be between 1 and 360 minutes." };
  }
  const passingMarks = Number(form.passing_marks ?? 0);
  const totalMarks = Number(form.total_marks ?? 0);
  if (passingMarks < 0 || totalMarks < 0) {
    return { valid: false, error: "Marks cannot be negative." };
  }
  if (totalMarks > 0 && passingMarks > totalMarks) {
    return { valid: false, error: "Passing marks cannot exceed total marks." };
  }
  const maxAttempts = Number(form.max_attempts ?? 1);
  if (!Number.isInteger(maxAttempts) || maxAttempts < 1) {
    return { valid: false, error: "Max attempts must be at least 1." };
  }
  if (form.window_start_at && form.window_end_at) {
    const start = new Date(form.window_start_at);
    const end = new Date(form.window_end_at);
    if (end <= start) {
      return { valid: false, error: "End time must be later than start time." };
    }
  }
  return { valid: true };
}

export function formatRemainingSeconds(seconds) {
  const safe = Math.max(0, Math.floor(Number(seconds) || 0));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}
