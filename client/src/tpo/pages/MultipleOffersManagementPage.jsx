import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import customFetch from "../../utils/customFetch";

export default function MultipleOffersManagementPage() {
  const [portfolios, setPortfolios] = useState([]);
  const [overallSummary, setOverallSummary] = useState({
    total: 0,
    pending: 0,
    accepted: 0,
    declined: 0,
  });
  const [onlyMultiple, setOnlyMultiple] = useState(true);
  const [onlyConflicts, setOnlyConflicts] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [expandedStudentId, setExpandedStudentId] = useState("");
  const [resolvingStudent, setResolvingStudent] = useState(null);
  const [winningOfferId, setWinningOfferId] = useState("");
  const [resolutionReason, setResolutionReason] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function loadDashboard() {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams();
      if (onlyMultiple) params.set("only_multiple", "true");
      if (onlyConflicts) params.set("only_conflicts", "true");
      const { data } = await customFetch.get(`/offers/tpo/multiple?${params.toString()}`);
      setPortfolios(Array.isArray(data?.items) ? data.items : []);
      if (data?.overall_summary) setOverallSummary(data.overall_summary);
    } catch (err) {
      setError(err?.response?.data?.msg || "Failed to load multiple offers dashboard");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadDashboard();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onlyMultiple, onlyConflicts]);

  async function handleResolveConflict(e) {
    e.preventDefault();
    if (!resolvingStudent || !winningOfferId || resolutionReason.trim().length < 5 || submitting) {
      setError("Select a winning offer and provide a resolution reason (min 5 characters).");
      return;
    }
    setSubmitting(true);
    setError("");
    try {
      await customFetch.post(
        `/offers/tpo/students/${resolvingStudent.student_id}/resolve-conflict`,
        {
          winning_offer_id: winningOfferId,
          reason: resolutionReason.trim(),
        },
      );
      setResolvingStudent(null);
      setWinningOfferId("");
      setResolutionReason("");
      await loadDashboard();
    } catch (err) {
      setError(err?.response?.data?.msg || "Failed to resolve accepted offer conflict");
    } finally {
      setSubmitting(false);
    }
  }

  const conflictStudentsCount = portfolios.filter((p) => p.has_accepted_conflict).length;

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Multiple Offers Management</h1>
        <p className="text-sm text-slate-600">
          Monitor students holding multiple offers, inspect per-offer states, and resolve accepted
          offer conflicts safely.
        </p>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {error}
        </div>
      )}

      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        <div className="rounded-xl border border-slate-200 bg-white p-3">
          <div className="text-xs text-slate-500">Students Tracked</div>
          <div className="text-xl font-bold">{portfolios.length}</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-3">
          <div className="text-xs text-slate-500">Total Offers</div>
          <div className="text-xl font-bold">{overallSummary.total}</div>
        </div>
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-3">
          <div className="text-xs text-amber-700">Pending Offers</div>
          <div className="text-xl font-bold text-amber-900">{overallSummary.pending}</div>
        </div>
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3">
          <div className="text-xs text-emerald-700">Accepted Offers</div>
          <div className="text-xl font-bold text-emerald-900">{overallSummary.accepted}</div>
        </div>
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-3">
          <div className="text-xs text-rose-700">Accepted Conflicts</div>
          <div className="text-xl font-bold text-rose-900">{conflictStudentsCount}</div>
        </div>
      </div>

      <div className="flex flex-wrap gap-4 items-center bg-white border border-slate-200 rounded-xl p-4 text-sm">
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={onlyMultiple}
            onChange={(e) => setOnlyMultiple(e.target.checked)}
          />
          Only students with multiple offers
        </label>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={onlyConflicts}
            onChange={(e) => setOnlyConflicts(e.target.checked)}
          />
          Only accepted-offer conflicts
        </label>
      </div>

      {loading ? (
        <div className="text-sm text-slate-500">Loading student offer portfolios...</div>
      ) : portfolios.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-slate-500">
          No students match the selected multiple-offer filters.
        </div>
      ) : (
        <div className="space-y-3">
          {portfolios.map((p) => {
            const isExpanded = expandedStudentId === p.student_id;
            return (
              <div
                key={p.student_id}
                className="rounded-xl border border-slate-200 bg-white p-4 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="font-semibold text-slate-900">
                      {p.student_name || p.student_id}
                    </div>
                    <div className="text-xs text-slate-500">
                      Total: {p.summary.total} • Pending: {p.summary.pending} • Accepted:{" "}
                      {p.summary.accepted} • Declined: {p.summary.declined}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {p.has_accepted_conflict && (
                      <button
                        type="button"
                        onClick={() => {
                          setResolvingStudent(p);
                          setWinningOfferId(p.summary.accepted_offer_ids?.[0] || "");
                        }}
                        className="px-3 py-1.5 rounded bg-rose-600 text-white text-xs font-medium"
                      >
                        Resolve Conflict
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedStudentId(isExpanded ? "" : p.student_id)
                      }
                      className="px-3 py-1.5 rounded border border-slate-300 text-xs"
                    >
                      {isExpanded ? "Hide Offers" : "Inspect Offers"}
                    </button>
                  </div>
                </div>

                {isExpanded && (
                  <div className="border-t border-slate-100 pt-3 space-y-2 text-xs">
                    {(p.offers || []).map((o) => (
                      <div
                        key={o._id}
                        className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 rounded p-2.5"
                      >
                        <div>
                          <span className="font-semibold">{o.offer_number}</span> •{" "}
                          {o.company_name || o?.offer_snapshot?.company_name} — {o.job_title} (CTC:{" "}
                          {o?.package_breakdown?.total_ctc ?? o.ctc ?? 0})
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="px-2 py-0.5 rounded bg-white border border-slate-200 font-medium">
                            {o.status}
                          </span>
                          <Link
                            to={`/dashboard/offers/${o._id}/history`}
                            className="text-indigo-600 hover:underline"
                          >
                            History
                          </Link>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {resolvingStudent && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center p-4 z-50">
          <form
            onSubmit={handleResolveConflict}
            className="bg-white rounded-xl max-w-md w-full p-6 space-y-4 shadow-xl"
          >
            <h2 className="text-lg font-semibold text-slate-900">
              Resolve Accepted Offer Conflict
            </h2>
            <p className="text-xs text-slate-600">
              Select the authoritative winning accepted offer. Other conflicting accepted offers will
              be transitioned to WITHDRAWN while preserving complete history.
            </p>
            <select
              value={winningOfferId}
              onChange={(e) => setWinningOfferId(e.target.value)}
              className="w-full border border-slate-300 rounded px-3 py-2 text-sm"
            >
              <option value="">Select winning offer...</option>
              {(resolvingStudent.offers || [])
                .filter((o) => ["ACCEPTED", "SENT"].includes(o.status))
                .map((o) => (
                  <option key={o._id} value={o._id}>
                    {o.offer_number} — {o.company_name || o.job_title} ({o.status})
                  </option>
                ))}
            </select>
            <textarea
              rows={3}
              value={resolutionReason}
              onChange={(e) => setResolutionReason(e.target.value)}
              placeholder="Mandatory resolution reason (min 5 chars)..."
              className="w-full border border-slate-300 rounded px-3 py-2 text-sm"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setResolvingStudent(null)}
                className="px-3 py-1.5 rounded border border-slate-300 text-sm"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-4 py-1.5 rounded bg-rose-600 text-white text-sm"
              >
                {submitting ? "Resolving..." : "Confirm Resolution"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
