import React, { useEffect, useState } from "react";
import { FiCpu } from "react-icons/fi";
import customFetch from "../../utils/customFetch";
import AiGovernanceWidget from "../../tpo/components/AiGovernanceWidget";
import AiQualityMonitoringWidget from "../../tpo/components/AiQualityMonitoringWidget";

export default function AiGovernancePage() {
  const [providerHealth, setProviderHealth] = useState(null);

  useEffect(() => {
    customFetch
      .get("/ai/providers/health")
      .then(({ data }) => setProviderHealth(data || null))
      .catch(() => setProviderHealth(null));
  }, []);

  return (
    <div className="p-4 md:p-6 max-w-6xl mx-auto space-y-5 text-xs">
      <div>
        <h1 className="text-xl font-bold text-slate-900 flex items-center gap-2">
          <FiCpu className="text-indigo-600" /> AI Governance &amp; Quality Monitoring
        </h1>
        <p className="text-slate-500">
          Manage AI feature flags, usage limits, provider health, and automated quality benchmarks.
        </p>
      </div>

      {providerHealth && (
        <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="font-bold text-sm text-slate-900">AI Gateway Provider Health</div>
            <div className="text-slate-500">
              Primary Provider: {providerHealth.provider || "openai"} • Status:{" "}
              <span className="font-bold text-emerald-700">
                {providerHealth.configured ? "Configured" : "Not Configured"}
              </span>
            </div>
          </div>
          {providerHealth.model && (
            <span className="px-3 py-1 rounded-full bg-indigo-50 text-indigo-700 font-bold">
              Model: {providerHealth.model}
            </span>
          )}
        </div>
      )}

      <AiGovernanceWidget />
      <AiQualityMonitoringWidget />
    </div>
  );
}
