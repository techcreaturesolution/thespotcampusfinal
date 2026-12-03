export const JOINING_STATUS_OPTIONS = [
  "NOT_STARTED",
  "EXPECTED",
  "DEFERRED",
  "JOINED",
  "NOT_JOINED",
  "CANCELLED",
];

export const NON_JOINING_REASON_OPTIONS = [
  { value: "CANDIDATE_DECLINED_AFTER_ACCEPTANCE", label: "Candidate declined after acceptance" },
  { value: "COMPANY_CANCELLED_POSITION", label: "Company cancelled position" },
  { value: "CANDIDATE_JOINED_ANOTHER_COMPANY", label: "Candidate joined another company" },
  { value: "CANDIDATE_DID_NOT_REPORT", label: "Candidate did not report" },
  { value: "OFFER_EXPIRED", label: "Offer expired" },
  { value: "JOINING_DATE_POSTPONED_INDEFINITELY", label: "Joining date postponed indefinitely" },
  { value: "OTHER", label: "Other" },
];

export function getJoiningStatusBadgeClass(status) {
  switch (String(status || "").toUpperCase()) {
    case "JOINED":
      return "bg-emerald-100 text-emerald-800";
    case "EXPECTED":
      return "bg-blue-100 text-blue-800";
    case "DEFERRED":
      return "bg-amber-100 text-amber-800";
    case "NOT_JOINED":
    case "CANCELLED":
      return "bg-rose-100 text-rose-800";
    default:
      return "bg-slate-100 text-slate-700";
  }
}

export function validateJoiningUpdateForm(form = {}) {
  const status = String(form.status || "").toUpperCase();
  if (!JOINING_STATUS_OPTIONS.includes(status)) {
    return "Please select a valid joining status.";
  }
  if (status === "JOINED" && !form.joining_date) {
    return "Actual joining date is required when marking as JOINED.";
  }
  if (status === "DEFERRED") {
    if (!form.expected_joining_date) {
      return "Revised expected joining date is required when deferring.";
    }
    if (!String(form.deferment_reason || "").trim() || String(form.deferment_reason || "").trim().length < 5) {
      return "Deferment reason (min 5 characters) is required.";
    }
  }
  if (status === "NOT_JOINED" && !String(form.non_joining_reason || "").trim()) {
    return "Non-joining reason is required when marking as NOT_JOINED.";
  }
  return "";
}
