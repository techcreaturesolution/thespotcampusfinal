import React, { useEffect, useState } from "react";
import { useOutletContext } from "react-router-dom";
import { toast } from "react-toastify";
import { FiAward, FiPlus, FiRefreshCw, FiSearch } from "react-icons/fi";
import customFetch from "../../utils/customFetch";
import { normalizeRole } from "../utils/roleUtils";

const AUTHOR_ROLES = new Set([
  "Super Admin",
  "University Admin",
  "College Admin",
  "TPO / Placement Officer",
  "Recruiter / Company HR",
]);

export default function OpportunitiesMarketplacePage() {
  const outlet = useOutletContext() || {};
  const canonicalRole = normalizeRole(outlet.canonicalRole || outlet.role);
  const canAuthor = AUTHOR_ROLES.has(canonicalRole);
  const isStudent = canonicalRole === "Student";

  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [typeFilter, setTypeFilter] = useState("");
  const [search, setSearch] = useState("");
  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState({
    type: "PROJECT",
    title: "",
    organization: "",
    description: "",
    eligibility: "",
    reward_or_stipend: "",
    mode: "REMOTE",
    deadline: "",
    apply_url: "",
  });

  const loadOpportunities = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (typeFilter) params.set("type", typeFilter);
      if (search.trim()) params.set("search", search.trim());
      const { data } = await customFetch.get(`/opportunities?${params.toString()}`);
      setItems(data?.opportunities || []);
    } catch {
      toast.error("Failed to load opportunities marketplace");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadOpportunities();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [typeFilter]);

  const handleCreate = async (e) => {
    e.preventDefault();
    if (!form.title.trim() || !form.description.trim()) {
      toast.error("Title and description are required");
      return;
    }
    try {
      await customFetch.post("/opportunities", form);
      toast.success("Opportunity published");
      setShowCreate(false);
      setForm({
        type: "PROJECT",
        title: "",
        organization: "",
        description: "",
        eligibility: "",
        reward_or_stipend: "",
        mode: "REMOTE",
        deadline: "",
        apply_url: "",
      });
      loadOpportunities();
    } catch (err) {
      toast.error(err?.response?.data?.msg || "Failed to create opportunity");
    }
  };

  const handleApply = async (id) => {
    try {
      await customFetch.post(`/opportunities/${id}/apply`, {});
      toast.success("Application submitted!");
      loadOpportunities();
    } catch (err) {
      toast.error(err?.response?.data?.msg || "Failed to apply");
    }
  };

  const handleToggleStatus = async (id, status) => {
    try {
      await customFetch.patch(`/opportunities/${id}/status`, { status });
      toast.success(`Opportunity marked ${status}`);
      loadOpportunities();
    } catch (err) {
      toast.error(err?.response?.data?.msg || "Failed to update status");
    }
  };

  return (
    <div className="p-4 md:p-6 max-w-6xl mx-auto space-y-5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 flex items-center gap-2">
            <FiAward className="text-indigo-600" /> Opportunities Marketplace
          </h1>
          <p className="text-slate-500">
            Explore and apply to campus &amp; industry projects, scholarships, and competitions.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={loadOpportunities}
            className="px-3 py-1.5 rounded-xl border border-slate-300 bg-white font-bold inline-flex items-center gap-1"
          >
            <FiRefreshCw /> Refresh
          </button>
          {canAuthor && (
            <button
              type="button"
              onClick={() => setShowCreate((v) => !v)}
              className="px-3 py-1.5 rounded-xl bg-indigo-600 text-white font-bold inline-flex items-center gap-1"
            >
              <FiPlus /> Post Opportunity
            </button>
          )}
        </div>
      </div>

      {showCreate && canAuthor && (
        <form onSubmit={handleCreate} className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
          <h2 className="font-bold text-sm text-slate-900">Post New Opportunity</h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <select
              value={form.type}
              onChange={(e) => setForm((f) => ({ ...f, type: e.target.value }))}
              className="px-3 py-2 rounded-xl border border-slate-300 bg-white"
            >
              <option value="PROJECT">Project</option>
              <option value="SCHOLARSHIP">Scholarship</option>
              <option value="COMPETITION">Competition</option>
            </select>
            <input
              type="text"
              placeholder="Title *"
              value={form.title}
              onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
              className="px-3 py-2 rounded-xl border border-slate-300"
            />
            <input
              type="text"
              placeholder="Organization / Host"
              value={form.organization}
              onChange={(e) => setForm((f) => ({ ...f, organization: e.target.value }))}
              className="px-3 py-2 rounded-xl border border-slate-300"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              type="text"
              placeholder="Reward / Stipend / Prize"
              value={form.reward_or_stipend}
              onChange={(e) => setForm((f) => ({ ...f, reward_or_stipend: e.target.value }))}
              className="px-3 py-2 rounded-xl border border-slate-300"
            />
            <select
              value={form.mode}
              onChange={(e) => setForm((f) => ({ ...f, mode: e.target.value }))}
              className="px-3 py-2 rounded-xl border border-slate-300 bg-white"
            >
              <option value="REMOTE">Remote</option>
              <option value="ONSITE">Onsite</option>
              <option value="HYBRID">Hybrid</option>
            </select>
            <input
              type="date"
              value={form.deadline}
              onChange={(e) => setForm((f) => ({ ...f, deadline: e.target.value }))}
              className="px-3 py-2 rounded-xl border border-slate-300"
            />
          </div>
          <input
            type="text"
            placeholder="Eligibility Criteria"
            value={form.eligibility}
            onChange={(e) => setForm((f) => ({ ...f, eligibility: e.target.value }))}
            className="w-full px-3 py-2 rounded-xl border border-slate-300"
          />
          <textarea
            rows={3}
            placeholder="Description *"
            value={form.description}
            onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
            className="w-full px-3 py-2 rounded-xl border border-slate-300"
          />
          <button type="submit" className="px-4 py-2 rounded-xl bg-indigo-600 text-white font-bold">
            Publish Opportunity
          </button>
        </form>
      )}

      <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          {[
            { value: "", label: "All" },
            { value: "PROJECT", label: "Projects" },
            { value: "SCHOLARSHIP", label: "Scholarships" },
            { value: "COMPETITION", label: "Competitions" },
          ].map((tab) => (
            <button
              key={tab.label}
              type="button"
              onClick={() => setTypeFilter(tab.value)}
              className={`px-3 py-1.5 rounded-xl font-bold border ${
                typeFilter === tab.value
                  ? "bg-indigo-600 text-white border-indigo-600"
                  : "bg-slate-50 text-slate-700 border-slate-200"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <div className="relative">
            <FiSearch className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              placeholder="Search..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") loadOpportunities();
              }}
              className="pl-9 pr-3 py-1.5 rounded-xl border border-slate-300"
            />
          </div>
          <button
            type="button"
            onClick={loadOpportunities}
            className="px-3 py-1.5 rounded-xl bg-slate-900 text-white font-bold"
          >
            Go
          </button>
        </div>
      </div>

      {loading ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-slate-500">
          Loading opportunities...
        </div>
      ) : items.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-slate-500">
          No opportunities found.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {items.map((item) => (
            <div key={item._id} className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-50 text-indigo-700">
                    {item.type}
                  </span>
                  <h3 className="font-bold text-sm text-slate-900 mt-1">{item.title}</h3>
                  <p className="text-slate-500">
                    {item.organization || "Campus Partner"} • {item.mode}
                  </p>
                </div>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700">
                  {item.status}
                </span>
              </div>
              <p className="text-slate-600 line-clamp-3">{item.description}</p>
              <div className="flex flex-wrap gap-3 text-[11px] text-slate-500">
                {item.reward_or_stipend && <span>Reward: {item.reward_or_stipend}</span>}
                {item.deadline && <span>Deadline: {new Date(item.deadline).toLocaleDateString()}</span>}
                <span>Applicants: {item.applicants_count ?? 0}</span>
              </div>
              <div className="pt-1 flex flex-wrap gap-2">
                {isStudent && (
                  <button
                    type="button"
                    disabled={item.has_applied}
                    onClick={() => handleApply(item._id)}
                    className="px-3 py-1.5 rounded-lg bg-indigo-600 text-white font-bold disabled:bg-emerald-600"
                  >
                    {item.has_applied ? "Applied" : "Apply Now"}
                  </button>
                )}
                {canAuthor && item.status === "PUBLISHED" && (
                  <button
                    type="button"
                    onClick={() => handleToggleStatus(item._id, "CLOSED")}
                    className="px-3 py-1.5 rounded-lg border border-slate-300 font-bold text-slate-700"
                  >
                    Close
                  </button>
                )}
                {canAuthor && item.status !== "PUBLISHED" && (
                  <button
                    type="button"
                    onClick={() => handleToggleStatus(item._id, "PUBLISHED")}
                    className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-bold"
                  >
                    Publish
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
