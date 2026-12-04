import React, { useEffect, useState } from "react";
import { toast } from "react-toastify";
import customFetch from "../../../utils/customFetch";

const TABS = [
  { key: "available", label: "Available" },
  { key: "registered", label: "My Campaigns" },
  { key: "ongoing", label: "Ongoing" },
  { key: "completed", label: "Completed" },
];

export default function StudentMockCampaigns() {
  const [dashboard, setDashboard] = useState(null);
  const [activeTab, setActiveTab] = useState("available");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [selectedProgress, setSelectedProgress] = useState(null);

  async function loadDashboard() {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set("search", search.trim());
      const { data } = await customFetch.get(`/mock-campaigns/student/dashboard?${params.toString()}`);
      setDashboard(data);
    } catch (err) {
      toast.error(err?.response?.data?.msg || "Failed to load mock placement campaigns");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadDashboard();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleRegister(campaignId) {
    try {
      await customFetch.post(`/mock-campaigns/student/${campaignId}/register`);
      toast.success("Registered for mock placement campaign");
      await loadDashboard();
    } catch (err) {
      toast.error(err?.response?.data?.msg || "Registration failed");
    }
  }

  async function handleViewProgress(campaignId) {
    try {
      const { data } = await customFetch.get(`/mock-campaigns/student/${campaignId}/progress`);
      setSelectedProgress({ campaignId, ...data });
    } catch (err) {
      toast.error(err?.response?.data?.msg || "Could not load campaign progress");
    }
  }

  async function handleOfferResponse(campaignId, action) {
    try {
      await customFetch.post(`/mock-campaigns/student/${campaignId}/offer/respond`, { action });
      toast.success(`Simulated mock offer ${action.toLowerCase()}`);
      await handleViewProgress(campaignId);
      await loadDashboard();
    } catch (err) {
      toast.error(err?.response?.data?.msg || "Failed to respond to mock offer");
    }
  }

  const items = (dashboard && dashboard[activeTab]) || [];

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Mock Placement Campaigns</h1>
          <p className="text-sm text-slate-500">
            Practice simulated end-to-end campus recruitment drives without affecting official records
          </p>
        </div>
        <div className="flex items-center gap-2">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search mock campaigns..."
            className="rounded-lg border border-slate-200 px-3 py-2 text-sm"
          />
          <button
            type="button"
            onClick={loadDashboard}
            className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700"
          >
            Search
          </button>
        </div>
      </div>

      {/* Category Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
        {TABS.map((t) => {
          const count = dashboard?.[t.key]?.length ?? 0;
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => setActiveTab(t.key)}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                activeTab === t.key
                  ? "bg-indigo-600 text-white"
                  : "bg-slate-100 text-slate-700 hover:bg-slate-200"
              }`}
            >
              {t.label} ({count})
            </button>
          );
        })}
      </div>

      {loading ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          Loading mock placement campaigns...
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          No mock campaigns in this section.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {items.map((camp) => (
            <div
              key={camp._id}
              className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-xs font-semibold uppercase tracking-wide text-indigo-600">
                      {camp.mock_company_name} (Simulated)
                    </div>
                    <h3 className="text-base font-semibold text-slate-900">{camp.campaign_title}</h3>
                  </div>
                  <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">
                    {camp.status}
                  </span>
                </div>
                <p className="mt-2 text-xs text-slate-500">
                  {new Date(camp.start_date).toLocaleDateString()} –{" "}
                  {new Date(camp.end_date).toLocaleDateString()}
                </p>
                {camp.registration_status && (
                  <p className="mt-1 text-xs text-emerald-700">
                    Registration: {camp.registration_status} | Stage #{camp.current_stage_sequence || 1} (
                    {camp.overall_status || "IN_PROGRESS"})
                  </p>
                )}
              </div>

              <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
                {!camp.is_registered ? (
                  <button
                    type="button"
                    onClick={() => handleRegister(camp._id)}
                    className="rounded-lg bg-indigo-600 px-4 py-1.5 text-xs font-medium text-white hover:bg-indigo-700"
                  >
                    Register
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => handleViewProgress(camp._id)}
                    className="rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-medium text-indigo-700 hover:bg-indigo-100"
                  >
                    View Recruitment Journey
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {selectedProgress && (
        <div className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-base font-semibold text-slate-900">
              Mock Recruitment Progress — {selectedProgress.progress?.overall_status || "IN_PROGRESS"}
            </h2>
            <button
              type="button"
              onClick={() => setSelectedProgress(null)}
              className="text-xs text-slate-500 hover:text-slate-700"
            >
              Close
            </button>
          </div>
          {selectedProgress.stages?.length > 0 && (
            <div className="mb-3 flex flex-wrap gap-2">
              {selectedProgress.stages.map((st) => (
                <span
                  key={st._id}
                  className="rounded-lg border border-slate-200 bg-white px-3 py-1 text-xs"
                >
                  #{st.stage_sequence} {st.stage_name}
                </span>
              ))}
            </div>
          )}
          {selectedProgress.mock_offer && (
            <div className="rounded-lg border border-emerald-200 bg-white p-4 text-xs">
              <div className="font-semibold text-emerald-800">
                Simulated Mock Offer — {selectedProgress.mock_offer.mock_company_name} (
                {selectedProgress.mock_offer.job_role})
              </div>
              <p className="mt-1 text-slate-600">
                Simulated Package: {selectedProgress.mock_offer.simulated_package_lpa} LPA | Status:{" "}
                {selectedProgress.mock_offer.status}
              </p>
              {selectedProgress.mock_offer.status === "ISSUED" && (
                <div className="mt-2 flex gap-2">
                  <button
                    type="button"
                    onClick={() => handleOfferResponse(selectedProgress.campaignId, "ACCEPTED")}
                    className="rounded bg-emerald-600 px-3 py-1 text-white"
                  >
                    Accept Mock Offer
                  </button>
                  <button
                    type="button"
                    onClick={() => handleOfferResponse(selectedProgress.campaignId, "REJECTED")}
                    className="rounded bg-rose-600 px-3 py-1 text-white"
                  >
                    Reject Mock Offer
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
