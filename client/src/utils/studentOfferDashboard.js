export function getClassificationBadge(classification) {
  const cls = String(classification || "NORMAL").toUpperCase();
  if (cls === "SUPER_DREAM") {
    return { label: "SUPER DREAM", className: "bg-purple-100 text-purple-800" };
  }
  if (cls === "DREAM_COMPANY") {
    return { label: "DREAM", className: "bg-indigo-100 text-indigo-800" };
  }
  return { label: "NORMAL", className: "bg-slate-100 text-slate-700" };
}

export function isDeadlineApproaching(deadline, now = new Date()) {
  if (!deadline) return false;
  const ts = new Date(deadline).getTime();
  if (Number.isNaN(ts)) return false;
  const diffDays = (ts - new Date(now).getTime()) / (1000 * 60 * 60 * 24);
  return diffDays >= 0 && diffDays <= 3;
}

export function isDeadlinePassed(deadline, now = new Date()) {
  if (!deadline) return false;
  const ts = new Date(deadline).getTime();
  if (Number.isNaN(ts)) return false;
  return ts < new Date(now).getTime();
}

export function getFriendlyOfferError(err, fallback = "Unable to load your offers. Please try again.") {
  const status = err?.response?.status;
  if (status === 401 || status === 403) {
    return "You are not authorized to view this offer.";
  }
  if (status === 404) {
    return "This offer is no longer available.";
  }
  return err?.response?.data?.msg || err?.response?.data?.error || fallback;
}
