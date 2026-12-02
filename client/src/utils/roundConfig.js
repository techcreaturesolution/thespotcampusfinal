export const ROUND_TYPE_OPTIONS = [
  { value: "registration", label: "Registration" },
  { value: "screening", label: "Screening" },
  { value: "assessment", label: "Assessment" },
  { value: "aptitude", label: "Aptitude Round" },
  { value: "mcq", label: "MCQ Exam" },
  { value: "aptitude_test", label: "Aptitude Test" },
  { value: "coding_test", label: "Coding Test" },
  { value: "assignment", label: "Assignment" },
  { value: "group_discussion", label: "Group Discussion" },
  { value: "technical_interview", label: "Technical Interview" },
  { value: "video_interview", label: "Video Interview" },
  { value: "hr_interview", label: "HR Interview" },
  { value: "document_verification", label: "Document Verification" },
  { value: "final_selection", label: "Final Selection" },
  { value: "offer", label: "Offer" },
  { value: "joining", label: "Joining" },
  { value: "custom", label: "Custom" },
];

export const INTERVIEW_MODE_OPTIONS = [
  { value: "none", label: "None / Online Test" },
  { value: "video_conference", label: "Video Conference" },
  { value: "in_person", label: "In-Person" },
  { value: "phone", label: "Phone" },
];

export const ROUND_TYPE_LABELS = ROUND_TYPE_OPTIONS.reduce((acc, item) => {
  acc[item.value] = item.label;
  return acc;
}, {});

export function normalizeRoundDraft(input = {}) {
  return {
    round_name: String(input.round_name || "").trim(),
    round_type: String(input.round_type || "custom").trim().toLowerCase(),
    round_description: String(input.round_description || "").trim(),
    pass_criteria: String(input.pass_criteria || "").trim(),
    interview_mode: String(input.interview_mode || "none").trim().toLowerCase(),
    duration_minutes: Number(input.duration_minutes) > 0 ? Math.round(Number(input.duration_minutes)) : 60,
    is_eliminatory: input.is_eliminatory !== false,
    requires_attendance: Boolean(input.requires_attendance),
    active: input.active !== false,
  };
}

export function validateRoundDraft(draft = {}) {
  const clean = normalizeRoundDraft(draft);
  if (!clean.round_name || clean.round_name.length > 120) {
    return { valid: false, error: "Round name must be between 1 and 120 characters." };
  }
  if (!ROUND_TYPE_LABELS[clean.round_type]) {
    return { valid: false, error: "Please select a valid round type." };
  }
  if (!Number.isFinite(clean.duration_minutes) || clean.duration_minutes < 1 || clean.duration_minutes > 1440) {
    return { valid: false, error: "Duration must be between 1 and 1440 minutes." };
  }
  return { valid: true, data: clean };
}

export function moveRoundInList(rounds = [], index, direction) {
  const nextIndex = direction === "up" ? index - 1 : index + 1;
  if (index < 0 || index >= rounds.length || nextIndex < 0 || nextIndex >= rounds.length) {
    return rounds;
  }
  const copy = [...rounds];
  const [item] = copy.splice(index, 1);
  copy.splice(nextIndex, 0, item);
  return copy.map((r, idx) => ({ ...r, round_number: idx + 1 }));
}
