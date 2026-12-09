import React, { useEffect, useState } from "react";
import customFetch from "../../utils/customFetch";

export default function PlacementPolicyPage() {
  const [policies, setPolicies] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [name, setName] = useState("");
  const [academicYear, setAcademicYear] = useState("2026-27");
  const [scope, setScope] = useState("INSTITUTION");
  const [minCgpa, setMinCgpa] = useState("6.5");
  const [maxBacklogs, setMaxBacklogs] = useState("0");
  const [statusMessage, setStatusMessage] = useState("");

  async function fetchPolicies() {
    setLoading(true);
    setError("");
    try {
      const res = await customFetch.get("/placement-policies");
      setPolicies(res?.data?.data || []);
    } catch (err) {
      setError(err?.response?.data?.message || "Failed to load placement policies");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    fetchPolicies();
  }, []);

  async function handleCreatePolicy(e) {
    e.preventDefault();
    setStatusMessage("");
    try {
      await customFetch.post("/placement-policies", {
        name: name.trim(),
        academic_year: academicYear.trim(),
        applicability_scope: scope,
        effective_from: new Date().toISOString(),
        eligibility_rules: {
          combinator: "AND",
          min_cgpa: minCgpa ? Number(minCgpa) : null,
          max_active_backlogs: maxBacklogs ? Number(maxBacklogs) : null,
        },
      });
      setName("");
      setStatusMessage("Draft placement policy created.");
      fetchPolicies();
    } catch (err) {
      setStatusMessage(err?.response?.data?.message || "Failed to create policy.");
    }
  }

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Placement Policy Configuration</h1>
        <p className="text-sm text-slate-600">
          Configure institution-specific eligibility rules, restrictions, approval workflows, and policy versions.
        </p>
      </div>

      <form onSubmit={handleCreatePolicy} className="bg-white p-4 rounded-xl border border-slate-200 grid grid-cols-1 md:grid-cols-5 gap-3">
        <input
          type="text"
          required
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Policy name"
          className="px-3 py-2 border border-slate-300 rounded-lg text-sm"
        />
        <input
          type="text"
          value={academicYear}
          onChange={(e) => setAcademicYear(e.target.value)}
          placeholder="Academic year"
          className="px-3 py-2 border border-slate-300 rounded-lg text-sm"
        />
        <select
          value={scope}
          onChange={(e) => setScope(e.target.value)}
          className="px-3 py-2 border border-slate-300 rounded-lg text-sm"
        >
          <option value="INSTITUTION">Institution-wide</option>
          <option value="PROGRAM">Program-wise</option>
          <option value="BRANCH">Branch-wise</option>
          <option value="BATCH">Batch-wise</option>
          <option value="DRIVE_SPECIFIC">Drive-specific</option>
        </select>
        <input
          type="number"
          step="0.1"
          value={minCgpa}
          onChange={(e) => setMinCgpa(e.target.value)}
          placeholder="Min CGPA"
          className="px-3 py-2 border border-slate-300 rounded-lg text-sm"
        />
        <button
          type="submit"
          className="px-4 py-2 bg-indigo-600 text-white rounded-lg text-sm font-medium hover:bg-indigo-700"
        >
          Create Draft Policy
        </button>
      </form>

      {statusMessage ? <div className="p-3 rounded-lg bg-indigo-50 text-indigo-800 text-sm">{statusMessage}</div> : null}

      {loading ? (
        <div className="text-sm text-slate-500">Loading placement policies...</div>
      ) : error ? (
        <div className="p-4 rounded-lg bg-red-50 text-red-700 text-sm">{error}</div>
      ) : policies.length === 0 ? (
        <div className="p-6 rounded-xl bg-white border border-slate-200 text-sm text-slate-600">
          No placement policies configured yet.
        </div>
      ) : (
        <div className="space-y-3">
          {policies.map((p) => (
            <div key={p._id} className="bg-white p-4 rounded-xl border border-slate-200 flex items-center justify-between">
              <div>
                <h2 className="font-semibold text-slate-900">{p.name}</h2>
                <p className="text-xs text-slate-500">
                  Scope: {p.applicability_scope} • Year: {p.academic_year} • Version: v{p.current_version || 1}
                </p>
              </div>
              <span className="px-2.5 py-1 rounded-full text-xs font-medium bg-slate-100 text-slate-800">
                {p.status}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
