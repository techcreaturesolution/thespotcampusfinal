export const HIRING_HISTORY_OUTCOME_OPTIONS = [
  { value: "", label: "All Outcomes" },
  { value: "FULFILLED", label: "Fulfilled" },
  { value: "COMPLETED", label: "Completed" },
  { value: "PARTIALLY_FULFILLED", label: "Partially Fulfilled" },
  { value: "CANCELLED", label: "Cancelled" },
];

export const OUTCOME_BADGE_MAP = {
  FULFILLED: "bg-emerald-50 text-emerald-800 border-emerald-200",
  COMPLETED: "bg-teal-50 text-teal-800 border-teal-200",
  PARTIALLY_FULFILLED: "bg-amber-50 text-amber-800 border-amber-200",
  CANCELLED: "bg-rose-50 text-rose-800 border-rose-200",
};

/**
 * Groups chronologically ordered hiring history items by hiring_year descending.
 */
export const groupHiringHistoryByYear = (items = []) => {
  const groups = new Map();
  for (const item of items) {
    if (!item) continue;
    const year = Number(
      item.hiring_year ||
        (item.hiring_date ? new Date(item.hiring_date).getUTCFullYear() : new Date().getUTCFullYear()),
    );
    if (!groups.has(year)) {
      groups.set(year, { year, items: [], totalJoined: 0, totalSelected: 0 });
    }
    const g = groups.get(year);
    g.items.push(item);
    g.totalJoined += Number(item.metrics?.joined_count || 0);
    g.totalSelected += Number(item.metrics?.selected_count || 0);
  }

  return Array.from(groups.values()).sort((a, b) => b.year - a.year);
};

export const validateHiringHistoryForm = (values = {}, now = new Date()) => {
  const errors = {};
  const roleTitle = typeof values.role_title === "string" ? values.role_title.trim() : "";
  if (!values.source_job_id && !roleTitle) {
    errors.role_title = "Role title is required.";
  }

  if (values.hiring_date) {
    const dt = new Date(values.hiring_date);
    if (Number.isNaN(dt.getTime()) || dt.getTime() > now.getTime() + 60000) {
      errors.hiring_date = "Hiring date cannot be in the future.";
    }
  }

  const metricKeys = [
    "openings_count",
    "applications_count",
    "shortlisted_count",
    "interviewed_count",
    "selected_count",
    "offered_count",
    "joined_count",
  ];
  const nums = {};
  for (const key of metricKeys) {
    const n = Number(values[key] ?? 0);
    if (!Number.isInteger(n) || n < 0) {
      errors.metrics = "All candidate metrics must be non-negative whole numbers.";
      break;
    }
    nums[key] = n;
  }

  if (!errors.metrics) {
    if (nums.joined_count > nums.offered_count) {
      errors.metrics = "Joined count cannot exceed offered count.";
    } else if (nums.offered_count > nums.selected_count) {
      errors.metrics = "Offered count cannot exceed selected count.";
    } else if (nums.applications_count > 0 && nums.selected_count > nums.applications_count) {
      errors.metrics = "Selected count cannot exceed applications count.";
    }
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
  };
};

export const validateCorrectionForm = (values = {}) => {
  const base = validateHiringHistoryForm({ ...values, role_title: "verified" });
  const errors = { ...base.errors };
  const reason = typeof values.reason === "string" ? values.reason.trim() : "";
  if (reason.length < 5) {
    errors.reason = "Audit correction reason must be at least 5 characters.";
  }
  return {
    valid: Object.keys(errors).length === 0,
    errors,
  };
};
