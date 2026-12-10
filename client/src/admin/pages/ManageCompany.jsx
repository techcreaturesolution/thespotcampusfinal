import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useOutletContext } from "react-router-dom";
import { toast } from "react-toastify";
import {
  FiCheck,
  FiX,
  FiBriefcase,
  FiPlus,
  FiEye,
  FiEdit2,
  FiUsers,
  FiShield,
  FiClock,
  FiBell,
  FiAward,
  FiSearch,
  FiArchive,
  FiPauseCircle,
  FiPlayCircle,
  FiRotateCcw,
  FiSliders,
  FiAlertCircle,
  FiFilter,
} from "react-icons/fi";
import customFetch from "../../utils/customFetch";
import { normalizeRole } from "../../common/utils/roleUtils";
import Loading from "../../common/components/Loading";
import PageHeader from "../../common/components/PageHeader";
import IconButton from "../../common/components/IconButton";
import CompanyMasterModal from "../../common/components/CompanyMasterModal";
import CompanyContactsSection from "../../common/components/CompanyContactsSection";
import CompanyRecruitersSection from "../../common/components/CompanyRecruitersSection";
import CompanyActivityTimeline from "../../common/components/CompanyActivityTimeline";
import CompanyRemindersSection from "../../common/components/CompanyRemindersSection";
import CompanyHiringHistorySection from "../../common/components/CompanyHiringHistorySection";
import CompanyLifecycleModal from "../../common/components/CompanyLifecycleModal";
import {
  COMPANY_LIFECYCLE_STATUSES,
  COMPANY_SEARCH_SORT_OPTIONS,
  COMPANY_TYPE_OPTIONS,
  DEFAULT_COMPANY_SEARCH_FILTERS,
  buildCompanyFilterChips,
  buildCompanySearchQueryParams,
} from "../../utils/companyValidation";

const getVerificationText = (status) => {
  if (status === "0" || !status) return "Pending";
  if (status === "1") return "Approved";
  return status;
};

const verificationBadge = (status) => {
  const text = getVerificationText(status);
  if (text === "Approved") {
    return "inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-emerald-100 text-emerald-800";
  }
  if (text === "Rejected") {
    return "inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-rose-100 text-rose-800";
  }
  return "inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-amber-100 text-amber-800";
};

const lifecycleBadge = (status) => {
  const value = status || "Active";
  if (value === "Active") {
    return "inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-indigo-50 text-[#3730a3] border border-indigo-200";
  }
  if (value === "Inactive") {
    return "inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-100 text-slate-700 border border-slate-200";
  }
  if (value === "Suspended") {
    return "inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-50 text-amber-800 border border-amber-200";
  }
  return "inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-rose-50 text-rose-700 border border-rose-200";
};

const readInitialFiltersFromUrl = () => {
  try {
    const sp = new URLSearchParams(window.location.search);
    return {
      search: sp.get("search") || "",
      company_type: sp.get("company_type") || "",
      lifecycle_status: sp.get("lifecycle_status") || "",
      company_verified: sp.get("company_verified") || "",
      industry: sp.get("industry") || "",
      location: sp.get("location") || "",
      created_from: sp.get("created_from") || "",
      created_to: sp.get("created_to") || "",
      has_recruiter: sp.get("has_recruiter") || "",
      has_hiring_history: sp.get("has_hiring_history") || "",
      followup_status: sp.get("followup_status") || "",
      sort: sp.get("sort") || "newest",
      include_archived: sp.get("include_archived") === "true",
    };
  } catch {
    return { ...DEFAULT_COMPANY_SEARCH_FILTERS };
  }
};

