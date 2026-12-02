import React, { useCallback, useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import api from "../../utils/customFetch";
import RoundHistoryTimeline from "../components/RoundHistoryTimeline";

export default function ApplicationTimelinePage() {
  const { applicationId } = useParams();
  const [events, setEvents] = useState([]);
  const [summary, setSummary] = useState(null);
  const [eventType, setEventType] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const loadTimeline = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const qs = eventType ? `?eventType=${encodeURIComponent(eventType)}` : "";
      const res = await api.get(`/api/applications/${applicationId}/round-history${qs}`);
      setEvents(res.data?.events || []);
      setSummary(res.data?.current_summary || null);
    } catch (err) {
      setError(err?.response?.data?.error || err?.message || "Failed to load round history");
    } finally {
      setLoading(false);
    }
  }, [applicationId, eventType]);

  useEffect(() => {
    loadTimeline();
  }, [loadTimeline]);

  if (loading) {
    return <div className="p-6 text-sm text-slate-600">Loading recruitment timeline...</div>;
  }

  return (
    <div className="mx-auto max-w-4xl p-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Recruitment Round History</h1>
          <p className="text-sm text-slate-500">Application ID: {applicationId}</p>
        </div>

        <select
          aria-label="Filter by event type"
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
          value={eventType}
          onChange={(e) => setEventType(e.target.value)}
        >
          <option value="">All Events</option>
          <option value="SCORE_SUBMITTED">Score Submitted</option>
          <option value="DECISION_FINALIZED">Decision Finalized</option>
          <option value="CANDIDATE_ADVANCED">Candidate Advanced</option>
          <option value="CANDIDATE_BLOCKED">Candidate Blocked</option>
        </select>
      </div>

      {summary && (
        <div className="grid grid-cols-2 gap-4 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-4">
          <div>
            <div className="text-xs text-slate-500">Current Round</div>
            <div className="text-lg font-bold text-slate-900">{summary.current_round}</div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Round Status</div>
            <div className="text-lg font-semibold text-slate-900">{summary.round_status}</div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Application Status</div>
            <div className="text-lg font-semibold text-indigo-700">{summary.canonical_status}</div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Final Result</div>
            <div className="text-lg font-semibold text-emerald-700">{summary.final_result}</div>
          </div>
        </div>
      )}

      {error && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {error}
        </div>
      )}

      <RoundHistoryTimeline events={events} />
    </div>
  );
}
