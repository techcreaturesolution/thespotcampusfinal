import React, { useCallback, useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import api from "../../utils/customFetch";
import { ADVANCEMENT_STATUS_META } from "../../utils/candidateAdvancement";

export default function StageAdvancementPage() {
  const { stageId } = useParams();
  const [records, setRecords] = useState([]);
  const [analytics, setAnalytics] = useState(null);
  const [statusFilter, setStatusFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reopenTarget, setReopenTarget] = useState(null);
  const [reopenReason, setReopenReason] = useState("");

  const loadAdvancement = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const qs = statusFilter ? `?status=${encodeURIComponent(statusFilter)}` : "";
      const res = await api.get(`/api/recruitment-stages/${stageId}/advancement-status${qs}`);
      setRecords(res.data?.records || []);
      setAnalytics(res.data?.analytics || null);
    } catch (err) {
      setError(err?.response?.data?.error || err?.message || "Failed to load advancement status");
    } finally {
      setLoading(false);
    }
  }, [stageId, statusFilter]);

  useEffect(() => {
    loadAdvancement();
  }, [loadAdvancement]);

  const handleApprove = async (applicationId) => {
    try {
      await api.post(`/api/applications/${applicationId}/advancement/approve`, {
        from_stage_id: stageId,
      });
      await loadAdvancement();
    } catch (err) {
      setError(err?.response?.data?.error || "Failed to approve advancement");
    }
  };

  const handleReopenSubmit = async (e) => {
    e.preventDefault();
    if (!reopenTarget) return;
    try {
      await api.post(`/api/applications/${reopenTarget}/advancement/reopen`, {
        from_stage_id: stageId,
        reason: reopenReason,
      });
      setReopenTarget(null);
      setReopenReason("");
      await loadAdvancement();
    } catch (err) {
      setError(err?.response?.data?.error || "Failed to reopen advancement");
    }
  };

  if (loading) {
    return <div className="p-6 text-sm text-slate-600">Loading candidate advancement...</div>;
  }

  return (
    <div className="mx-auto max-w-6xl p-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Candidate Advancement</h1>
          <p className="text-sm text-slate-500">Stage ID: {stageId}</p>
        </div>

        <select
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
        >
          <option value="">All Statuses</option>
          <option value="ADVANCED">Advanced</option>
          <option value="READY">Ready for Approval</option>
          <option value="BLOCKED">Blocked</option>
          <option value="ON_HOLD">On Hold</option>
          <option value="REVIEW_REQUIRED">Review Required</option>
          <option value="REJECTED">Rejected</option>
        </select>
      </div>

      {analytics && (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-xs text-slate-500">Total Processed</div>
            <div className="text-2xl font-bold text-slate-900">{analytics.total}</div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-xs text-slate-500">Advancement Rate</div>
            <div className="text-2xl font-bold text-emerald-700">{analytics.advancement_rate}%</div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-xs text-slate-500">Pending Scheduling</div>
            <div className="text-2xl font-bold text-indigo-700">
              {analytics.counts?.PENDING_SCHEDULING ?? 0}
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-xs text-slate-500">Blocked</div>
            <div className="text-2xl font-bold text-rose-700">{analytics.counts?.BLOCKED ?? 0}</div>
          </div>
        </div>
      )}

      {error && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {error}
        </div>
      )}

      <div className="space-y-4">
        {records.map((rec) => {
          const meta = ADVANCEMENT_STATUS_META[rec.status] || ADVANCEMENT_STATUS_META.PENDING;
          return (
            <div
              key={rec._id}
              className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm flex flex-wrap items-center justify-between gap-4"
            >
              <div className="space-y-1">
                <div className="text-sm font-semibold text-slate-900">
                  Application: {String(rec.application_id)}
                </div>
                <div className="text-xs text-slate-500">
                  Round {rec.from_round_number} →{" "}
                  {rec.is_terminal_selection
                    ? "Final Selection"
                    : rec.to_round_number
                      ? `Round ${rec.to_round_number} (${rec.next_stage_type || "Stage"})`
                      : "Pending"}{" "}
                  • Mode: {rec.advancement_mode}
                </div>
                {rec.eligibility_block_reason && (
                  <div className="text-xs text-rose-600">{rec.eligibility_block_reason}</div>
                )}
                {rec.scheduling_required && rec.status === "ADVANCED" && (
                  <div className="text-xs text-indigo-600">Next stage interview scheduling pending</div>
                )}
              </div>

              <div className="flex items-center gap-3">
                <span className={`rounded-full border px-3 py-1 text-xs font-semibold ${meta.badgeClass}`}>
                  {meta.label}
                </span>
                {rec.status === "READY" && (
                  <button
                    type="button"
                    onClick={() => handleApprove(rec.application_id)}
                    className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-700"
                  >
                    Approve Advancement
                  </button>
                )}
                {rec.status === "ADVANCED" && (
                  <button
                    type="button"
                    onClick={() => setReopenTarget(rec.application_id)}
                    className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    Reopen
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {reopenTarget && (
        <form
          onSubmit={handleReopenSubmit}
          className="rounded-xl border border-slate-200 bg-white p-5 shadow-md space-y-3"
        >
          <h3 className="text-sm font-semibold text-slate-900">Reopen Advancement</h3>
          <textarea
            required
            minLength={5}
            rows={2}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            placeholder="Enter mandatory audit reason..."
            value={reopenReason}
            onChange={(e) => setReopenReason(e.target.value)}
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setReopenTarget(null)}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white"
            >
              Confirm Reopen
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
