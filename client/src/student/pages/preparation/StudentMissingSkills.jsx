import React, { useEffect, useState } from "react";
import { FiAlertTriangle, FiRefreshCw, FiTarget } from "react-icons/fi";
import customFetch from "../../../utils/customFetch";

const STATUS_BADGES = {
  MET: "bg-emerald-50 text-emerald-700 border-emerald-200",
  PARTIALLY_MET: "bg-amber-50 text-amber-700 border-amber-200",
  MISSING: "bg-rose-50 text-rose-700 border-rose-200",
  UNVERIFIED: "bg-slate-100 text-slate-700 border-slate-200",
  INSUFFICIENT_EVIDENCE: "bg-slate-50 text-slate-500 border-slate-200",
};

const StudentMissingSkills = () => {
  const [data, setData] = useState(null);
  const [roleCode, setRoleCode] = useState("");
  const [severity, setSeverity] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const loadMissingSkills = async () => {
    setLoading(true);
    setError("");
    try {
      const qs = new URLSearchParams();
      if (roleCode) qs.set("target_profile_code", roleCode);
      if (severity) qs.set("severity", severity);
      const { data: res } = await customFetch.get(`/readiness/skill-gap/missing?${qs.toString()}`);
      setData(res || null);
    } catch (err) {
      setError(err?.response?.data?.msg || "Failed to load Missing Skills Detection");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadMissingSkills();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roleCode, severity]);

  if (loading) {
    return <div className="p-6 max-w-6xl mx-auto text-sm text-slate-500">Loading Missing Skills Detection...</div>;
  }

  if (error) {
    return (
      <div className="p-6 max-w-6xl mx-auto">
        <div className="p-4 rounded-2xl border border-rose-200 bg-rose-50 text-xs text-rose-700 flex items-center justify-between">
          <span>{error}</span>
          <button type="button" onClick={loadMissingSkills} className="px-3 py-1.5 rounded-lg bg-rose-600 text-white font-bold">
            <FiRefreshCw /> Retry
          </button>
        </div>
      </div>
    );
  }

  const sm = data?.summary || {};

  return (
    <div className="p-4 md:p-6 max-w-6xl mx-auto space-y-5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-black text-slate-900 flex items-center gap-2">
            <FiTarget className="text-indigo-600" /> Missing Skills Detection
          </h1>
          <p className="text-slate-500">
            Compares job & career-role requirements against verified Step 11/12/13 evidence and S14-02 resume skills.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={roleCode}
            onChange={(e) => setRoleCode(e.target.value)}
            className="border border-slate-200 rounded-lg px-2.5 py-1.5 bg-white"
          >
            <option value="">Default Career Role</option>
            {(data?.available_roles || []).map((r) => (
              <option key={r.code} value={r.code}>
                {r.name || r.code}
              </option>
            ))}
          </select>
          <select
            value={severity}
            onChange={(e) => setSeverity(e.target.value)}
            className="border border-slate-200 rounded-lg px-2.5 py-1.5 bg-white"
          >
            <option value="">All Severities</option>
            <option value="CRITICAL">CRITICAL</option>
            <option value="HIGH">HIGH</option>
            <option value="MEDIUM">MEDIUM</option>
            <option value="LOW">LOW</option>
          </select>
          <button
            type="button"
            onClick={loadMissingSkills}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-slate-100 text-slate-700 font-bold"
          >
            <FiRefreshCw /> Refresh
          </button>
        </div>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        <div className="p-3 rounded-xl bg-white border border-slate-200">
          <div className="text-slate-500">Target</div>
          <div className="font-bold text-slate-900">{data?.source_title}</div>
        </div>
        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-100">
          <div className="text-emerald-700">Met</div>
          <div className="text-lg font-black text-emerald-900">{sm.met_count ?? 0}</div>
        </div>
        <div className="p-3 rounded-xl bg-amber-50 border border-amber-100">
          <div className="text-amber-700">Partially Met</div>
          <div className="text-lg font-black text-amber-900">{sm.partially_met_count ?? 0}</div>
        </div>
        <div className="p-3 rounded-xl bg-rose-50 border border-rose-100">
          <div className="text-rose-700">Missing</div>
          <div className="text-lg font-black text-rose-900">{sm.missing_count ?? 0}</div>
        </div>
        <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
          <div className="text-slate-600">Unverified</div>
          <div className="text-lg font-black text-slate-900">{sm.unverified_count ?? 0}</div>
        </div>
      </div>

      {/* Skills Table */}
      <div className="overflow-x-auto bg-white border border-slate-200 rounded-2xl">
        <table className="min-w-full text-xs">
          <thead className="bg-slate-50 text-slate-600">
            <tr>
              <th className="text-left px-3 py-2">Skill</th>
              <th className="text-left px-3 py-2">Type</th>
              <th className="text-left px-3 py-2">Required</th>
              <th className="text-left px-3 py-2">Current</th>
              <th className="text-left px-3 py-2">Status</th>
              <th className="text-left px-3 py-2">Severity</th>
              <th className="text-left px-3 py-2">Evidence Source</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {(data?.skills || []).map((sk) => (
              <tr key={sk.skill_name}>
                <td className="px-3 py-2 font-semibold text-slate-900">{sk.skill_name}</td>
                <td className="px-3 py-2">{sk.mandatory ? "Mandatory" : "Preferred"}</td>
                <td className="px-3 py-2">{sk.required_proficiency}</td>
                <td className="px-3 py-2">{sk.current_proficiency ?? "—"}</td>
                <td className="px-3 py-2">
                  <span className={`px-2 py-0.5 rounded-full border font-semibold ${STATUS_BADGES[sk.status] || ""}`}>
                    {sk.status}
                  </span>
                </td>
                <td className="px-3 py-2 font-bold">{sk.severity}</td>
                <td className="px-3 py-2 text-slate-600">{sk.evidence_source}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Recommendations */}
      {(data?.recommendations || []).length > 0 && (
        <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2">
          <div className="font-bold text-slate-900 flex items-center gap-1.5">
            <FiAlertTriangle className="text-amber-600" /> Recommended Improvement Actions (S13-09)
          </div>
          <div className="space-y-1.5">
            {data.recommendations.map((r, i) => (
              <div key={r._id || i} className="p-2.5 rounded-xl bg-slate-50 border border-slate-100">
                <span className="font-bold text-indigo-800">[{r.priority}]</span> {r.title}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

export default StudentMissingSkills;
