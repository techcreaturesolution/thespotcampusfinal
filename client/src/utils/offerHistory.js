export const OFFER_HISTORY_CATEGORIES = [
  "OFFER",
  "PACKAGE",
  "LETTER",
  "RESPONSE",
  "POLICY",
  "JOINING",
  "PLACEMENT",
  "VERIFICATION",
  "ADMIN",
];

export function getOfferHistoryCategoryClass(category) {
  switch (String(category || "").toUpperCase()) {
    case "PACKAGE":
      return "bg-indigo-100 text-indigo-800";
    case "LETTER":
      return "bg-sky-100 text-sky-800";
    case "RESPONSE":
      return "bg-emerald-100 text-emerald-800";
    case "POLICY":
      return "bg-purple-100 text-purple-800";
    case "JOINING":
      return "bg-amber-100 text-amber-800";
    case "PLACEMENT":
    case "VERIFICATION":
      return "bg-teal-100 text-teal-800";
    default:
      return "bg-slate-100 text-slate-700";
  }
}

export function formatOfferHistoryDate(value) {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString();
}
