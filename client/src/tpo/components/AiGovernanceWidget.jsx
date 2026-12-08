import React, { useEffect, useState } from "react";
import { toast } from "react-toastify";
import { FiRefreshCw, FiShield } from "react-icons/fi";
import customFetch from "../../utils/customFetch";

const AiGovernanceWidget = () => {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);

  const loadGovernance = async () => {
    setLoading(true);
    try {
      const { data: res } = await customFetch.get("/ai-governance/analytics");
      setData(res || null);
    } catch {
      setData(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadGovernance();
  }, []);

  const handleToggleFeature = async (featureKey, currentStatus) => {
    const nextStatus = currentStatus === "ENABLED" ? "DISABLED" : "ENABLED";
    try {
      const updatedFeatures = {
        ...(data?.policy?.features || {}),
        [featureKey]: {
          ...(data?.policy?.features?.[featureKey] || {}),
          status: nextStatus,
        },
      };
      await customFetch.put("/ai-governance/policies", { features: updatedFeatures });
      toast.success(`${featureKey} set to ${nextStatus}`);
      loadGovernance();
    } catch {
      toast.error("Failed to update AI governance policy");
    }
  };

  if (loading || !data) return null;

  const ov = data.overview || {};

  return (
    <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3 text-xs">
      <div className="flex items-center justify-between">
        <h3 className="text-base font-black text-slate-900 flex items-center gap-2">
          <FiShield className="text-indigo-600" /> AI Governance & Cost Monitoring
        </h3>
        <button type="button" onClick={loadGovernance} className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-slate-100 text-slate-700 font-bold">
          <FiRefreshCw /> Refresh
        </button>
      </div>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200">
          <div className="text-slate-500">Total Requests</div>
          <div className="text-base font-black text-slate-900">{ov.total_requests ?? 0}</div>
        </div>
        <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-100">
          <div className="text-emerald-700">Successful</div>
          <div className="text-base font-black text-emerald-900">{ov.success_requests ?? 0}</div>
        </div>
        <div className="p-2.5 rounded-xl bg-indigo-50 border border-indigo-100">
          <div className="text-indigo-700">Tokens</div>
          <div className="text-base font-black text-indigo-900">{ov.total_tokens ?? 0}</div>
        </div>
        <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-100">
          <div className="text-amber-700">Est. Cost (USD)</div>
          <div className="text-base font-black text-amber-900">${ov.estimated_cost_usd ?? 0}</div>
        </div>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
        {Object.entries(data.policy?.features || {}).map(([key, cfg]) => (
          <div key={key} className="flex items-center justify-between p-2 rounded-lg bg-slate-50 border border-slate-100">
            <span className="truncate font-medium text-slate-700">{key}</span>
            <button
              type="button"
              onClick={() => handleToggleFeature(key, cfg.status)}
              className={`px-2 py-0.5 rounded font-bold ${cfg.status === "ENABLED" ? "bg-emerald-600 text-white" : "bg-rose-600 text-white"}`}
            >
              {cfg.status}
            </button>
          </div>
        ))}
      </div>
    </div>
  );
};

export default AiGovernanceWidget;
