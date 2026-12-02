export const FEEDBACK_RECOMMENDATION_OPTIONS = [
  { value: "STRONGLY_RECOMMEND", label: "Strongly Recommend" },
  { value: "RECOMMEND", label: "Recommend" },
  { value: "HOLD", label: "Hold" },
  { value: "NOT_RECOMMEND", label: "Not Recommend" },
];

export function validateFeedbackForm(form = {}, requiredFields = ["strengths", "overall_comments"]) {
  for (const field of requiredFields) {
    const val = form[field];
    if (val === undefined || val === null || (typeof val === "string" && val.trim() === "")) {
      return { valid: false, error: `Required field '${field}' is missing.` };
    }
  }
  for (const cr of form.category_ratings || []) {
    const rating = Number(cr.rating);
    const max = Number(cr.max_rating ?? 5);
    if (!Number.isFinite(rating) || rating < 0 || rating > max) {
      return { valid: false, error: `Rating for ${cr.category} must be between 0 and ${max}.` };
    }
  }
  return { valid: true };
}
