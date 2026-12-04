import React, { useEffect, useState } from "react";
import customFetch from "../../utils/customFetch";

export default function MockCampaignManager() {
  const [campaigns, setCampaigns] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [selectedCampaign, setSelectedCampaign] = useState(null);
  const [analytics, setAnalytics] = useState(null);

  // Create form
  const [campaignTitle, setCampaignTitle] = useState("");
  const [campaignCode, setCampaignCode] = useState("");
  const [mockCompanyName, setMockCompanyName] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [maxCapacity, setMaxCapacity] = useState("");

  // Stage & Mock Offer quick forms
  const [offerStudentId, setOfferStudentId] = useState("");
  const [offerRole, setOfferRole] = useState("");
  const [offerPackage, setOfferPackage] = useState(6);

  async function loadCampaigns() {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams();
      if (statusFilter) params.set("status", statusFilter);
      if (search.trim()) params.set("search", search.trim());
      const { data } = await customFetch.get(`/mock-campaigns?${params.toString()}`);
      setCampaigns(data.campaigns || []);
    } catch (err) {
      setError(err?.response?.data?.msg || "Failed to load mock placement campaigns");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadCampaigns();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statusFilter]);

  async function handleCreate(e) {
    e.preventDefault();
    setError("");
    try {
      await customFetch.post("/mock-campaigns", {
        campaign_title: campaignTitle,
        campaign_code: campaignCode,
        mock_company_name: mockCompanyName,
        start_date: startDate,
        end_date: endDate,
        max_capacity: maxCapacity ? Number(maxCapacity) : null,
      });
      setCampaignTitle("");
      setCampaignCode("");
      setMockCompanyName("");
      await loadCampaigns();
    } catch (err) {
      setError(err?.response?.data?.msg || "Failed to create mock campaign");
    }
  }

  async function handleAction(campaignId, action) {
    setError("");
    try {
      await customFetch.post(`/mock-campaigns/${campaignId}/${action}`);
      await loadCampaigns();
    } catch (err) {
      setError(err?.response?.data?.msg || `Failed to ${action} campaign`);
    }
  }

  async function handleInspect(campaign) {
    setSelectedCampaign(campaign);
    try {
      const { data } = await customFetch.get(`/mock-campaigns/${campaign._id}/analytics`);
      setAnalytics(data.analytics || null);
    } catch (err) {
      setError(err?.response?.data?.msg || "Failed to load campaign analytics");
    }
  }

  async function handleIssueMockOffer(e) {
    e.preventDefault();
    if (!selectedCampaign) return;
    setError("");
    try {
      await customFetch.post(`/mock-campaigns/${selectedCampaign._id}/offers`, {
        student_id: offerStudentId,
        job_role: offerRole,
        simulated_package_lpa: Number(offerPackage),
      });
      setOfferStudentId("");
      setOfferRole("");
      await handleInspect(selectedCampaign);
    } catch (err) {
      setError(err?.response?.data?.msg || "Failed to issue simulated mock offer");
    }
  }

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">Mock Placement Campaigns</h2>
          <p className="text-xs text-slate-500">
            Simulated end-to-end recruitment drives isolated from official placement records
          </p>
        </div>
        <span className="rounded-full bg-amber-50 px-3 py-1 text-[11px] font-medium text-amber-800">
          Simulated Practice Only
        </span>
      </div>

      {error && (
        <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
          {error}
        </div>
      )}

      {/* Create Form */}
      <form
        onSubmit={handleCreate}
        className="mb-6 grid grid-cols-1 gap-3 rounded-lg border border-slate-100 bg-slate-50 p-4 md:grid-cols-3"
      >
        <input
          type="text"
          required
          placeholder="Campaign Title"
          value={campaignTitle}
          onChange={(e) => setCampaignTitle(e.target.value)}
          className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs"
        />
        <input
          type="text"
          required
          placeholder="Campaign Code (e.g. MOCK_TCS_26)"
          value={campaignCode}
          onChange={(e) => setCampaignCode(e.target.value)}
          className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs"
        />
        <input
          type="text"
          required
          placeholder="Mock Company Name"
          value={mockCompanyName}
          onChange={(e) => setMockCompanyName(e.target.value)}
          className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs"
        />
        <input
          type="datetime-local"
          required
          value={startDate}
          onChange={(e) => setStartDate(e.target.value)}
          className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs"
        />
        <input
          type="datetime-local"
          required
          value={endDate}
          onChange={(e) => setEndDate(e.target.value)}
          className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs"
        />
        <input
          type="number"
          min={1}
          placeholder="Max Capacity (optional)"
          value={maxCapacity}
          onChange={(e) => setMaxCapacity(e.target.value)}
          className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs"
        />
        <div className="md:col-span-3">
          <button
            type="submit"
            className="rounded-md bg-indigo-600 px-4 py-1.5 text-xs font-medium text-white hover:bg-indigo-700"
          >
            Create Mock Campaign
          </button>
        </div>
      </form>

      {/* Filters */}
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <input
          type="text"
          placeholder="Search campaigns..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="rounded-md border border-slate-200 px-3 py-1.5 text-xs"
        />
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-md border border-slate-200 px-3 py-1.5 text-xs"
        >
          <option value="">All Statuses</option>
          <option value="DRAFT">Draft</option>
          <option value="REGISTRATION_OPEN">Registration Open</option>
          <option value="ONGOING">Ongoing</option>
          <option value="COMPLETED">Completed</option>
          <option value="CANCELLED">Cancelled</option>
          <option value="ARCHIVED">Archived</option>
        </select>
        <button
          type="button"
          onClick={loadCampaigns}
          className="rounded-md border border-slate-200 px-3 py-1.5 text-xs text-slate-700 hover:bg-slate-50"
        >
          Refresh
        </button>
      </div>

      {loading ? (
        <p className="text-xs text-slate-500">Loading mock placement campaigns...</p>
      ) : campaigns.length === 0 ? (
        <p className="text-xs text-slate-500">No mock placement campaigns created yet.</p>
      ) : (
        <div className="space-y-3">
          {campaigns.map((camp) => (
            <div
              key={camp._id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 p-3"
            >
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-sm font-semibold text-slate-900">
                    {camp.campaign_title}
                  </span>
                  <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                    {camp.status}
                  </span>
                </div>
                <p className="mt-1 text-xs text-slate-500">
                  Company: {camp.mock_company_name} | Code: {camp.campaign_code} |{" "}
                  {new Date(camp.start_date).toLocaleDateString()} –{" "}
                  {new Date(camp.end_date).toLocaleDateString()}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {camp.status === "DRAFT" && (
                  <button
                    type="button"
                    onClick={() => handleAction(camp._id, "publish")}
                    className="rounded bg-emerald-600 px-2.5 py-1 text-xs text-white hover:bg-emerald-700"
                  >
                    Publish
                  </button>
                )}
                {camp.status !== "CANCELLED" && camp.status !== "ARCHIVED" && (
                  <button
                    type="button"
                    onClick={() => handleAction(camp._id, "cancel")}
                    className="rounded bg-rose-600 px-2.5 py-1 text-xs text-white hover:bg-rose-700"
                  >
                    Cancel
                  </button>
                )}
                {camp.status !== "ARCHIVED" && (
                  <button
                    type="button"
                    onClick={() => handleAction(camp._id, "archive")}
                    className="rounded border border-slate-200 px-2.5 py-1 text-xs text-slate-700 hover:bg-slate-50"
                  >
                    Archive
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => handleInspect(camp)}
                  className="rounded border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-xs text-indigo-700 hover:bg-indigo-100"
                >
                  Analytics / Mock Offer
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {selectedCampaign && (
        <div className="mt-5 rounded-lg border border-indigo-100 bg-indigo-50/40 p-4">
          <div className="mb-2 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900">
              {selectedCampaign.campaign_title} — Campaign Analytics & Simulated Offers
            </h3>
            <button
              type="button"
              onClick={() => {
                setSelectedCampaign(null);
                setAnalytics(null);
              }}
              className="text-xs text-slate-500 hover:text-slate-700"
            >
              Close
            </button>
          </div>
          {analytics && (
            <div className="mb-3 grid grid-cols-2 gap-2 text-xs md:grid-cols-5">
              <div className="rounded bg-white p-2">
                <div className="text-slate-500">Registered</div>
                <div className="font-semibold">{analytics.total_registered}</div>
              </div>
              <div className="rounded bg-white p-2">
                <div className="text-slate-500">Waitlisted</div>
                <div className="font-semibold">{analytics.waitlisted_count}</div>
              </div>
              <div className="rounded bg-white p-2">
                <div className="text-slate-500">Mock Selected</div>
                <div className="font-semibold">{analytics.mock_selected_count}</div>
              </div>
              <div className="rounded bg-white p-2">
                <div className="text-slate-500">Offers Issued</div>
                <div className="font-semibold">{analytics.mock_offers_issued}</div>
              </div>
              <div className="rounded bg-white p-2">
                <div className="text-slate-500">Selection Ratio</div>
                <div className="font-semibold">{analytics.selection_ratio_percentage}%</div>
              </div>
            </div>
          )}
          <form onSubmit={handleIssueMockOffer} className="flex flex-wrap gap-2">
            <input
              type="text"
              required
              placeholder="Student ID"
              value={offerStudentId}
              onChange={(e) => setOfferStudentId(e.target.value)}
              className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs"
            />
            <input
              type="text"
              required
              placeholder="Job Role"
              value={offerRole}
              onChange={(e) => setOfferRole(e.target.value)}
              className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs"
            />
            <input
              type="number"
              min={0}
              step="0.1"
              value={offerPackage}
              onChange={(e) => setOfferPackage(e.target.value)}
              placeholder="Simulated LPA"
              className="w-28 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs"
            />
            <button
              type="submit"
              className="rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-700"
            >
              Issue Simulated Offer
            </button>
          </form>
        </div>
      )}
    </section>
  );
}
