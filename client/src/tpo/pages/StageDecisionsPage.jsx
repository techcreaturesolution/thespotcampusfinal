import React, { useCallback, useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import api from "../../utils/customFetch";
import { DECISION_BADGE_META, formatExplanationChecks } from "../../utils/stageDecision";

export default function StageDecisionsPage() {
  const { stageId } = useParams();
  const [decisions, setDecisions] = useState([]);
  const [analytics, setAnalytics] = useState(null);
  const [filterDecision, setFilterDecision] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [modalAction, setModalAction] = useState(null);
  const [modalDecision, setModalDecision] = useState("PASS");
  const [modalReason, setModalReason] = useState("");

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const qs = filterDecision ? `?decision=${encodeURIComponent(filterDecision)}` : "";
      const res = await api.get(`/api/recruitment-stages/${stageId}/decisions${qs}`);
      setDecisions(res.data?.decisions || []);
      setAnalytics(res.data?.analytics || null);
    } catch (err) {
      setError(err?.response?.data?.error || err?.message || "Failed to load stage decisions");
    } finally {
      setLoading(false);
    }
  }, [stageId, filterDecision]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  const handleApprove = async (applicationId) => {
    try {
      await api.post(`/api/applications/${applicationId}/decision/approve`, { exam_id: stageId });
      await loadDashboard();
    } catch (err) {
      setError(err?.response?.data?.error || "Failed to approve decision");
    }
  };

  const handleFinalize = async (applicationId, publish = true) => {
    try {
      await api.post(`/api/applications/${applicationId}/decision/finalize`, {
        exam_id: stageId,
        publish_to_student: publish,
      });
      await loadDashboard();
    } catch (err) {
      setError(err?.response?.data?.error || "Failed to finalize decision");
    }
  };

  const handleModalSubmit = async (e) => {
    e.preventDefault();
    if (!modalAction) return;
    try {
      if (modalAction.type === "override") {
        await api.post(`/api/applications/${modalAction.applicationId}/decision/override`, {
          exam_id: stageId,
          decision: modalDecision,
          reason: modalReason,
        });
      } else if (modalAction.type === "reopen") {
        await api.post(`/api/applications/${modalAction.applicationId}/decision/reopen`, {
          exam_id: stageId,
          reason: modalReason,
        });
      }
      setModalAction(null);
      setModalReason("");
      await loadDashboard();
    } catch (err) {
      setError(err?.response?.data?.error || "Action failed");
    }
  };

  if (loading) {
    return <div className="p-6 text-sm text-slate-600">Loading stage decisions...</div>;
  }

  return (
    <div className="mx-auto max-w-6xl p-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Stage Pass/Fail Decisions</h1>
          <p className="text-sm text-slate-500">Stage ID: {stageId}</p>
        </div>

        <select
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
          value={filterDecision}
          onChange={(e) => setFilterDecision(e.target.value)}
        >
          <option value="">All Decisions</option>
          <option value="PASS">Pass</option>
          <option value="FAIL">Fail</option>
          <option value="HOLD">On Hold</option>
          <option value="REVIEW_REQUIRED">Review Required</option>
          <option value="PENDING">Pending</option>
        </select>
      </div>

      {analytics && (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-xs text-slate-500">Total Candidates</div>
            <div className="text-2xl font-bold text-slate-900">{analytics.total}</div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-xs text-slate-500">Pass Rate</div>
            <div className="text-2xl font-bold text-emerald-700">{analytics.pass_rate}%</div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-xs text-slate-500">Review Required</div>
            <div className="text-2xl font-bold text-orange-700">
              {analytics.counts?.REVIEW_REQUIRED ?? 0}
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-xs text-slate-500">Overridden</div>
            <div className="text-2xl font-bold text-indigo-700">
              {analytics.counts?.OVERRIDDEN ?? 0}
            </div>
          </div>
        </div>
      )}

      {error && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {error}
        </div>
      )}

      <div className="space-y-4">
        {decisions.map((item) => {
          const badge = DECISION_BADGE_META[item.decision] || DECISION_BADGE_META.PENDING;
          const checks = formatExplanationChecks(item.explanation);
          const isLocked = item.status === "FINALIZED";

          return (
            <div
              key={item._id}
              className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-sm font-semibold text-slate-900">
                    Application: {String(item.application_id)}
                  </div>
                  <div className="text-xs text-slate-500">
                    Score: {item.scoring_result_ref?.aggregated_score ?? "—"}% • Source:{" "}
                    {item.decision_source} • Status: {item.status} (v{item.decision_version})
                  </div>
                </div>
                <span className={`rounded-full border px-3 py-1 text-xs font-semibold ${badge.badgeClass}`}>
                  {badge.label}
                </span>
              </div>

              {checks.length > 0 && (
                <div className="grid grid-cols-1 gap-1.5 rounded-lg bg-slate-50 p-3 text-xs sm:grid-cols-2">
                  {checks.map((chk, idx) => (
                    <div
                      key={`${chk.code}-${idx}`}
                      className={chk.passed ? "text-emerald-700" : "text-rose-700"}
                    >
                      <span className="mr-1.5 font-bold">{chk.icon}</span>
                      {chk.label}
                    </div>
                  ))}
                </div>
              )}

              <div className="flex flex-wrap justify-end gap-2">
                {!isLocked && (
                  <>
                    <button
                      type="button"
                      onClick={() => handleApprove(item.application_id)}
                      className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      Approve
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setModalAction({ type: "override", applicationId: item.application_id })
                      }
                      className="rounded-lg border border-indigo-300 px-3 py-1.5 text-xs font-medium text-indigo-700 hover:bg-indigo-50"
                    >
                      Override
                    </button>
                    <button
                      type="button"
                      onClick={() => handleFinalize(item.application_id, true)}
                      className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-700"
                    >
                      Finalize & Publish
                    </button>
                  </>
                )}
                {isLocked && (
                  <button
                    type="button"
                    onClick={() =>
                      setModalAction({ type: "reopen", applicationId: item.application_id })
                    }
                    className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    Reopen Decision
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {modalAction && (
        <form
          onSubmit={handleModalSubmit}
          className="rounded-xl border border-slate-200 bg-white p-5 shadow-md space-y-3"
        >
          <h3 className="text-sm font-semibold text-slate-900">
            {modalAction.type === "override" ? "Override Decision" : "Reopen Finalized Decision"}
          </h3>
          {modalAction.type === "override" && (
            <select
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              value={modalDecision}
              onChange={(e) => setModalDecision(e.target.value)}
            >
              <option value="PASS">PASS</option>
              <option value="FAIL">FAIL</option>
              <option value="HOLD">HOLD</option>
            </select>
          )}
          <textarea
            required
            minLength={5}
            rows={2}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            placeholder="Enter mandatory audit reason..."
            value={modalReason}
            onChange={(e) => setModalReason(e.target.value)}
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setModalAction(null)}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white"
            >
              Confirm
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
