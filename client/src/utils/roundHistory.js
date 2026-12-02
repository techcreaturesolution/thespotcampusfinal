export const ROUND_EVENT_BADGE_META = {
  CANDIDATE_ADVANCED: {
    label: "Advanced",
    symbol: "→",
    badgeClass: "bg-emerald-100 text-emerald-800 border-emerald-200",
  },
  DECISION_FINALIZED: {
    label: "Decision Finalized",
    symbol: "✓",
    badgeClass: "bg-indigo-100 text-indigo-800 border-indigo-200",
  },
  SCORE_SUBMITTED: {
    label: "Score Submitted",
    symbol: "★",
    badgeClass: "bg-sky-100 text-sky-800 border-sky-200",
  },
  CANDIDATE_BLOCKED: {
    label: "Blocked",
    symbol: "!",
    badgeClass: "bg-rose-100 text-rose-800 border-rose-200",
  },
  DEFAULT: {
    label: "Event",
    symbol: "•",
    badgeClass: "bg-slate-100 text-slate-700 border-slate-200",
  },
};

export function formatHistoryTimestamp(isoDate, locale = "en-IN") {
  if (!isoDate) return "—";
  const d = new Date(isoDate);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString(locale, {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function getRoundEventBadge(eventType) {
  return ROUND_EVENT_BADGE_META[String(eventType || "").toUpperCase()] || ROUND_EVENT_BADGE_META.DEFAULT;
}
