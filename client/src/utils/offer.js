export const OFFER_STATUS_META = {
  DRAFT: { label: "Draft", badgeClass: "bg-slate-100 text-slate-700 border-slate-200" },
  CREATED: { label: "Created", badgeClass: "bg-sky-100 text-sky-800 border-sky-200" },
  PENDING_APPROVAL: {
    label: "Pending Approval",
    badgeClass: "bg-amber-100 text-amber-800 border-amber-200",
  },
  APPROVED: { label: "Approved", badgeClass: "bg-indigo-100 text-indigo-800 border-indigo-200" },
  SENT: { label: "Sent", badgeClass: "bg-blue-100 text-blue-800 border-blue-200" },
  ACCEPTED: { label: "Accepted", badgeClass: "bg-emerald-100 text-emerald-800 border-emerald-200" },
  DECLINED: { label: "Declined", badgeClass: "bg-rose-100 text-rose-800 border-rose-200" },
  EXPIRED: { label: "Expired", badgeClass: "bg-slate-100 text-slate-600 border-slate-200" },
  WITHDRAWN: { label: "Withdrawn", badgeClass: "bg-orange-100 text-orange-800 border-orange-200" },
  CANCELLED: { label: "Cancelled", badgeClass: "bg-rose-100 text-rose-800 border-rose-200" },
};

const OFFER_ALLOWED_ROLES = new Set(["Admin", "TPO", "College", "Company", "Recruiter"]);

export function canManageOffers(role) {
  return OFFER_ALLOWED_ROLES.has(String(role || ""));
}

export function validateOfferForm(form = {}) {
  const jobTitle = String(form.job_title || "").trim();
  if (!jobTitle) {
    return { valid: false, error: "Job title is required" };
  }

  const numericKeys = ["ctc", "fixed_compensation", "variable_compensation", "stipend", "bonus"];
  for (const key of numericKeys) {
    if (form[key] !== undefined && form[key] !== "") {
      const val = Number(form[key]);
      if (!Number.isFinite(val) || val < 0) {
        return { valid: false, error: `${key} must be a non-negative number` };
      }
    }
  }

  if (form.joining_date) {
    const d = new Date(form.joining_date);
    if (Number.isNaN(d.getTime())) {
      return { valid: false, error: "Invalid joining date" };
    }
  }

  return { valid: true, error: null };
}
