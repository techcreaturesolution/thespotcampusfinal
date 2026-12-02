import React, { useCallback, useEffect, useState } from "react";
import { toast } from "react-toastify";
import customFetch from "../../utils/customFetch";
import {
  buildOverridePayload,
  canManageEligibilityOverrides,
  getEligibilityBadgeMeta,
} from "../../utils/eligibilityOperations";

export default function EligibilityOverrideModal({
  isOpen,
  onClose,
  jobId,
  studentId,
  studentName = "",
  userRole,
  onUpdated,
}) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [decision, setDecision] = useState("ELIGIBLE");
  const [reason, setReason] = useState("");
  const [comment, setComment] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState("");

  const allowed = canManageEligibilityOverrides(userRole);

  const loadOverrideState = useCallback(async () => {
    if (!isOpen || !jobId || !studentId) return;
    setLoading(true);
    setError("");
    try {
      const res = await customFetch.get(`/jobs/${jobId}/eligibility/overrides/${studentId}`);
      setData(res.data);
    } catch (err) {
      setError(err?.response?.data?.error || err?.message || "Failed to load override state");
    } finally {
      setLoading(false);
    }
  }, [isOpen, jobId, studentId]);

  useEffect(() => {
    loadOverrideState();
  }, [loadOverrideState]);

  if (!isOpen) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!allowed || submitting) return;
    if (!confirmed) {
      setError("Please confirm that you want to apply this manual eligibility override.");
      return;
    }

    const built = buildOverridePayload({ decision, reason, comment });
    if (!built.valid) {
      setError(built.error);
      return;
    }

    setSubmitting(true);
    setError("");
    try {
      await customFetch.post(`/jobs/${jobId}/eligibility/overrides/${studentId}`, built.payload);
      toast.success("Manual eligibility override applied");
      setReason("");
      setComment("");
      setConfirmed(false);
      await loadOverrideState();
      if (onUpdated) onUpdated();
    } catch (err) {
      setError(err?.response?.data?.error || err?.message || "Failed to apply override");
    } finally {
      setSubmitting(false);
    }
  };

  const handleRevert = async () => {
    if (!allowed || submitting) return;
    if (!window.confirm("Revert the active manual override and restore automatic eligibility?")) return;
    setSubmitting(true);
    setError("");
    try {
      await customFetch.delete(`/jobs/${jobId}/eligibility/overrides/${studentId}`);
      toast.success("Manual override reverted");
      await loadOverrideState();
      if (onUpdated) onUpdated();
    } catch (err) {
      setError(err?.response?.data?.error || err?.message || "Failed to revert override");
    } finally {
      setSubmitting(false);
    }
  };

  const autoStatus = data?.automatic_result?.status || data?.automaticResult?.status || "UNCHECKED";
  const activeOverride = data?.active_override || data?.override || null;
  const effectiveStatus = data?.effective_result?.status || data?.effectiveStatus || autoStatus;

  const autoBadge = getEligibilityBadgeMeta(autoStatus);
  const effBadge = getEligibilityBadgeMeta(effectiveStatus);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
      <div className="w-full max-w-xl rounded-2xl border border-slate-200 bg-white p-6 shadow-xl space-y-5">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <div>
            <h2 className="text-lg font-bold text-slate-900">Manual Eligibility Override</h2>
            <p className="text-xs text-slate-500">
              Student: {studentName || studentId}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-200 px-3 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50"
          >
            Close
          </button>
        </div>

        {loading && <div className="text-sm text-slate-500">Loading override details...</div>}

        {error && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
            {error}
          </div>
        )}

        {data && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
              <div className="text-[11px] font-semibold uppercase text-slate-500">Automatic Result</div>
              <span className={`mt-1 inline-block rounded-full border px-2.5 py-0.5 text-xs font-semibold ${autoBadge.badgeClass}`}>
                {autoBadge.label}
              </span>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
              <div className="text-[11px] font-semibold uppercase text-slate-500">Manual Override</div>
              {activeOverride && !activeOverride.reverted ? (
                <div className="mt-1 space-y-0.5 text-xs text-indigo-800">
                  <div className="font-semibold">{activeOverride.decision || "ACTIVE"}</div>
                  <div className="text-[11px] text-slate-600">{activeOverride.reason}</div>
                </div>
              ) : (
                <div className="mt-1 text-xs text-slate-500">
                  {activeOverride?.reverted ? "Reverted" : "None"}
                </div>
              )}
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
              <div className="text-[11px] font-semibold uppercase text-slate-500">Effective Result</div>
              <span className={`mt-1 inline-block rounded-full border px-2.5 py-0.5 text-xs font-semibold ${effBadge.badgeClass}`}>
                {effBadge.label}
              </span>
            </div>
          </div>
        )}

        {activeOverride && !activeOverride.reverted && (
          <div className="rounded-xl border border-indigo-200 bg-indigo-50/70 p-3 text-xs text-indigo-900 space-y-1">
            <div>
              <span className="font-semibold">Override Actor:</span>{" "}
              {activeOverride.overridden_by_role || "Authorized Staff"} (
              {String(activeOverride.overridden_by || "—")})
            </div>
            <div>
              <span className="font-semibold">Timestamp:</span>{" "}
              {activeOverride.createdAt ? new Date(activeOverride.createdAt).toLocaleString() : "—"}
            </div>
            {allowed && (
              <button
                type="button"
                disabled={submitting}
                onClick={handleRevert}
                className="mt-2 rounded-lg border border-rose-300 bg-white px-3 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50"
              >
                Revert Override
              </button>
            )}
          </div>
        )}

        {allowed ? (
          <form onSubmit={handleSubmit} className="space-y-3 border-t border-slate-100 pt-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Override Decision
              </label>
              <select
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                value={decision}
                onChange={(e) => setDecision(e.target.value)}
              >
                <option value="ELIGIBLE">ELIGIBLE (Grant Exception)</option>
                <option value="INELIGIBLE">INELIGIBLE (Mark Ineligible)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Mandatory Reason (min 5 characters)
              </label>
              <textarea
                required
                minLength={5}
                rows={2}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                placeholder="Explain why automatic eligibility is being overridden..."
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Optional Comment
              </label>
              <input
                type="text"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                placeholder="Additional context (optional)"
                value={comment}
                onChange={(e) => setComment(e.target.value)}
              />
            </div>

            <label className="flex items-center gap-2 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={confirmed}
                onChange={(e) => setConfirmed(e.target.checked)}
              />
              <span>I confirm this manual override preserves the automatic result for audit.</span>
            </label>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                {submitting ? "Applying..." : "Apply Override"}
              </button>
            </div>
          </form>
        ) : (
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
            You do not have permission to create or revert eligibility overrides.
          </div>
        )}
      </div>
    </div>
  );
}
