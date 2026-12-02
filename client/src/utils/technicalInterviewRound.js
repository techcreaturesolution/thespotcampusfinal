export const INTERVIEW_FORMAT_OPTIONS = [
  { value: "online", label: "Online (Video Conference)" },
  { value: "offline", label: "Offline (In-Person)" },
  { value: "hybrid", label: "Hybrid" },
];

export const INTERVIEW_RECOMMENDATION_OPTIONS = [
  { value: "STRONG_HIRE", label: "Strong Hire" },
  { value: "HIRE", label: "Hire" },
  { value: "HOLD", label: "Hold" },
  { value: "REJECT", label: "Reject" },
];

export const HR_RECOMMENDATION_OPTIONS = [
  { value: "STRONGLY_RECOMMEND", label: "Strongly Recommend" },
  { value: "RECOMMEND", label: "Recommend" },
  { value: "HOLD", label: "Hold" },
  { value: "NOT_RECOMMEND", label: "Not Recommend" },
];

export function validateTechnicalInterviewForm(form = {}) {
  const title = String(form.title || "").trim();
  if (!title || title.length > 200) {
    return { valid: false, error: "Interview title must be between 1 and 200 characters." };
  }
  const duration = Number(form.duration_minutes ?? 45);
  if (!Number.isFinite(duration) || duration <= 0 || duration > 240) {
    return { valid: false, error: "Duration must be between 1 and 240 minutes." };
  }
  const passing = Number(form.passing_marks ?? 0);
  const total = Number(form.total_marks ?? 100);
  if (passing < 0 || total <= 0 || passing > total) {
    return { valid: false, error: "Passing marks must be between 0 and total marks." };
  }
  return { valid: true };
}
