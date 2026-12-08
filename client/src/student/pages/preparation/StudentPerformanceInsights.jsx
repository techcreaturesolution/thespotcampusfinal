import React, { useEffect, useState } from "react";
import { FiActivity, FiRefreshCw, FiTrendingUp } from "react-icons/fi";
import customFetch from "../../../utils/customFetch";

const StudentPerformanceInsights = () => {
  const [data, setData] = useState(null);
  const [category, setCategory] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const loadInsights = async () => {
    setLoading(true);
    setError("");
    try {
      const qs = category ? `?category=${encodeURIComponent(category)}` : "";
      const { data: res } = await customFetch.get(`/readiness/insights/my${qs}`);
      setData(res || null);
    } catch (err) {
      setError(err?.response?.data?.msg || "Failed to load AI Performance Insights");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadInsights();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [category]);

  if (loading) {
    return <div className="p-6 max-w-6xl mx-auto text-sm text-slate-500">Loading AI Performance Insights...</div>;
  }

  if (error) {
    return (
      <div className="p-6 max-w-6xl mx-auto">
        <div className="p-4 rounded-2xl border border-rose-200 bg-rose-50 text-xs text-rose-700 flex items-center justify-between">
          <span>{error}</span>
          <button type="button" onClick={loadInsights} className="px-3 py-1.5 rounded-lg bg-rose-600 text-white font-bold">
            <FiRefreshCw /> Retry
          </button>
        </div>
      </div>
    );
  }

  const ov = data?.overview || {};

  return (
    <div className="p-4 md:p-6 max-w-6xl mx-auto space-y-5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-black text-slate-900 flex items-center gap-2">
            <FiActivity className="text-indigo-600" /> AI Student Performance Insights
          </h1>
          <p className="text-slate-500">{data?.note}</p>
        </div>
        <div className="flex items-center gap-2">
          <select value={category} onChange={(e) => setCategory(e.target.value)} className="border border-slate-200 rounded-lg px-2.5 py-1.5 bg-white">
            <option value="">All Categories</option>
            <option value="ACADEMIC">ACADEMIC</option>
            <option value="APTITUDE">APTITUDE</option>
            <option value="CODING">CODING</option>
            <option value="TECHNICAL">TECHNICAL</option>
            <option value="TRAINING">TRAINING</option>
            <option value="INTERVIEW">INTERVIEW</option>
          </select>
          <button type="button" onClick={loadInsights} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-slate-100 text-slate-700 font-bold">
            <FiRefreshCw /> Refresh
          </button>
        </div>
      </div>

      {/* Overview */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-bold text-slate-900 flex items-center gap-1.5">
            <FiTrendingUp className="text-indigo-600" /> Official Readiness: {ov.official_readiness_score ?? "Insufficient Data"} ({ov.readiness_level})
          </span>
          <span className="text-slate-600">
            Trend: <strong>{ov.trend_direction}</strong> · Coverage: <strong>{ov.evidence_coverage_percentage ?? 0}%</strong>
          </span>
        </div>
        {ov.ai_summary && (
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-100 text-slate-700 whitespace-pre-wrap">
            {ov.ai_summary}
          </div>
        )}
      </div>

      {/* Category Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        {(data?.categories || []).map((c) => (
          <div key={c.category} className="bg-white rounded-2xl border border-slate-200 p-4 space-y-1">
            <div className="font-bold text-slate-900">{c.title}</div>
            <div className="text-lg font-black text-indigo-800">
              {c.score !== null ? `${c.score}/100` : "Insufficient Evidence"}
            </div>
            <div className="text-slate-600">Classification: {c.classification}</div>
            <div className="text-[11px] text-slate-400">{c.source_module}</div>
          </div>
        ))}
      </div>

      {/* Detailed Insights */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2">
        <div className="font-bold text-slate-900">Actionable Performance Insights</div>
        {(data?.insights || []).map((ins, i) => (
          <div key={i} className="p-3 rounded-xl bg-slate-50 border border-slate-100 space-y-1">
            <div className="font-bold text-slate-900">
              [{ins.priority}] {ins.title} ({ins.category})
            </div>
            <div className="text-slate-700">{ins.description}</div>
            <div className="text-slate-600">Recommended Action: {ins.recommended_action}</div>
          </div>
        ))}
      </div>
    </div>
  );
};

export default StudentPerformanceInsights;
