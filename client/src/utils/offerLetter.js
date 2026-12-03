export const OFFER_LETTER_STATUS_META = {
  DRAFT: { label: "Draft", badgeClass: "bg-slate-100 text-slate-700 border-slate-200" },
  GENERATED: { label: "Generated", badgeClass: "bg-sky-100 text-sky-800 border-sky-200" },
  PENDING_APPROVAL: {
    label: "Pending Approval",
    badgeClass: "bg-amber-100 text-amber-800 border-amber-200",
  },
  APPROVED: { label: "Approved", badgeClass: "bg-indigo-100 text-indigo-800 border-indigo-200" },
  ISSUED: { label: "Issued", badgeClass: "bg-emerald-100 text-emerald-800 border-emerald-200" },
  VIEWED: { label: "Viewed", badgeClass: "bg-teal-100 text-teal-800 border-teal-200" },
  ACCEPTED: { label: "Accepted", badgeClass: "bg-emerald-100 text-emerald-900 border-emerald-300" },
  DECLINED: { label: "Declined", badgeClass: "bg-rose-100 text-rose-800 border-rose-200" },
  EXPIRED: { label: "Expired", badgeClass: "bg-slate-100 text-slate-600 border-slate-200" },
  WITHDRAWN: { label: "Withdrawn", badgeClass: "bg-orange-100 text-orange-800 border-orange-200" },
  CANCELLED: { label: "Cancelled", badgeClass: "bg-rose-100 text-rose-800 border-rose-200" },
};

export const OFFER_DECLINE_REASON_OPTIONS = [
  { value: "ACCEPTED_ANOTHER_OPPORTUNITY", label: "Accepted another opportunity" },
  { value: "COMPENSATION", label: "Compensation" },
  { value: "LOCATION", label: "Location" },
  { value: "PERSONAL_REASON", label: "Personal reason" },
  { value: "HIGHER_STUDIES", label: "Higher studies" },
  { value: "OTHER", label: "Other" },
];

export function canStudentRespondToLetter(status, responseDeadline = null) {
  if (!["ISSUED", "VIEWED"].includes(String(status || "").toUpperCase())) {
    return false;
  }
  if (responseDeadline && Date.now() > new Date(responseDeadline).getTime()) {
    return false;
  }
  return true;
}

export function getOfferLetterStatusMeta(status) {
  return OFFER_LETTER_STATUS_META[String(status || "DRAFT").toUpperCase()] || OFFER_LETTER_STATUS_META.DRAFT;
}
