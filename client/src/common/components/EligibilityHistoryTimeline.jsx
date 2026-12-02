import React, { useCallback, useEffect, useState } from "react";
import customFetch from "../../utils/customFetch";

export default function EligibilityHistoryTimeline({ jobId, studentId = null }) {
  const [events, setEvents] = useState([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [eventFilter, setEventFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const loadHistory = useCallback(async () => {
    if (!jobId) return;
    setLoading(true);
    setError("");
    try {
      const basePath = studentId
        ? `/jobs/${jobId}/eligibility/history/${studentId}`
        : `/jobs/${jobId}/eligibility/history`;
      const params = new URLSearchParams({ page: String(page), limit: "15" });
      if (eventFilter) params.set("eventType", eventFilter);

      const res = await customFetch.get(`${basePath}?${params.toString()}`);
      const list = res.data?.history || res.data?.events || [];
      setEvents(list);
      setTotalPages(res.data?.pagination?.totalPages || res.data?.pagination?.total_pages || 1);
    } catch (err) {
      setError(err?.response?.data?.error || err?.message || "Failed to load eligibility history");
    } finally {
      setLoading(false);
    }
  }, [jobId, studentId, page, eventFilter]);

  useEffect(() => {
    loadHistory();
  }, [loadHistory]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-base font-bold text-slate-900">
          {studentId ? "Student Eligibility History" : "Opportunity Eligibility History"}
        </h3>
        <select
          aria-label="Filter eligibility history"
          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
          value={eventFilter}
          onChange={(e) => {
            setPage(1);
            setEventFilter(e.target.value);
          }}
        >
          <option value="">All Events</option>
          <option value="EVALUATION">Evaluations</option>
          <option value="OVERRIDE_CREATED">Override Created</option>
          <option value="OVERRIDE_REVERTED">Override Reverted</option>
          <option value="RULE_UPDATED">Rule Updated</option>
        </select>
      </div>

      {loading && <div className="p-4 text-sm text-slate-500">Loading eligibility history...</div>}

      {error && (
        <div className="flex items-center justify-between rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700">
          <span>{error}</span>
          <button
            type="button"
            onClick={loadHistory}
            className="rounded border border-rose-300 bg-white px-2.5 py-1 font-semibold"
          >
            Retry
          </button>
        </div>
      )}

      {!loading && !error && events.length === 0 && (
        <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-6 text-center text-sm text-slate-500">
          No eligibility history events found.
        </div>
      )}

      {!loading && !error && events.length > 0 && (
        <ol className="space-y-3 border-l-2 border-slate-200 pl-5">
          {events.map((evt, idx) => (
            <li
              key={evt._id || idx}
              className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs space-y-1.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold uppercase tracking-wide text-indigo-700">
                  {evt.event_type || evt.action || "EVALUATION"}
                </span>
                <time className="text-xs text-slate-500">
                  {evt.createdAt || evt.timestamp
                    ? new Date(evt.createdAt || evt.timestamp).toLocaleString()
                    : "—"}
                </time>
              </div>
              <div className="text-xs text-slate-700">
                {evt.previous_result && (
                  <span className="mr-2">
                    <span className="font-semibold">Previous:</span> {evt.previous_result}
                  </span>
                )}
                {evt.new_result && (
                  <span>
                    <span className="font-semibold">New:</span> {evt.new_result}
                  </span>
                )}
              </div>
              {evt.reason && <p className="text-xs text-slate-600">Reason: {evt.reason}</p>}
              <div className="flex flex-wrap gap-3 text-[11px] text-slate-500">
                {evt.rule_version && <span>Rule v{evt.rule_version}</span>}
                {evt.actor_role && <span>Actor Role: {evt.actor_role}</span>}
                {evt.source && <span>Source: {evt.source}</span>}
              </div>
            </li>
          ))}
        </ol>
      )}

      {totalPages > 1 && (
        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="rounded-lg border border-slate-300 px-3 py-1 text-xs disabled:opacity-50"
          >
            Previous
          </button>
          <span className="text-xs text-slate-600">
            Page {page} of {totalPages}
          </span>
          <button
            type="button"
            disabled={page >= totalPages}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            className="rounded-lg border border-slate-300 px-3 py-1 text-xs disabled:opacity-50"
          >
            Next
          </button>
        </div>
      )}
    </div>
  );
}
