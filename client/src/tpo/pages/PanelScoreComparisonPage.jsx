import React, { useCallback, useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import api from "../../utils/customFetch";
import { SCORING_OUTCOME_META } from "../../utils/interviewScoring";

export default function PanelScoreComparisonPage() {
  const { sessionId } = useParams();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reopenTarget, setReopenTarget] = useState(null);
  const [reopenReason, setReopenReason] = useState("");

  const loadScorecards = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await api.get(`/api/interview-scoring/sessions/${sessionId}/scorecards`);
      setData(res.data);
    } catch (err) {
      setError(err?.response?.data?.error || err?.message || "Failed to load panel scores");
    } finally {
      setLoading(false);
    }
  }, [sessionId]);

  useEffect(() => {
    loadScorecards();
  }, [loadScorecards]);

  const handleFinalize = async (scorecardId) => {
    try {
      await api.post(`/api/interview-scoring/scorecards/${scorecardId}/finalize`, {});
      await loadScorecards();
    } catch (err) {
      setError(err?.response?.data?.error || "Failed to finalize scorecard");
    }
  };

  const handleReopenSubmit = async (e) => {
    e.preventDefault();
    if (!reopenTarget) return;
    try {
      await api.post(`/api/interview-scoring/scorecards/${reopenTarget}/reopen`, {
        reason: reopenReason,
      });
      setReopenTarget(null);
      setReopenReason("");
      await loadScorecards();
    } catch (err) {
      setError(err?.response?.data?.error || "Failed to reopen scorecard");
    }
  };

  if (loading) {
    return <div className="p-6 text-sm text-slate-600">Loading panel scorecards...</div>;
  }

  const aggregation = data?.aggregation;
  const scorecards = data?.scorecards || [];
  const outcomeMeta =
    SCORING_OUTCOME_META[aggregation?.outcome] || SCORING_OUTCOME_META.NOT_EVALUATED;

  return (
    <div className="mx-auto max-w-6xl p-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Panel Score Comparison</h1>
          <p className="text-sm text-slate-500">Session ID: {sessionId}</p>
        </div>
        {aggregation && (
          <div className="flex items-center gap-4 rounded-xl border border-slate-200 bg-white px-5 py-3 shadow-sm">
            <div>
              <div className="text-xs text-slate-500">Aggregated Score</div>
              <div className="text-xl font-bold text-slate-900">
                {aggregation.aggregated_score !== null ? `${aggregation.aggregated_score}%` : "—"}
              </div>
            </div>
            <span className={`rounded-full border px-3 py-1 text-xs font-semibold ${outcomeMeta.badgeClass}`}>
              {outcomeMeta.label}
            </span>
          </div>
        )}
      </div>

      {error && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {error}
        </div>
      )}

      {aggregation?.discrepancy_detected && (
        <div className="rounded-lg border border-orange-200 bg-orange-50 px-4 py-3 text-sm text-orange-800">
          Panel score discrepancy detected (spread: {aggregation.spread}%). Manual review required before final progression.
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {scorecards.map((card) => {
          const cardOutcome =
            SCORING_OUTCOME_META[card.passing_result] || SCORING_OUTCOME_META.NOT_EVALUATED;
          return (
            <div key={card._id} className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-sm font-semibold text-slate-900">
                    Evaluator: {String(card.evaluator_id)}
                  </div>
                  <div className="text-xs text-slate-500">
                    Status: {card.status} • v{card.scorecard_version}
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-lg font-bold text-slate-900">{card.calculated_score}%</div>
                  <span className={`inline-block rounded-full border px-2 py-0.5 text-xs ${cardOutcome.badgeClass}`}>
                    {cardOutcome.label}
                  </span>
                </div>
              </div>

              <div className="divide-y divide-slate-100 text-sm">
                {(card.criterion_scores || []).map((item) => (
                  <div key={item.criterion_id} className="flex items-center justify-between py-2">
                    <div>
                      <div className="font-medium text-slate-800">{item.criterion_name_snapshot}</div>
                      {item.comment && <div className="text-xs text-slate-500">{item.comment}</div>}
                    </div>
                    <div className="text-right font-medium text-slate-700">
                      {item.score}/{item.maximum_score} ({item.weighted_score}%)
                    </div>
                  </div>
                ))}
              </div>

              <div className="flex justify-end gap-2 pt-2">
                {card.status === "SUBMITTED" && (
                  <button
                    type="button"
                    onClick={() => handleFinalize(card._id)}
                    className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-700"
                  >
                    Finalize
                  </button>
                )}
                {["SUBMITTED", "FINALIZED", "LOCKED", "REVIEW_REQUIRED"].includes(card.status) && (
                  <button
                    type="button"
                    onClick={() => setReopenTarget(card._id)}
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
          <h3 className="text-sm font-semibold text-slate-900">Reopen Scorecard</h3>
          <textarea
            required
            minLength={5}
            rows={2}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            placeholder="Enter mandatory reason for reopening..."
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
