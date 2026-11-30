import React, { useCallback, useEffect, useState } from "react";
import { toast } from "react-toastify";
import {
  FiAlertTriangle,
  FiArchive,
  FiCheckCircle,
  FiClock,
  FiPauseCircle,
  FiPlayCircle,
  FiRefreshCw,
  FiRotateCcw,
  FiShield,
  FiX,
} from "react-icons/fi";
import customFetch from "../../utils/customFetch";
import Loading from "./Loading";

const ACTION_ENDPOINT_MAP = {
  ACTIVATE: "activate",
  DEACTIVATE: "deactivate",
  SUSPEND: "suspend",
  ARCHIVE: "archive",
  RESTORE: "restore",
};

const ACTION_STYLE_MAP = {
  ACTIVATE: "bg-emerald-600 text-white hover:bg-emerald-700",
  DEACTIVATE: "bg-slate-700 text-white hover:bg-slate-800",
  SUSPEND: "bg-amber-600 text-white hover:bg-amber-700",
  ARCHIVE: "bg-rose-600 text-white hover:bg-rose-700",
  RESTORE: "bg-[#3730a3] text-white hover:bg-[#312e81]",
};

const ACTION_ICON_MAP = {
  ACTIVATE: FiPlayCircle,
  DEACTIVATE: FiPauseCircle,
  SUSPEND: FiAlertTriangle,
  ARCHIVE: FiArchive,
  RESTORE: FiRotateCcw,
};

const LIFECYCLE_BADGE_MAP = {
  Active: "bg-emerald-50 text-emerald-700 border-emerald-200",
  Inactive: "bg-slate-100 text-slate-700 border-slate-300",
  Suspended: "bg-amber-50 text-amber-800 border-amber-200",
  Archived: "bg-rose-50 text-rose-700 border-rose-200",
};