const ManageCompany = () => {
  const outlet = useOutletContext() || {};
  const isAdmin = !outlet.role || normalizeRole(outlet.canonicalRole || outlet.role) === "Super Admin";
  const initialFilters = useMemo(() => readInitialFiltersFromUrl(), []);
  const [companies, setCompanies] = useState([]);
  const [facets, setFacets] = useState(null);
  const [pagination, setPagination] = useState({ page: 1, limit: 10, total: 0, total_pages: 1 });
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState("");

  const [searchInput, setSearchInput] = useState(initialFilters.search);
  const [filters, setFilters] = useState(initialFilters);
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(false);

  const latestReqSeqRef = useRef(0);
  const abortControllerRef = useRef(null);

  const [modalState, setModalState] = useState({
    isOpen: false,
    mode: "view",
    company: null,
  });
  const [contactsCompany, setContactsCompany] = useState(null);
  const [recruitersCompany, setRecruitersCompany] = useState(null);
  const [activityCompany, setActivityCompany] = useState(null);
  const [remindersCompany, setRemindersCompany] = useState(null);
  const [hiringHistoryCompany, setHiringHistoryCompany] = useState(null);
  const [lifecycleModal, setLifecycleModal] = useState({ company: null, initialAction: null });

  // Debounce search text cleanly (300ms)
  useEffect(() => {
    const timer = setTimeout(() => {
      setFilters((prev) =>
        prev.search === searchInput ? prev : { ...prev, search: searchInput },
      );
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const fetchCompanies = useCallback(
    async (targetPage = 1) => {
      const seq = ++latestReqSeqRef.current;
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
      const controller = new AbortController();
      abortControllerRef.current = controller;

      setLoading(true);
      setErrorMsg("");
      try {
        const params = buildCompanySearchQueryParams(filters, targetPage, 10);
        try {
          const urlParams = new URLSearchParams(params);
          urlParams.delete("include_facets");
          if (targetPage === 1) urlParams.delete("page");
          urlParams.delete("limit");
          const nextQs = urlParams.toString();
          const nextUrl = nextQs ? `${window.location.pathname}?${nextQs}` : window.location.pathname;
          window.history.replaceState(null, "", nextUrl);
        } catch {
          // Safe fallback in test runtimes without History API
        }

        const { data } = await customFetch.get(`/companies?${params.toString()}`, {
          signal: controller.signal,
        });
        if (seq !== latestReqSeqRef.current) return;
        setCompanies(data.companies || []);
        setFacets(data.facets || null);
        setPagination(
          data.pagination || { page: targetPage, limit: 10, total: 0, total_pages: 1 },
        );
      } catch (error) {
        if (error?.name === "CanceledError" || error?.code === "ERR_CANCELED") return;
        if (seq !== latestReqSeqRef.current) return;
        setCompanies([]);
        setErrorMsg(error?.response?.data?.msg || "Failed to load canonical companies");
      } finally {
        if (seq === latestReqSeqRef.current) {
          setLoading(false);
        }
      }
    },
    [filters],
  );

  useEffect(() => {
    fetchCompanies(1);
    return () => {
      if (abortControllerRef.current) abortControllerRef.current.abort();
    };
  }, [fetchCompanies]);

  const activeChips = useMemo(() => buildCompanyFilterChips(filters), [filters]);

  const clearAllFilters = () => {
    setSearchInput("");
    setFilters({ ...DEFAULT_COMPANY_SEARCH_FILTERS });
  };

  const removeFilterChip = (key) => {
    if (key === "search") setSearchInput("");
    setFilters((prev) => ({
      ...prev,
      [key]: key === "include_archived" ? false : "",
    }));
  };

  const handleVerificationStatus = async (id, status) => {
    try {
      await customFetch.patch(`/company/${id}/status/${status}`);
      toast.success(`Company verification set to ${status}`);
      fetchCompanies(pagination.page);
    } catch (error) {
      toast.error(error?.response?.data?.msg || "Failed to update verification status");
    }
  };

  const handleQuickLifecycleActivate = async (id) => {
    try {
      await customFetch.patch(`/companies/${id}/status`, { lifecycle_status: "Active" });
      toast.success("Company activated");
      fetchCompanies(pagination.page);
    } catch (error) {
      toast.error(error?.response?.data?.msg || "Failed to update lifecycle status");
    }
  };

  const openLifecycleAction = (company, initialAction = null) => {
    setLifecycleModal({ company, initialAction });
  };

  const pendingCount = companies.filter(
    (c) => getVerificationText(c.company_verified) === "Pending",
  ).length;

  return (
    <div className="space-y-5">
      <PageHeader
        icon={FiBriefcase}
        title="Company Master"
        subtitle="Manage canonical employer identities, metadata, lifecycle states, and recruiter verifications."
        badge={pendingCount > 0 ? `${pendingCount} pending` : `${pagination.total} total`}
        action={
          isAdmin ? (
            <button
              type="button"
              onClick={() => setModalState({ isOpen: true, mode: "create", company: null })}
              className="vibrant-btn text-white font-bold py-2.5 px-5 rounded-xl transition-all duration-200 hover:opacity-95 active:scale-95 inline-flex items-center gap-2 text-sm shadow-md shadow-indigo-500/10"
            >
              <FiPlus className="w-4 h-4" /> Add Company
            </button>
          ) : null
        }
      />

      {/* Facet Status Pills + Search & Filters */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-4 space-y-3">
        {facets?.lifecycle_counts && (
          <div className="flex flex-wrap items-center gap-2 pb-2 border-b border-slate-100">
            <span className="text-[11px] font-bold uppercase tracking-wide text-slate-400 mr-1">
              Lifecycle Facets:
            </span>
            {COMPANY_LIFECYCLE_STATUSES.map((st) => {
              const selected = filters.lifecycle_status === st;
              const cnt = facets.lifecycle_counts[st] ?? 0;
              return (
                <button
                  key={st}
                  type="button"
                  onClick={() =>
                    setFilters((f) => ({
                      ...f,
                      lifecycle_status: selected ? "" : st,
                      include_archived: st === "Archived" ? !selected : f.include_archived,
                    }))
                  }
                  className={`px-2.5 py-1 rounded-full text-xs font-bold border transition ${
                    selected
                      ? "bg-[#3730a3] text-white border-[#3730a3]"
                      : "bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100"
                  }`}
                >
                  {st} ({cnt})
                </button>
              );
            })}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
          <div className="relative lg:col-span-2">
            <FiSearch className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search name, domain, industry, or city..."
              className="w-full pl-9 pr-8 py-2 border border-slate-300 rounded-xl text-sm focus:outline-none focus:border-[#3730a3]"
            />
            {searchInput && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => setSearchInput("")}
                className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600"
              >
                <FiX className="w-4 h-4" />
              </button>
            )}
          </div>

          <select
            aria-label="Filter by company type"
            value={filters.company_type}
            onChange={(e) => setFilters((f) => ({ ...f, company_type: e.target.value }))}
            className="px-3 py-2 border border-slate-300 rounded-xl text-sm bg-white"
          >
            <option value="">All Types</option>
            {COMPANY_TYPE_OPTIONS.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by lifecycle status"
            value={filters.lifecycle_status}
            onChange={(e) =>
              setFilters((f) => ({
                ...f,
                lifecycle_status: e.target.value,
                include_archived: e.target.value === "Archived" ? true : f.include_archived,
              }))
            }
            className="px-3 py-2 border border-slate-300 rounded-xl text-sm bg-white"
          >
            <option value="">All Statuses</option>
            {COMPANY_LIFECYCLE_STATUSES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>

          <select
            aria-label="Sort companies"
            value={filters.sort}
            onChange={(e) => setFilters((f) => ({ ...f, sort: e.target.value }))}
            className="px-3 py-2 border border-slate-300 rounded-xl text-sm bg-white"
          >
            {COMPANY_SEARCH_SORT_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => setShowAdvancedFilters((v) => !v)}
            className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-bold transition ${
              showAdvancedFilters
                ? "bg-indigo-50 text-[#3730a3] border-indigo-200"
                : "bg-white text-slate-700 border-slate-300 hover:bg-slate-50"
            }`}
          >
            <FiFilter className="w-3.5 h-3.5" />
            More Filters
          </button>
        </div>

        {showAdvancedFilters && (
          <div className="pt-2 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <input
              type="text"
              value={filters.industry}
              onChange={(e) => setFilters((f) => ({ ...f, industry: e.target.value }))}
              placeholder="Industry (comma-separated e.g. IT,FinTech)"
              className="px-3 py-1.5 border border-slate-200 rounded-xl"
            />
            <input
              type="text"
              value={filters.location}
              onChange={(e) => setFilters((f) => ({ ...f, location: e.target.value }))}
              placeholder="City, State, or Country..."
              className="px-3 py-1.5 border border-slate-200 rounded-xl"
            />
            <select
              aria-label="Filter by verification"
              value={filters.company_verified}
              onChange={(e) => setFilters((f) => ({ ...f, company_verified: e.target.value }))}
              className="px-3 py-1.5 border border-slate-200 rounded-xl bg-white"
            >
              <option value="">All Verifications</option>
              <option value="Approved">Approved</option>
              <option value="Pending">Pending</option>
              <option value="Rejected">Rejected</option>
            </select>
            <select
              aria-label="Filter by recruiter presence"
              value={filters.has_recruiter}
              onChange={(e) => setFilters((f) => ({ ...f, has_recruiter: e.target.value }))}
              className="px-3 py-1.5 border border-slate-200 rounded-xl bg-white"
            >
              <option value="">Any Recruiter Status</option>
              <option value="true">Has Active Recruiter</option>
              <option value="false">No Active Recruiter</option>
            </select>
            <select
              aria-label="Filter by hiring history"
              value={filters.has_hiring_history}
              onChange={(e) => setFilters((f) => ({ ...f, has_hiring_history: e.target.value }))}
              className="px-3 py-1.5 border border-slate-200 rounded-xl bg-white"
            >
              <option value="">Any Hiring History</option>
              <option value="true">Has Hiring History</option>
              <option value="false">No Hiring History</option>
            </select>
            <select
              aria-label="Filter by follow-up status"
              value={filters.followup_status}
              onChange={(e) => setFilters((f) => ({ ...f, followup_status: e.target.value }))}
              className="px-3 py-1.5 border border-slate-200 rounded-xl bg-white"
            >
              <option value="">Any Follow-up Reminders</option>
              <option value="OVERDUE">Has Overdue Follow-up</option>
              <option value="UPCOMING">Has Upcoming Follow-up</option>
              <option value="PENDING">Has Any Pending Follow-up</option>
            </select>
            <div className="flex items-center gap-2">
              <input
                type="date"
                aria-label="Created from"
                value={filters.created_from}
                onChange={(e) => setFilters((f) => ({ ...f, created_from: e.target.value }))}
                className="flex-1 px-2.5 py-1.5 border border-slate-200 rounded-xl"
              />
              <span className="text-slate-400">to</span>
              <input
                type="date"
                aria-label="Created to"
                value={filters.created_to}
                onChange={(e) => setFilters((f) => ({ ...f, created_to: e.target.value }))}
                className="flex-1 px-2.5 py-1.5 border border-slate-200 rounded-xl"
              />
            </div>
            <label className="inline-flex items-center gap-2 font-semibold text-slate-600 cursor-pointer">
              <input
                type="checkbox"
                checked={filters.include_archived}
                onChange={(e) => setFilters((f) => ({ ...f, include_archived: e.target.checked }))}
                className="rounded border-slate-300"
              />
              Include Archived Companies
            </label>
          </div>
        )}

        {/* Active Filter Chips & Result Summary */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            {activeChips.map((chip) => (
              <span
                key={chip.key}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-indigo-50 text-[#3730a3] border border-indigo-200 font-semibold"
              >
                {chip.label}
                <button
                  type="button"
                  aria-label={`Remove ${chip.label}`}
                  onClick={() => removeFilterChip(chip.key)}
                  className="hover:text-rose-600"
                >
                  <FiX className="w-3 h-3" />
                </button>
              </span>
            ))}
            {activeChips.length > 0 && (
              <button
                type="button"
                onClick={clearAllFilters}
                className="px-2.5 py-1 rounded-full text-rose-700 font-bold hover:bg-rose-50"
              >
                Clear All
              </button>
            )}
          </div>
          <span className="text-slate-500 font-semibold">
            {pagination.total} {pagination.total === 1 ? "company" : "companies"} found
          </span>
        </div>
      </div>

      {/* Data / States */}
      {loading ? (
        <Loading />
      ) : errorMsg ? (
        <div className="bg-white rounded-2xl border border-rose-200 p-6 flex items-center justify-between">
          <div className="flex items-center gap-3 text-rose-700">
            <FiAlertCircle className="w-5 h-5" />
            <span className="text-sm font-semibold">{errorMsg}</span>
          </div>
          <button
            type="button"
            onClick={() => fetchCompanies(pagination.page)}
            className="px-3.5 py-1.5 rounded-xl border border-slate-300 text-xs font-bold text-slate-700"
          >
            Retry
          </button>
        </div>
      ) : companies.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center">
          <FiBriefcase className="w-10 h-10 text-slate-300 mx-auto mb-2" />
          <p className="text-sm font-bold text-slate-700">No matching companies found</p>
          <p className="text-xs text-slate-500 mt-1">Try adjusting search filters or add a new canonical company.</p>
        </div>
      ) : (
        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-extrabold text-slate-500 uppercase tracking-wider">
                  <th className="px-4 py-3">Company</th>
                  <th className="px-4 py-3">Type / Industry</th>
                  <th className="px-4 py-3">Domain &amp; Location</th>
                  <th className="px-4 py-3">Lifecycle</th>
                  <th className="px-4 py-3">Verification</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {companies.map((c) => {
                  const isArchived = c.lifecycle_status === "Archived" || c.is_deleted;
                  return (
                    <tr key={c._id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="px-4 py-3 max-w-[240px]">
                        <div className="flex items-center gap-3">
                          {c.company_logo ? (
                            <img
                              src={c.company_logo}
                              alt={c.company_name}
                              className="w-9 h-9 rounded-xl object-cover border border-slate-200 shrink-0"
                            />
                          ) : (
                            <div className="w-9 h-9 rounded-xl bg-indigo-50 text-[#3730a3] font-extrabold text-xs flex items-center justify-center shrink-0">
                              {(c.company_name || "C")[0].toUpperCase()}
                            </div>
                          )}
                          <div className="min-w-0">
                            <div className="font-bold text-slate-900 truncate" title={c.company_name}>
                              {c.company_name}
                            </div>
                            <div className="text-xs text-slate-500 truncate">{c.company_email}</div>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600">
                        <div className="font-semibold text-slate-800">{c.company_type || "Private"}</div>
                        <div>{c.industry || "—"}</div>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600">
                        <div>{c.official_domain || "—"}</div>
                        <div className="text-slate-400">
                          {[c.city, c.country].filter(Boolean).join(", ") || "Location not set"}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <span className={lifecycleBadge(c.lifecycle_status)}>
                          {c.lifecycle_status || "Active"}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <span className={verificationBadge(c.company_verified)}>
                          {getVerificationText(c.company_verified)}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="flex items-center justify-end gap-1">
                          <IconButton
                            variant="neutral"
                            title="View Details"
                            onClick={() => setModalState({ isOpen: true, mode: "view", company: c })}
                          >
                            <FiEye className="w-4 h-4" />
                          </IconButton>
                          <IconButton
                            variant="neutral"
                            title="Manage Contacts"
                            onClick={() => setContactsCompany(c)}
                          >
                            <FiUsers className="w-4 h-4 text-[#3730a3]" />
                          </IconButton>
                          <IconButton
                            variant="neutral"
                            title="Manage Recruiters"
                            onClick={() => setRecruitersCompany(c)}
                          >
                            <FiShield className="w-4 h-4 text-emerald-700" />
                          </IconButton>
                          <IconButton
                            variant="neutral"
                            title="Activity Timeline"
                            onClick={() => setActivityCompany(c)}
                          >
                            <FiClock className="w-4 h-4 text-amber-600" />
                          </IconButton>
                          <IconButton
                            variant="neutral"
                            title="Follow-up Reminders"
                            onClick={() => setRemindersCompany(c)}
                          >
                            <FiBell className="w-4 h-4 text-rose-600" />
                          </IconButton>
                          <IconButton
                            variant="neutral"
                            title="Hiring History"
                            onClick={() => setHiringHistoryCompany(c)}
                          >
                            <FiAward className="w-4 h-4 text-teal-700" />
                          </IconButton>
                          {isAdmin && !isArchived && (
                            <IconButton
                              variant="neutral"
                              title="Edit Company"
                              onClick={() => setModalState({ isOpen: true, mode: "edit", company: c })}
                            >
                              <FiEdit2 className="w-4 h-4" />
                            </IconButton>
                          )}
                          {isAdmin && getVerificationText(c.company_verified) !== "Approved" && !isArchived && (
                            <>
                              <IconButton
                                variant="success"
                                title="Approve Verification"
                                onClick={() => handleVerificationStatus(c._id, "Approved")}
                              >
                                <FiCheck className="w-4 h-4" />
                              </IconButton>
                              <IconButton
                                variant="danger"
                                title="Reject Verification"
                                onClick={() => handleVerificationStatus(c._id, "Rejected")}
                              >
                                <FiX className="w-4 h-4" />
                              </IconButton>
                            </>
                          )}
                          {isAdmin && !isArchived && c.lifecycle_status === "Inactive" && (
                            <IconButton
                              variant="success"
                              title="Activate Company"
                              onClick={() => handleQuickLifecycleActivate(c._id)}
                            >
                              <FiPlayCircle className="w-4 h-4" />
                            </IconButton>
                          )}
                          {isAdmin && !isArchived && c.lifecycle_status === "Suspended" && (
                            <IconButton
                              variant="success"
                              title="Reactivate Company"
                              onClick={() => openLifecycleAction(c, { action: "ACTIVATE", label: "Activate", target_state: "Active", requires_reason: false })}
                            >
                              <FiPlayCircle className="w-4 h-4" />
                            </IconButton>
                          )}
                          {isAdmin && !isArchived && c.lifecycle_status === "Active" && (
                            <IconButton
                              variant="neutral"
                              title="Suspend Company"
                              onClick={() => openLifecycleAction(c, { action: "SUSPEND", label: "Suspend", target_state: "Suspended", requires_reason: true })}
                            >
                              <FiPauseCircle className="w-4 h-4 text-amber-600" />
                            </IconButton>
                          )}
                          {isAdmin && (
                            <IconButton
                              variant="neutral"
                              title="Lifecycle & History"
                              onClick={() => openLifecycleAction(c, null)}
                            >
                              <FiSliders className="w-4 h-4 text-[#3730a3]" />
                            </IconButton>
                          )}
                          {isAdmin && (isArchived ? (
                            <IconButton
                              variant="success"
                              title="Restore Archived Company"
                              onClick={() => openLifecycleAction(c, { action: "RESTORE", label: "Restore to Inactive", target_state: "Inactive", requires_reason: true })}
                            >
                              <FiRotateCcw className="w-4 h-4" />
                            </IconButton>
                          ) : (
                            <IconButton
                              variant="danger"
                              title="Archive Company"
                              onClick={() => openLifecycleAction(c, { action: "ARCHIVE", label: "Archive", target_state: "Archived", requires_reason: true })}
                            >
                              <FiArchive className="w-4 h-4" />
                            </IconButton>
                          ))}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {pagination.total_pages > 1 && (
            <div className="px-4 py-3 border-t border-slate-200 flex items-center justify-between text-xs text-slate-600">
              <span>
                Page {pagination.page} of {pagination.total_pages} ({pagination.total} companies)
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={pagination.page <= 1}
                  onClick={() => fetchCompanies(pagination.page - 1)}
                  className="px-3 py-1 rounded-lg border border-slate-300 font-bold disabled:opacity-40"
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={pagination.page >= pagination.total_pages}
                  onClick={() => fetchCompanies(pagination.page + 1)}
                  className="px-3 py-1 rounded-lg border border-slate-300 font-bold disabled:opacity-40"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      <CompanyMasterModal
        isOpen={modalState.isOpen}
        mode={modalState.mode}
        company={modalState.company}
        onClose={() => setModalState({ isOpen: false, mode: "view", company: null })}
        onSaved={() => fetchCompanies(pagination.page)}
      />

      {contactsCompany && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-slate-50 rounded-2xl shadow-2xl border border-slate-200 w-full max-w-5xl max-h-[90vh] overflow-y-auto p-6">
            <div className="flex items-center justify-between gap-3 mb-4 pb-3 border-b border-slate-200">
              <div>
                <h2 className="text-lg font-extrabold text-slate-900">
                  Company Contacts — {contactsCompany.company_name}
                </h2>
                <p className="text-xs text-slate-500">
                  Manage canonical HR, Recruiter, TPO Coordinator, and Authorized Signatory contacts.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setContactsCompany(null)}
                className="p-2 rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
                title="Close"
              >
                <FiX className="w-4 h-4" />
              </button>
            </div>
            <CompanyContactsSection
              companyId={contactsCompany._id}
              companyName={contactsCompany.company_name}
              role="Admin"
            />
          </div>
        </div>
      )}

      {recruitersCompany && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-slate-50 rounded-2xl shadow-2xl border border-slate-200 w-full max-w-5xl max-h-[90vh] overflow-y-auto p-6">
            <div className="flex items-center justify-between gap-3 mb-4 pb-3 border-b border-slate-200">
              <div>
                <h2 className="text-lg font-extrabold text-slate-900">
                  Recruiters &amp; Team Access — {recruitersCompany.company_name}
                </h2>
                <p className="text-xs text-slate-500">
                  Manage authenticated company recruiters, least-privilege roles, invitations, and primary ownership.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRecruitersCompany(null)}
                className="p-2 rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
                title="Close"
              >
                <FiX className="w-4 h-4" />
              </button>
            </div>
            <CompanyRecruitersSection
              companyId={recruitersCompany._id}
              companyName={recruitersCompany.company_name}
              role="Admin"
            />
          </div>
        </div>
      )}

      {activityCompany && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-slate-50 rounded-2xl shadow-2xl border border-slate-200 w-full max-w-4xl max-h-[90vh] overflow-y-auto p-6">
            <div className="flex items-center justify-between gap-3 mb-4 pb-3 border-b border-slate-200">
              <div>
                <h2 className="text-lg font-extrabold text-slate-900">
                  Activity Timeline — {activityCompany.company_name}
                </h2>
                <p className="text-xs text-slate-500">
                  Chronological history of company profile, contacts, recruiters, and primary assignments.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActivityCompany(null)}
                className="p-2 rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
                title="Close"
              >
                <FiX className="w-4 h-4" />
              </button>
            </div>
            <CompanyActivityTimeline
              companyId={activityCompany._id}
              companyName={activityCompany.company_name}
            />
          </div>
        </div>
      )}

      {remindersCompany && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-slate-50 rounded-2xl shadow-2xl border border-slate-200 w-full max-w-4xl max-h-[90vh] overflow-y-auto p-6">
            <div className="flex items-center justify-between gap-3 mb-4 pb-3 border-b border-slate-200">
              <div>
                <h2 className="text-lg font-extrabold text-slate-900">
                  Follow-up Reminders — {remindersCompany.company_name}
                </h2>
                <p className="text-xs text-slate-500">
                  Schedule, reschedule, reassign, and track follow-up reminders across recruiters and contacts.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRemindersCompany(null)}
                className="p-2 rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
                title="Close"
              >
                <FiX className="w-4 h-4" />
              </button>
            </div>
            <CompanyRemindersSection
              companyId={remindersCompany._id}
              companyName={remindersCompany.company_name}
              canManage={true}
              canReassign={true}
              mode="company"
            />
          </div>
        </div>
      )}

      {hiringHistoryCompany && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-slate-50 rounded-2xl shadow-2xl border border-slate-200 w-full max-w-4xl max-h-[90vh] overflow-y-auto p-6">
            <div className="flex items-center justify-between gap-3 mb-4 pb-3 border-b border-slate-200">
              <div>
                <h2 className="text-lg font-extrabold text-slate-900">
                  Hiring History — {hiringHistoryCompany.company_name}
                </h2>
                <p className="text-xs text-slate-500">
                  Immutable historical hiring cycles, candidate progression metrics, and audited admin corrections.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setHiringHistoryCompany(null)}
                className="p-2 rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
                title="Close"
              >
                <FiX className="w-4 h-4" />
              </button>
            </div>
            <CompanyHiringHistorySection
              companyId={hiringHistoryCompany._id}
              companyName={hiringHistoryCompany.company_name}
              canManage={true}
              canCorrect={true}
            />
          </div>
        </div>
      )}

      {lifecycleModal.company && (
        <CompanyLifecycleModal
          companyId={lifecycleModal.company._id}
          companyName={lifecycleModal.company.company_name}
          initialAction={lifecycleModal.initialAction}
          onClose={() => setLifecycleModal({ company: null, initialAction: null })}
          onTransitionComplete={() => fetchCompanies(pagination.page)}
        />
      )}
    </div>
  );
};

export default ManageCompany;
