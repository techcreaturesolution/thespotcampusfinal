import React, { useEffect, useState } from "react";
import customFetch from "../../utils/customFetch";

export default function RecruiterPortalPage() {
  const [dashboard, setDashboard] = useState(null);
  const [team, setTeam] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    async function load() {
      setLoading(true);
      setError("");
      try {
        const [dashRes, teamRes] = await Promise.all([
          customFetch.get("/recruiter/dashboard"),
          customFetch.get("/recruiter/team"),
        ]);
        setDashboard(dashRes?.data?.data || null);
        setTeam(teamRes?.data?.data || []);
      } catch (err) {
        setError(err?.response?.data?.message || "Failed to load recruiter portal");
      } finally {
        setLoading(false);
      }
    }
    load();
  }, []);

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Advanced Recruiter Portal</h1>
        <p className="text-sm text-slate-600">
          Manage your company recruitment team, job publication requests, placement drives, candidate pipeline, and analytics.
        </p>
      </div>

      {loading ? (
        <div className="text-sm text-slate-500">Loading recruiter portal...</div>
      ) : error ? (
        <div className="p-4 rounded-lg bg-red-50 text-red-700 text-sm">{error}</div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="bg-white p-5 rounded-xl border border-slate-200">
            <div className="text-xs text-slate-500 uppercase">Active Team Members</div>
            <div className="text-2xl font-bold text-slate-900 mt-1">{dashboard?.teamCount ?? team.length}</div>
          </div>
          <div className="bg-white p-5 rounded-xl border border-slate-200">
            <div className="text-xs text-slate-500 uppercase">Recent Activity Logs</div>
            <div className="text-2xl font-bold text-slate-900 mt-1">{dashboard?.recentActivity?.length ?? 0}</div>
          </div>
          <div className="bg-white p-5 rounded-xl border border-slate-200">
            <div className="text-xs text-slate-500 uppercase">Governance</div>
            <div className="text-sm text-slate-700 mt-1">Company-scoped & TPO-governed</div>
          </div>
        </div>
      )}
    </div>
  );
}
