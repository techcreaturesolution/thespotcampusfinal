export const CODING_LANGUAGE_OPTIONS = [
  { value: "python", label: "Python 3" },
  { value: "javascript", label: "JavaScript (Node)" },
  { value: "cpp", label: "C++" },
  { value: "java", label: "Java" },
  { value: "c", label: "C" },
];

export function validateCodingConfigForm(form = {}) {
  const title = String(form.title || "").trim();
  if (!title || title.length > 200) {
    return { valid: false, error: "Coding round title must be between 1 and 200 characters." };
  }
  const duration = Number(form.duration_minutes ?? 60);
  if (!Number.isFinite(duration) || duration <= 0 || duration > 360) {
    return { valid: false, error: "Duration must be between 1 and 360 minutes." };
  }
  const langs = Array.isArray(form.allowed_languages) ? form.allowed_languages : [];
  if (langs.length === 0) {
    return { valid: false, error: "Select at least one allowed programming language." };
  }
  const perProblem = Number(form.submission_limit_per_problem ?? 10);
  if (!Number.isInteger(perProblem) || perProblem < 1) {
    return { valid: false, error: "Submission limit per problem must be at least 1." };
  }
  return { valid: true };
}
