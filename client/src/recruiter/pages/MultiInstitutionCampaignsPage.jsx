import React, { useEffect, useState } from "react";
import customFetch from "../../utils/customFetch";

export default function MultiInstitutionCampaignsPage() {
  const [campaigns, setCampaigns] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [title, setTitle] = useState("");
  const [statusMessage, setStatusMessage] = useState("");

  async function fetchCampaigns() {
    setLoading(true);
    setError("");
    try {
      const res = await customFetch.get("/multi-institution/campaigns");
      setCampaigns(res?.data?.data || []);
    } catch (err) {
      setError(err?.response?.data?.message || "Failed to load multi-institution campaigns");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    fetchCampaigns();
  }, []);

  async function handleCreateCampaign(e) {
    e.preventDefault();
    setStatusMessage("");
    try {
      await customFetch.post("/multi-institution/campaigns", { title: title.trim() });
      setTitle("");
      setStatusMessage("Multi-institution campaign draft created.");
      fetchCampaigns();
    } catch (err) {
      setStatusMessage(err?.response?.data?.message || "Failed to create campaign.");
    }
  }

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Multi-Institution Recruitment Campaigns</h1>
        <p className="text-sm text-slate-600">
          Coordinate recruitment campaigns across multiple participating institutions while respecting each institution's policies.
        </p>
      </div>

      <form onSubmit={handleCreateCampaign} className="bg-white p-4 rounded-xl border border-slate-200 flex gap-3">
        <input
          type="text"
          required
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Campaign title (e.g. Campus Hiring 2026)"
          className="flex-1 px-3 py-2 border border-slate-300 rounded-lg text-sm"
        />
        <button
          type="submit"
          className="px-4 py-2 bg-indigo-600 text-white rounded-lg text-sm font-medium hover:bg-indigo-700"
        >
          Create Campaign
        </button>
      </form>

      {statusMessage ? <div className="p-3 rounded-lg bg-indigo-50 text-indigo-800 text-sm">{statusMessage}</div> : null}

      {loading ? (
        <div className="text-sm text-slate-500">Loading campaigns...</div>
      ) : error ? (
        <div className="p-4 rounded-lg bg-red-50 text-red-700 text-sm">{error}</div>
      ) : campaigns.length === 0 ? (
        <div className="p-6 rounded-xl bg-white border border-slate-200 text-sm text-slate-600">
          No multi-institution campaigns yet.
        </div>
      ) : (
        <div className="space-y-3">
          {campaigns.map((c) => (
            <div key={c._id} className="bg-white p-4 rounded-xl border border-slate-200 flex items-center justify-between">
              <div>
                <h2 className="font-semibold text-slate-900">{c.title}</h2>
                <p className="text-xs text-slate-500">
                  Category: {c.recruitment_category} • Year: {c.academic_year}
                </p>
              </div>
              <span className="px-2.5 py-1 rounded-full text-xs font-medium bg-slate-100 text-slate-800">
                {c.status}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
