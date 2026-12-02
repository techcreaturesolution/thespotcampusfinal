import React, { useMemo, useState } from "react";
import { computeWeightedPreview, SCORING_OUTCOME_META } from "../../utils/interviewScoring";

export default function EvaluatorScorecardForm({
  sessionId,
  config,
  initialScorecard = null,
  onSaved,
  apiClient,
}) {
  const criteria = useMemo(() => config?.criteria || [], [config?.criteria]);
  const [entries, setEntries] = useState(() => {
    const seed = {};
    for (const item of initialScorecard?.criterion_scores || []) {
      seed[String(item.criterion_id)] = {
        score: item.score,
        raw_rating: item.raw_rating || "",
        comment: item.comment || "",
      };
    }
    return seed;
  });
  const [recommendation, setRecommendation] = useState(initialScorecard?.recommendation || "");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const preview = useMemo(
    () => computeWeightedPreview(criteria, entries, config || {}),
    [criteria, entries, config],
  );

  const ratingOptions = useMemo(() => {
    if (!config?.rating_map) return [];
    return Object.entries(config.rating_map);
  }, [config]);

  const handleEntryChange = (criterionKey, field, value) => {
    setEntries((prev) => ({
      ...prev,
      [criterionKey]: {
        ...(prev[criterionKey] || {}),
        [field]: value,
      },
    }));
  };

  const handleSave = async (submit = false) => {
    setError("");
    setMessage("");
    setSubmitting(true);
    try {
      const criterion_scores = criteria.map((criterion) => {
        const key = String(criterion._id || criterion.criterion_id || criterion.name);
        const entry = entries[key] || {};
        return {
          criterion_id: key,
          score: entry.score === "" ? undefined : entry.score,
          raw_rating: entry.raw_rating || undefined,
          comment: entry.comment || "",
        };
      });

      const payload = {
        scoring_config_id: config?._id,
        expected_version: initialScorecard?.scorecard_version,
        criterion_scores,
        recommendation,
        submit,
        idempotency_key: submit ? `${sessionId}:${Date.now()}` : undefined,
      };

      const res = await apiClient.post(
        `/api/interview-scoring/sessions/${sessionId}/scorecards`,
        payload,
      );
      setMessage(submit ? "Scorecard submitted successfully." : "Draft saved.");
      if (onSaved) onSaved(res.data?.scorecard);
    } catch (err) {
      setError(err?.response?.data?.error || err?.message || "Failed to save scorecard");
    } finally {
      setSubmitting(false);
    }
  };

  const outcomeMeta = SCORING_OUTCOME_META[preview.passingResult] || SCORING_OUTCOME_META.NOT_EVALUATED;

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
        <div>
          <h3 className="text-lg font-semibold text-slate-900">
            {config?.title || "Interview Scorecard"}
          </h3>
          <p className="text-xs text-slate-500">
            Rubric v{config?.version || 1} • Passing Threshold: {config?.passing_threshold ?? 60}%
          </p>
        </div>
        <div className="flex items-center gap-3">
          <div className="text-right">
            <div className="text-xs text-slate-500">Live Weighted Score</div>
            <div className="text-xl font-bold text-slate-900">{preview.calculatedScore}%</div>
          </div>
          <span className={`rounded-full border px-3 py-1 text-xs font-medium ${outcomeMeta.badgeClass}`}>
            {outcomeMeta.label}
          </span>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-2 text-sm text-rose-700">
          {error}
        </div>
      )}
      {message && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2 text-sm text-emerald-700">
          {message}
        </div>
      )}

      <div className="space-y-4">
        {criteria.map((criterion) => {
          const key = String(criterion._id || criterion.criterion_id || criterion.name);
          const entry = entries[key] || {};
          const minScore = criterion.min_score ?? config?.scale_min ?? 0;
          const maxScore = criterion.max_score ?? config?.scale_max ?? 10;

          return (
            <div key={key} className="rounded-lg border border-slate-200 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-medium text-slate-900">{criterion.name}</span>
                  {criterion.is_required !== false && (
                    <span className="ml-1 text-xs text-rose-600">*</span>
                  )}
                  {criterion.description && (
                    <p className="text-xs text-slate-500">{criterion.description}</p>
                  )}
                </div>
                <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">
                  Weight: {criterion.weight}%
                </span>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {config?.scale_type === "RATING" && ratingOptions.length > 0 ? (
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">
                      Rating
                    </label>
                    <select
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                      value={entry.raw_rating || ""}
                      onChange={(e) => handleEntryChange(key, "raw_rating", e.target.value)}
                    >
                      <option value="">Select rating</option>
                      {ratingOptions.map(([label, numeric]) => (
                        <option key={label} value={label}>
                          {label} ({numeric})
                        </option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">
                      Score ({minScore} – {maxScore})
                    </label>
                    <input
                      type="number"
                      min={minScore}
                      max={maxScore}
                      step="0.5"
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                      value={entry.score ?? ""}
                      onChange={(e) => handleEntryChange(key, "score", e.target.value)}
                    />
                  </div>
                )}

                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Criterion Comment
                  </label>
                  <input
                    type="text"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    placeholder="Optional evaluator note"
                    value={entry.comment || ""}
                    onChange={(e) => handleEntryChange(key, "comment", e.target.value)}
                  />
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <div>
        <label className="block text-xs font-medium text-slate-600 mb-1">
          Overall Recommendation
        </label>
        <select
          className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          value={recommendation}
          onChange={(e) => setRecommendation(e.target.value)}
        >
          <option value="">Select recommendation</option>
          <option value="STRONGLY_RECOMMEND">Strongly Recommend</option>
          <option value="RECOMMEND">Recommend</option>
          <option value="NEUTRAL">Neutral</option>
          <option value="DO_NOT_RECOMMEND">Do Not Recommend</option>
          <option value="STRONGLY_DO_NOT_RECOMMEND">Strongly Do Not Recommend</option>
        </select>
      </div>

      <div className="flex flex-wrap justify-end gap-3 pt-2">
        <button
          type="button"
          disabled={submitting}
          onClick={() => handleSave(false)}
          className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
        >
          Save Draft
        </button>
        <button
          type="button"
          disabled={submitting}
          onClick={() => handleSave(true)}
          className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
        >
          Submit Scorecard
        </button>
      </div>
    </div>
  );
}
