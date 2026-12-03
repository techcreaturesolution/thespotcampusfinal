import React, { useCallback, useEffect, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import customFetch from "../../utils/customFetch";
import InterviewFeedbackForm from "../components/InterviewFeedbackForm";
import EvaluatorScorecardForm from "../components/EvaluatorScorecardForm";

export default function SessionEvaluationPage() {
  const { sessionId } = useParams();
  const [searchParams] = useSearchParams();
  const examId = searchParams.get("examId") || "";

  const [config, setConfig] = useState(null);
  const [existingScorecard, setExistingScorecard] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const loadEvaluationContext = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const scoreRes = await customFetch.get(`/interview-scoring/sessions/${sessionId}/scorecards`);
      const cards = scoreRes.data?.scorecards || [];
      if (cards.length > 0) setExistingScorecard(cards[0]);

      const resolvedExamId = examId || cards[0]?.exam_id || "";
      if (resolvedExamId) {
        const cfgRes = await customFetch.get(
          `/interview-scoring/round/${resolvedExamId}/configs/active`,
        );
        setConfig(cfgRes.data?.config || null);
      }
    } catch (err) {
      setError(
        err?.response?.data?.error || err?.message || "Failed to load scoring configuration",
      );
    } finally {
      setLoading(false);
    }
  }, [sessionId, examId]);

  useEffect(() => {
    loadEvaluationContext();
  }, [loadEvaluationContext]);

  return (
    <div className="mx-auto max-w-5xl p-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Interview Evaluation</h1>
          <p className="text-xs text-slate-500">Session ID: {sessionId}</p>
        </div>
        <Link
          to={`/dashboard/interviews/${sessionId}/scores`}
          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          Panel Score Comparison
        </Link>
      </div>

      {error && (
        <div className="flex items-center justify-between rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-800">
          <span>{error}</span>
          <button
            type="button"
            onClick={loadEvaluationContext}
            className="rounded border border-amber-300 bg-white px-2.5 py-1 font-semibold"
          >
            Retry
          </button>
        </div>
      )}

      {loading ? (
        <div className="text-sm text-slate-500">Loading scorecard configuration...</div>
      ) : config ? (
        <EvaluatorScorecardForm
          sessionId={sessionId}
          config={config}
          initialScorecard={existingScorecard}
          apiClient={customFetch}
          onSaved={loadEvaluationContext}
        />
      ) : (
        <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-5 text-xs text-slate-600">
          No active scoring configuration found for this round. You can still submit qualitative
          feedback below.
        </div>
      )}

      <InterviewFeedbackForm sessionId={sessionId} />
    </div>
  );
}
