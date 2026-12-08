import React, { useEffect, useState } from "react";
import { toast } from "react-toastify";
import { FiCheckSquare, FiPlay, FiRefreshCw } from "react-icons/fi";
import customFetch from "../../utils/customFetch";

const AiQualityMonitoringWidget = () => {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [runningBench, setRunningBench] = useState(false);

  const loadQuality = async () => {
    setLoading(true);
    try {
      const { data: res } = await customFetch.get("/ai-quality/analytics");
      setData(res || null);
    } catch {
      setData(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadQuality();
  }, []);

  const handleRunBenchmarks = async () => {
    setRunningBench(true);
    try {
      const { data: res } = await customFetch.post("/ai-quality/benchmarks/run");
      toast.success(`Benchmarks: ${res.passed_cases}/${res.total_cases} passed`);
      loadQuality();
    } catch {
      toast.error("Failed to run AI quality benchmarks");
    } finally {
      setRunningBench(false);
    }
  };

  if (loading || !data) return null;

  const ov = data.overview || {};

  return (
    <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-base font-black text-slate-900 flex items-center gap-2">
          <FiCheckSquare className="text-indigo-600" /> AI Evaluation & Quality Monitoring
        </h3>
        <div className="flex items-center gap-2">
          <button type="button" disabled={runningBench} onClick={handleRunBenchmarks} className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-indigo-600 text-white font-bold disabled:opacity-50">
            <FiPlay /> {runningBench ? "Running..." : "Run Benchmarks"}
          </button>
          <button type="button" onClick={loadQuality} className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-slate-100 text-slate-700 font-bold">
            <FiRefreshCw /> Refresh
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200">
          <div className="text-slate-500">Evaluations</div>
          <div className="text-base font-black text-slate-900">{ov.evaluations_performed ?? 0}</div>
        </div>
        <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-100">
          <div className="text-emerald-700">Passed</div>
          <div className="text-base font-black text-emerald-900">{ov.passed ?? 0}</div>
        </div>
        <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-100">
          <div className="text-rose-700">Failed</div>
          <div className="text-base font-black text-rose-900">{ov.failed ?? 0}</div>
        </div>
        <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-100">
          <div className="text-amber-700">Pending Review</div>
          <div className="text-base font-black text-amber-900">{ov.pending_human_review ?? 0}</div>
        </div>
        <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200">
          <div className="text-slate-500">Safety Flags</div>
          <div className="text-base font-black text-slate-900">{ov.safety_flags_count ?? 0}</div>
        </div>
      </div>
    </div>
  );
};

export default AiQualityMonitoringWidget;
