export const PLACEMENT_STATUS_OPTIONS = [
  "DRAFT",
  "PENDING_VERIFICATION",
  "CONFIRMED",
  "CANCELLED",
  "REVOKED",
];

export const VERIFICATION_STATUS_OPTIONS = [
  "PENDING",
  "VERIFIED",
  "REQUIRES_CORRECTION",
  "REJECTED",
  "REVOKED",
];

export function getVerificationStatusBadgeClass(status) {
  switch (String(status || "").toUpperCase()) {
    case "VERIFIED":
      return "bg-emerald-100 text-emerald-800";
    case "REQUIRES_CORRECTION":
      return "bg-amber-100 text-amber-800";
    case "REJECTED":
    case "REVOKED":
      return "bg-rose-100 text-rose-800";
    default:
      return "bg-slate-100 text-slate-700";
  }
}

export function formatVerificationLabel(record = {}) {
  const vs = String(
    record.verification_status || (record.verified ? "VERIFIED" : "PENDING"),
  ).toUpperCase();
  if (vs === "VERIFIED") return "Verified";
  if (vs === "REQUIRES_CORRECTION") return "Requires Correction";
  if (vs === "REJECTED") return "Rejected";
  if (vs === "REVOKED") return "Revoked";
  return "Pending Verification";
}

export const PLACEMENT_TYPE_OPTIONS = [
  { value: "FULL_TIME", label: "Full Time" },
  { value: "INTERNSHIP", label: "Internship" },
  { value: "INTERNSHIP_TO_FULL_TIME", label: "Internship to Full Time" },
  { value: "CONTRACT", label: "Contract" },
  { value: "OTHER", label: "Other" },
];

export function getPlacementStatusBadgeClass(status) {
  switch (String(status || "").toUpperCase()) {
    case "CONFIRMED":
      return "bg-emerald-100 text-emerald-800";
    case "PENDING_VERIFICATION":
      return "bg-amber-100 text-amber-800";
    case "REVOKED":
    case "CANCELLED":
      return "bg-rose-100 text-rose-800";
    default:
      return "bg-slate-100 text-slate-700";
  }
}

export function formatPlacementPackage(pkg = {}) {
  const currency = pkg?.currency || "INR";
  const total = Number(pkg?.total_ctc || 0);
  return `${currency} ${total.toLocaleString("en-IN")}`;
}