const CompanyLifecycleModal = ({
  companyId,
  companyName = "",
  initialAction = null,
  onClose,
  onTransitionComplete,
}) => {
  const [lifecycle, setLifecycle] = useState(null);
  const [availableActions, setAvailableActions] = useState([]);
  const [downstream, setDownstream] = useState(null);
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState("");

  const [pendingAction, setPendingAction] = useState(initialAction);
  const [reason, setReason] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const fetchLifecycleData = useCallback(async () => {
    if (!companyId) return;
    setLoading(true);
    setErrorMsg("");
    try {
      const [stateRes, historyRes] = await Promise.all([
        customFetch.get(`/companies/${companyId}/lifecycle`),
        customFetch.get(`/companies/${companyId}/lifecycle/history?limit=20`),
      ]);
      setLifecycle(stateRes.data?.lifecycle || null);
      setAvailableActions(
        Array.isArray(stateRes.data?.available_actions) ? stateRes.data.available_actions : [],
      );
      setDownstream(stateRes.data?.downstream_impact || null);
      setHistory(Array.isArray(historyRes.data?.items) ? historyRes.data.items : []);
    } catch (err) {
      setErrorMsg(err?.response?.data?.msg || "Failed to load company lifecycle state.");
    } finally {
      setLoading(false);
    }
  }, [companyId]);

  useEffect(() => {
    fetchLifecycleData();
  }, [fetchLifecycleData]);

  useEffect(() => {
    if (initialAction && availableActions.length > 0) {
      const matched = availableActions.find((a) => a.action === initialAction);
      if (matched) setPendingAction(matched);
    }
  }, [availableActions, initialAction]);

  const handleConfirmTransition = async (e) => {
    e.preventDefault();
    if (!pendingAction) return;

    const cleanReason = reason.trim();
    if (pendingAction.requires_reason && cleanReason.length < 5) {
      toast.error("Please enter a clear reason (at least 5 characters) for audit history.");
      return;
    }

    const segment = ACTION_ENDPOINT_MAP[pendingAction.action];
    if (!segment) return;

    setSubmitting(true);
    try {
      const { data } = await customFetch.post(`/companies/${companyId}/lifecycle/${segment}`, {
        reason: cleanReason,
        expected_version: lifecycle?.lifecycle_version || 1,
        idempotency_key: `ui-${companyId}-${pendingAction.action}-v${lifecycle?.lifecycle_version || 1}`,
      });
      toast.success(
        data?.changed
          ? `Company transitioned to ${data?.company?.lifecycle_status || pendingAction.target_state}.`
          : "Company is already in the target lifecycle state.",
      );
      setPendingAction(null);
      setReason("");
      await fetchLifecycleData();
      if (typeof onTransitionComplete === "function") onTransitionComplete(data);
    } catch (err) {
      toast.error(err?.response?.data?.msg || "Lifecycle transition failed.");
    } finally {
      setSubmitting(false);
    }
  };

  const currentStatus = lifecycle?.lifecycle_status || "Active";
  const badgeCls = LIFECYCLE_BADGE_MAP[currentStatus] || LIFECYCLE_BADGE_MAP.Active;

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-slate-50 rounded-2xl shadow-2xl border border-slate-200 w-full max-w-3xl max-h-[90vh] overflow-y-auto p-6 space-y-5">
        <div className="flex items-center justify-between gap-3 pb-3 border-b border-slate-200">
          <div>
            <h2 className="text-lg font-extrabold text-slate-900">
              Company Lifecycle — {lifecycle?.company_name || companyName}
            </h2>
            <p className="text-xs text-slate-500">
              Controlled state machine with concurrency locking, downstream safeguards, and audit history.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={fetchLifecycleData}
              className="p-2 rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
              title="Refresh"
            >
              <FiRefreshCw className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
              title="Close"
            >
              <FiX className="w-4 h-4" />
            </button>
          </div>
        </div>

        {loading ? (
          <div className="py-10 flex justify-center">
            <Loading />
          </div>
        ) : errorMsg ? (
          <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 text-sm">
            {errorMsg}
          </div>
        ) : (
          <>
            {/* Authoritative State + Downstream Summary */}
            <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2.5">
                  <span
                    className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-extrabold border ${badgeCls}`}
                  >
                    <FiShield className="w-3.5 h-3.5" />
                    Current State: {currentStatus}
                  </span>
                  <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-slate-100 text-slate-600 border border-slate-200">
                    Rev v{lifecycle?.lifecycle_version || 1}
                  </span>
                  <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-indigo-50 text-[#3730a3] border border-indigo-200">
                    Verification: {lifecycle?.company_verified}
                  </span>
                </div>
                {lifecycle?.lifecycle_updated_at && (
                  <span className="text-xs text-slate-500">
                    Updated: {new Date(lifecycle.lifecycle_updated_at).toLocaleString()}
                  </span>
                )}
              </div>

              {lifecycle?.lifecycle_reason && (
                <p className="text-xs text-slate-600 bg-slate-50 px-3 py-2 rounded-xl border border-slate-200">
                  <strong>Last Reason:</strong> {lifecycle.lifecycle_reason}
                </p>
              )}

              {downstream && (
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 pt-1 text-center text-xs">
                  <div className="p-2 rounded-xl bg-slate-50 border border-slate-200">
                    <p className="text-slate-500 font-semibold">Contacts</p>
                    <p className="font-extrabold text-slate-900">{downstream.contacts_count}</p>
                  </div>
                  <div className="p-2 rounded-xl bg-slate-50 border border-slate-200">
                    <p className="text-slate-500 font-semibold">Recruiters</p>
                    <p className="font-extrabold text-slate-900">{downstream.active_recruiters_count}</p>
                  </div>
                  <div className="p-2 rounded-xl bg-slate-50 border border-slate-200">
                    <p className="text-slate-500 font-semibold">Reminders</p>
                    <p className="font-extrabold text-slate-900">{downstream.pending_reminders_count}</p>
                  </div>
                  <div className="p-2 rounded-xl bg-slate-50 border border-slate-200">
                    <p className="text-slate-500 font-semibold">Hiring History</p>
                    <p className="font-extrabold text-slate-900">{downstream.hiring_history_count}</p>
                  </div>
                  <div className="p-2 rounded-xl bg-slate-50 border border-slate-200">
                    <p className="text-slate-500 font-semibold">Open Jobs</p>
                    <p className="font-extrabold text-slate-900">{downstream.open_jobs_count}</p>
                  </div>
                </div>
              )}

              {/* Server-authorized Actions */}
              {availableActions.length > 0 && (
                <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center gap-2">
                  <span className="text-xs font-bold text-slate-600 mr-1">Available Transitions:</span>
                  {availableActions.map((act) => {
                    const Icon = ACTION_ICON_MAP[act.action] || FiCheckCircle;
                    const btnCls = ACTION_STYLE_MAP[act.action] || ACTION_STYLE_MAP.ACTIVATE;
                    return (
                      <button
                        key={act.action}
                        type="button"
                        onClick={() => {
                          setPendingAction(act);
                          setReason("");
                        }}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition ${btnCls}`}
                      >
                        <Icon className="w-3.5 h-3.5" />
                        {act.label}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Confirmation Dialog Form */}
            {pendingAction && (
              <form
                onSubmit={handleConfirmTransition}
                className="bg-white rounded-2xl border-2 border-[#3730a3]/30 p-4 space-y-3 text-xs"
              >
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-extrabold text-slate-900">
                    Confirm Transition: {currentStatus} → {pendingAction.target_state}
                  </h3>
                  <button
                    type="button"
                    onClick={() => setPendingAction(null)}
                    className="text-slate-500 hover:text-slate-700 font-bold"
                  >
                    Cancel
                  </button>
                </div>

                {pendingAction.action === "ARCHIVE" && (
                  <p className="text-rose-700 bg-rose-50 px-3 py-2 rounded-xl border border-rose-200">
                    Archiving preserves historical Contacts, Recruiters, Activity Timeline, and Hiring History, while safely cancelling pending follow-up reminders and closing open jobs.
                  </p>
                )}

                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    Transition Reason {pendingAction.requires_reason ? "*" : "(optional)"}
                  </label>
                  <textarea
                    rows={2}
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    required={pendingAction.requires_reason}
                    placeholder="Document reason for audit history..."
                    className="w-full px-3 py-2 rounded-xl border border-slate-300"
                  />
                </div>

                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setPendingAction(null)}
                    className="px-3.5 py-2 rounded-xl border border-slate-200 font-bold text-slate-600"
                  >
                    Dismiss
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className={`px-4 py-2 rounded-xl font-bold ${
                      ACTION_STYLE_MAP[pendingAction.action] || "bg-[#3730a3] text-white"
                    }`}
                  >
                    {submitting ? "Applying..." : `Confirm ${pendingAction.label}`}
                  </button>
                </div>
              </form>
            )}

            {/* Immutable Transition History */}
            <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
              <div className="flex items-center gap-2">
                <FiClock className="w-4 h-4 text-[#3730a3]" />
                <h3 className="text-sm font-extrabold text-slate-900">
                  Immutable Transition History
                </h3>
              </div>

              {history.length === 0 ? (
                <p className="text-xs text-slate-500">No lifecycle transitions recorded yet.</p>
              ) : (
                <div className="space-y-2 max-h-60 overflow-y-auto">
                  {history.map((h) => (
                    <div
                      key={h.id}
                      className="rounded-xl border border-slate-200/80 bg-slate-50/70 px-3 py-2.5 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                    >
                      <div>
                        <p className="font-bold text-slate-900">
                          {h.previous_state || "Initial"} → {h.new_state || h.action}
                        </p>
                        {h.reason && <p className="text-slate-600 mt-0.5">Reason: {h.reason}</p>}
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          Actor: {h.actor_role || "System"}
                        </p>
                      </div>
                      <span className="text-[11px] text-slate-500 shrink-0">
                        {h.timestamp ? new Date(h.timestamp).toLocaleString() : "—"}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
};

export default CompanyLifecycleModal;
