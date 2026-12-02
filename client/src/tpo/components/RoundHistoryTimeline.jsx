import React from "react";
import { formatHistoryTimestamp, getRoundEventBadge } from "../../utils/roundHistory";

export default function RoundHistoryTimeline({ events = [] }) {
  if (!Array.isArray(events) || events.length === 0) {
    return (
      <div
        role="status"
        className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-8 text-center text-sm text-slate-500"
      >
        No recruitment activity yet.
      </div>
    );
  }

  return (
    <ol aria-label="Candidate recruitment timeline" className="relative space-y-4 border-l-2 border-slate-200 pl-6">
      {events.map((evt, idx) => {
        const badge = getRoundEventBadge(evt.event_type);
        return (
          <li
            key={evt._id || evt.event_key || idx}
            tabIndex={0}
            className="relative rounded-xl border border-slate-200 bg-white p-4 shadow-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
          >
            <span
              aria-hidden="true"
              className="absolute -left-[33px] top-4 flex h-6 w-6 items-center justify-center rounded-full border border-slate-300 bg-white text-xs font-bold text-slate-700"
            >
              {badge.symbol}
            </span>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-semibold text-slate-900">{evt.title}</h3>
                <span className={`rounded-full border px-2.5 py-0.5 text-xs font-medium ${badge.badgeClass}`}>
                  {badge.label}
                </span>
              </div>
              <time
                dateTime={evt.event_timestamp}
                className="text-xs text-slate-500"
              >
                {formatHistoryTimestamp(evt.event_timestamp)}
              </time>
            </div>

            {evt.summary && <p className="mt-1 text-sm text-slate-600">{evt.summary}</p>}

            <div className="mt-2 flex flex-wrap gap-3 text-xs text-slate-500">
              <span>Round Type: {evt.round_type || "CUSTOM"}</span>
              {evt.round_number !== null && evt.round_number !== undefined && (
                <span>Round #{evt.round_number}</span>
              )}
              {evt.actor_role && <span>Actor: {evt.actor_role}</span>}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
