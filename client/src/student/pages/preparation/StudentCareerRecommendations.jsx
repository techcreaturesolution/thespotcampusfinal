import React, { useEffect, useState } from "react";
import { toast } from "react-toastify";
import { FiCompass, FiMap, FiRefreshCw } from "react-icons/fi";
import customFetch from "../../../utils/customFetch";

const ALIGNMENT_BADGES = {
  STRONGLY_ALIGNED: "bg-emerald-50 text-emerald-700 border-emerald-200",
  POTENTIALLY_SUITABLE: "bg-indigo-50 text-indigo-700 border-indigo-200",
  PREPARATION_NEEDED: "bg-amber-50 text-amber-700 border-amber-200",
  INSUFFICIENT_EVIDENCE: "bg-slate-100 text-slate-600 border-slate-200",
};

const StudentCareerRecommendations = () => {
  const [data, setData] = useState(null);
  const [category, setCategory] = useState("");
  const [roadmapDays, setRoadmapDays] = useState(60);
  const [roadmap, setRoadmap] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const loadRecommendations = async () => {
    setLoading(true);
    setError("");
    try {
      const qs = category ? `?category=${encodeURIComponent(category)}` : "";
      const { data: res } = await customFetch.get(`/career-assistant/recommendations${qs}`);
      setData(res || null);
    } catch (err) {
      setError(err?.response?.data?.msg || "Failed to load Career Recommendations");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadRecommendations();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [category]);

  const handleGenerateRoadmap = async (targetRole) => {
    try {
      const { data: res } = await customFetch.post("/career-assistant/roadmap", {
        target_role: targetRole,
        duration_days: Number(roadmapDays) || 60,
      });
      if (res?.plan) {
        setRoadmap(res.plan);
        toast.success(`Generated ${roadmapDays}-day roadmap for ${targetRole}`);
      }
    } catch {
      toast.error("Failed to generate career roadmap");
    }
  };

  if (loading) {
    return <div className="p-6 max-w-6xl mx-auto text-sm text-slate-500">Loading Career Recommendations...</div>;
  }

  if (error) {
    return (
      <div className="p-6 max-w-6xl mx-auto">
        <div className="p-4 rounded-2xl border border-rose-200 bg-rose-50 text-xs text-rose-700 flex items-center justify-between">
          <span>{error}</span>
          <button type="button" onClick={loadRecommendations} className="px-3 py-1.5 rounded-lg bg-rose-600 text-white font-bold">
            <FiRefreshCw /> Retry
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="p-4 md:p-6 max-w-6xl mx-auto space-y-5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-black text-slate-900 flex items-center gap-2">
            <FiCompass className="text-indigo-600" /> AI Career Recommendations
          </h1>
          <p className="text-slate-500">{data?.official_readiness_note}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select value={category} onChange={(e) => setCategory(e.target.value)} className="border border-slate-200 rounded-lg px-2.5 py-1.5 bg-white">
            <option value="">All Categories</option>
            <option value="Software & Web">Software & Web</option>
            <option value="Data & AI">Data & AI</option>
            <option value="Infrastructure">Infrastructure</option>
          </select>
          <select value={roadmapDays} onChange={(e) => setRoadmapDays(Number(e.target.value))} className="border border-slate-200 rounded-lg px-2.5 py-1.5 bg-white">
            <option value={30}>30-Day Roadmap</option>
            <option value={60}>60-Day Roadmap</option>
            <option value={90}>90-Day Roadmap</option>
            <option value={180}>6-Month Roadmap</option>
          </select>
          <button type="button" onClick={loadRecommendations} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-slate-100 text-slate-700 font-bold">
            <FiRefreshCw /> Refresh
          </button>
        </div>
      </div>

      {/* Career Paths */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {(data?.career_paths || []).map((cp) => (
          <div key={cp.code} className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="font-black text-slate-900 text-sm">{cp.title}</span>
              <span className={`px-2 py-0.5 rounded-full border font-semibold ${ALIGNMENT_BADGES[cp.alignment] || ""}`}>
                {cp.alignment} {cp.compatibility_score !== null ? `(${cp.compatibility_score}%)` : ""}
              </span>
            </div>
            <div className="text-slate-700"><strong>Why Recommended:</strong> {cp.why_recommended}</div>
            <div className="text-slate-600"><strong>What Needs Improvement:</strong> {cp.what_needs_improvement}</div>
            {cp.project_suggestion && (
              <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-100">
                <strong>Suggested Project:</strong> {cp.project_suggestion.title} ({cp.project_suggestion.difficulty}) — {cp.project_suggestion.outcome}
              </div>
            )}
            <button
              type="button"
              onClick={() => handleGenerateRoadmap(cp.title)}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-indigo-600 text-white font-bold"
            >
              <FiMap /> Generate {roadmapDays}-Day Roadmap
            </button>
          </div>
        ))}
      </div>

      {/* Generated Roadmap */}
      {roadmap && (
        <div className="bg-white rounded-2xl border border-indigo-200 p-4 space-y-2">
          <div className="font-bold text-indigo-950">{roadmap.title} ({roadmap.status})</div>
          <div className="space-y-1.5">
            {(roadmap.activities || []).map((a) => (
              <div key={a.activity_id} className="p-2.5 rounded-xl bg-slate-50 border border-slate-100">
                Day {a.day_number}: <strong>{a.title}</strong> — {a.reason}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

export default StudentCareerRecommendations;
