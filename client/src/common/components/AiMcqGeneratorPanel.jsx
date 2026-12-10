import React, { useState } from "react";
import customFetch from "../../utils/customFetch";

export default function AiMcqGeneratorPanel({ jobId, onGenerated, onManualFallback }) {
  const [status, setStatus] = useState("idle"); // idle | loading | success | failed
  const [result, setResult] = useState(null);

  async function handleGenerate() {
    setStatus("loading");
    setResult(null);
    try {
      const { data } = await customFetch.post("/exam/from-jd", { job_id: jobId });
      if (!data?.success || !Array.isArray(data?.generatedQuestions) || data.generatedQuestions.length === 0) {
        setStatus("failed");
        setResult({
          errorCode: data?.errorCode || "AI_PROVIDER_UNAVAILABLE",
          userSafeMessage: data?.userSafeMessage || "AI question generation failed. Please retry or create questions manually.",
          requestId: data?.requestId || null,
          generatedQuestions: [],
        });
        return;
      }
      setStatus("success");
      setResult(data);
      if (onGenerated) onGenerated(data);
    } catch (err) {
      const errData = err?.response?.data || {};
      setStatus("failed");
      setResult({
        errorCode: errData.errorCode || "AI_PROVIDER_UNAVAILABLE",
        userSafeMessage: errData.userSafeMessage || errData.message || "AI question generation failed. Please retry or create questions manually.",
        requestId: errData.requestId || null,
        generatedQuestions: [],
      });
    }
  }

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold text-slate-900">AI Assessment Question Generator</h3>
          <p className="text-xs text-slate-500">
            AI-generated questions remain in Draft / Pending Review until approved by a human reviewer.
          </p>
        </div>
        <button
          type="button"
          onClick={handleGenerate}
          disabled={status === "loading"}
          className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
        >
          {status === "loading" ? "Generating AI Questions..." : "Generate with AI"}
        </button>
      </div>

      {status === "failed" && result && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800 space-y-2">
          <div className="font-bold">AI Generation Failed ({result.errorCode})</div>
          <div>{result.userSafeMessage}</div>
          {result.requestId && <div className="text-[11px] text-red-600">Request ID: {result.requestId}</div>}
          <div className="flex gap-2 pt-1">
            <button
              type="button"
              onClick={handleGenerate}
              className="rounded bg-red-600 px-3 py-1 text-white font-semibold hover:bg-red-700"
            >
              Retry AI Generation
            </button>
            <button
              type="button"
              onClick={() => onManualFallback && onManualFallback()}
              className="rounded border border-slate-300 bg-white px-3 py-1 text-slate-700 font-semibold hover:bg-slate-50"
            >
              Create Questions Manually
            </button>
          </div>
        </div>
      )}

      {status === "success" && result && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800 space-y-1">
          <div className="font-bold">
            Generated {result.generatedQuestions?.length || 0} Questions (Draft — Pending Human Review)
          </div>
          <div>Provider: {result.provider} • Request ID: {result.requestId}</div>
        </div>
      )}
    </div>
  );
}
