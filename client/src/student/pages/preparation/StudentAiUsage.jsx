import React, { useEffect, useState } from "react";
import { FiRefreshCw, FiShield } from "react-icons/fi";
import customFetch from "../../../utils/customFetch";

const StudentAiUsage = () => {
  const [usage, setUsage] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const loadUsage = async () => {
    setLoading(true);
    setError("");
    try {
      const { data } = await customFetch.get("/ai-governance/usage/me");
      setUsage(data || null);
    } catch (err) {
      setError(err?.response?.data?.msg || "Failed to load AI Usage & Quotas");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadUsage();
  }, []);

  if (loading) {
    return <div className="p-6 max-w-5xl mx-auto text-sm text-slate-500">Loading AI Usage & Quotas...</div>;
  }

  if (error) {
    return (
      <div className="p-6 max-w-5xl mx-auto">
        <div className="p-4 rounded-2xl border border-rose-200 bg-rose-50 text-xs text-rose-700 flex items-center justify-between">
          <span>{error}</span>
          <button type="button" onClick={loadUsage} className="px-3 py-1.5 rounded-lg bg-rose-600 text-white font-bold">
            <FiRefreshCw /> Retry
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="p-4 md:p-6 max-w-5xl mx-auto space-y-5 text-xs">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-black text-slate-900 flex items-center gap-2">
            <FiShield className="text-indigo-600" /> My AI Usage & Quotas
          </h1>
          <p className="text-slate-500">View your daily and monthly AI request quotas and available AI Career Intelligence features.</p>
        </div>
        <button type="button" onClick={loadUsage} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-slate-100 text-slate-700 font-bold">
          <FiRefreshCw /> Refresh
        </button>
      </div>

      {usage?.maintenance_mode && (
        <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 font-semibold">
          AI services are temporarily in maintenance mode.
        </div>
      )}

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="p-3 rounded-xl bg-white border border-slate-200">
          <div className="text-slate-500">Daily Used</div>
          <div className="text-lg font-black text-slate-900">{usage?.daily_used ?? 0} / {usage?.daily_limit ?? 50}</div>
        </div>
        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-100">
          <div className="text-emerald-700">Remaining Today</div>
          <div className="text-lg font-black text-emerald-900">{usage?.remaining_daily ?? 0}</div>
        </div>
        <div className="p-3 rounded-xl bg-white border border-slate-200">
          <div className="text-slate-500">Monthly Used</div>
          <div className="text-lg font-black text-slate-900">{usage?.monthly_used ?? 0} / {usage?.monthly_limit ?? 500}</div>
        </div>
        <div className="p-3 rounded-xl bg-indigo-50 border border-indigo-100">
          <div className="text-indigo-700">Remaining This Month</div>
          <div className="text-lg font-black text-indigo-900">{usage?.remaining_monthly ?? 0}</div>
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2">
        <div className="font-bold text-slate-900">Available AI Features</div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
          {(usage?.features || []).map((f) => (
            <div key={f.feature_key} className="flex items-center justify-between p-2 rounded-lg bg-slate-50 border border-slate-100">
              <span className="font-medium text-slate-700">{f.feature_key}</span>
              <span className={`font-bold ${f.status === "ENABLED" ? "text-emerald-700" : "text-rose-700"}`}>{f.status}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

export default StudentAiUsage;
