import React, { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import customFetch from "../../utils/customFetch";
import {
  buildComparisonRows,
  sortOffersList,
  summarizeOffersPortfolio,
} from "../../utils/multipleOffers";
import { OFFER_DECLINE_REASON_OPTIONS } from "../../utils/offerLetter";
import {
  getClassificationBadge,
  getFriendlyOfferError,
  isDeadlineApproaching,
  isDeadlinePassed,
} from "../../utils/studentOfferDashboard";

function formatMoney(amount, currency = "INR") {
  return `${currency} ${Number(amount || 0).toLocaleString("en-IN")}`;
}

export default function StudentOffersPortfolioPage() {
  const [offers, setOffers] = useState([]);
  const [summary, setSummary] = useState(() => summarizeOffersPortfolio([]));
  const [statusFilter, setStatusFilter] = useState("");
  const [classificationFilter, setClassificationFilter] = useState("");
  const [search, setSearch] = useState("");
  const [sortBy, setSortBy] = useState("newest");
  const [selectedIds, setSelectedIds] = useState([]);
  const [comparisonItems, setComparisonItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [comparing, setComparing] = useState(false);
  const [error, setError] = useState("");
  const [actionOffer, setActionOffer] = useState(null);
  const [actionMode, setActionMode] = useState("");
  const [declineReason, setDeclineReason] = useState("ACCEPTED_ANOTHER_OPPORTUNITY");
  const [declineDetail, setDeclineDetail] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function loadPortfolio() {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams();
      if (statusFilter) params.set("status", statusFilter);
      if (classificationFilter) params.set("classification", classificationFilter);
      if (search.trim()) params.set("search", search.trim());
      if (sortBy) params.set("sort", sortBy);
      const { data } = await customFetch.get(`/offers/student/my?${params.toString()}`);
      const list = Array.isArray(data?.items) ? data.items : [];
      setOffers(list);
      setSummary(data?.summary || summarizeOffersPortfolio(list));
    } catch (err) {
      setError(getFriendlyOfferError(err));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadPortfolio();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statusFilter, classificationFilter, sortBy]);

  const sortedOffers = useMemo(() => sortOffersList(offers, sortBy), [offers, sortBy]);

  function toggleSelection(id) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  }

  async function handleCompare() {
    if (selectedIds.length < 2) {
      setError("Select at least 2 offers to compare side-by-side.");
      return;
    }
    setComparing(true);
    setError("");
    try {
      const { data } = await customFetch.post("/offers/student/my/compare", {
        offer_ids: selectedIds,
      });
      setComparisonItems(buildComparisonRows(data?.items || []));
    } catch (err) {
      setError(getFriendlyOfferError(err, "Failed to compare selected offers."));
    } finally {
      setComparing(false);
    }
  }

  async function handleConfirmAction(e) {
    e.preventDefault();
    if (!actionOffer || !actionMode || submitting) return;
    setSubmitting(true);
    setError("");
    try {
      if (actionMode === "ACCEPT") {
        await customFetch.post(`/offers/${actionOffer._id}/accept`, {
          idempotency_key: `accept-${actionOffer._id}`,
        });
      } else {
        await customFetch.post(`/offers/${actionOffer._id}/decline`, {
          reason: declineReason,
          reason_detail: declineDetail,
          idempotency_key: `decline-${actionOffer._id}`,
        });
      }
      setActionOffer(null);
      setActionMode("");
      setDeclineDetail("");
      await loadPortfolio();
    } catch (err) {
      setError(
        getFriendlyOfferError(
          err,
          "The offer response could not be recorded. Please refresh and try again.",
        ),
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="p-4 sm:p-6 max-w-6xl mx-auto space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">My Offers Dashboard</h1>
          <p className="text-sm text-slate-600">
            Track offers, compare compensation packages, respond before deadlines, and monitor
            joining and placement verification.
          </p>
        </div>
        <button
          type="button"
          onClick={handleCompare}
          disabled={selectedIds.length < 2 || comparing}
          className="px-4 py-2 rounded-lg bg-indigo-600 text-white text-sm font-medium disabled:opacity-50"
        >
          {comparing ? "Comparing..." : `Compare Selected (${selectedIds.length})`}
        </button>
      </div>

      {summary.has_accepted_offer && (
        <div
          role="status"
          className="rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900"
        >
          You have an active accepted offer. Other pending offers may be restricted according to the
          institute&apos;s multiple-offer and Dream/Super Dream policy.
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700"
        >
          {error}
        </div>
      )}

      <div className="grid grid-cols-2 md:grid-cols-6 gap-3">
        <div className="rounded-xl border border-slate-200 bg-white p-3">
          <div className="text-xs uppercase text-slate-500">Total Offers</div>
          <div className="text-xl font-bold text-slate-900">{summary.total}</div>
        </div>
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-3">
          <div className="text-xs uppercase text-amber-700">Pending</div>
          <div className="text-xl font-bold text-amber-900">{summary.pending}</div>
        </div>
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3">
          <div className="text-xs uppercase text-emerald-700">Accepted</div>
          <div className="text-xl font-bold text-emerald-900">{summary.accepted}</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
          <div className="text-xs uppercase text-slate-600">Declined / Expired</div>
          <div className="text-xl font-bold text-slate-800">
            {summary.declined + summary.expired}
          </div>
        </div>
        <div className="rounded-xl border border-blue-200 bg-blue-50 p-3">
          <div className="text-xs uppercase text-blue-700">Joined</div>
          <div className="text-xl font-bold text-blue-900">{summary.joined || 0}</div>
        </div>
        <div className="rounded-xl border border-teal-200 bg-teal-50 p-3">
          <div className="text-xs uppercase text-teal-700">Placement Confirmed</div>
          <div className="text-xl font-bold text-teal-900">{summary.placement_confirmed || 0}</div>
        </div>
      </div>

      <div className="flex flex-wrap gap-3 items-center bg-white border border-slate-200 rounded-xl p-4">
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search company, role, offer #..."
          aria-label="Search offers"
          className="border border-slate-300 rounded-md px-3 py-1.5 text-sm w-56"
        />
        <button
          type="button"
          onClick={loadPortfolio}
          className="px-3 py-1.5 rounded-md bg-slate-900 text-white text-sm"
        >
          Search
        </button>

        <select
          aria-label="Filter by status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="border border-slate-300 rounded-md px-2 py-1.5 text-sm"
        >
          <option value="">All Statuses</option>
          <option value="SENT">Pending (Sent)</option>
          <option value="ACCEPTED">Accepted</option>
          <option value="DECLINED">Declined</option>
          <option value="EXPIRED">Expired</option>
          <option value="WITHDRAWN">Withdrawn</option>
        </select>

        <select
          aria-label="Filter by classification"
          value={classificationFilter}
          onChange={(e) => setClassificationFilter(e.target.value)}
          className="border border-slate-300 rounded-md px-2 py-1.5 text-sm"
        >
          <option value="">All Classifications</option>
          <option value="NORMAL">Normal</option>
          <option value="DREAM_COMPANY">Dream</option>
          <option value="SUPER_DREAM">Super Dream</option>
        </select>

        <select
          aria-label="Sort offers"
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value)}
          className="border border-slate-300 rounded-md px-2 py-1.5 text-sm"
        >
          <option value="newest">Newest First</option>
          <option value="oldest">Oldest First</option>
          <option value="highest_ctc">Highest Package</option>
          <option value="lowest_ctc">Lowest Package</option>
          <option value="deadline">Response Deadline</option>
        </select>
      </div>

      {loading ? (
        <div className="text-sm text-slate-500">Loading your offers...</div>
      ) : sortedOffers.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center space-y-2">
          <div className="font-semibold text-slate-800">No offers yet</div>
          <p className="text-sm text-slate-500">
            You do not currently have any placement offers matching these filters.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {sortedOffers.map((offer) => {
            const isSelected = selectedIds.includes(offer._id);
            const clsBadge = getClassificationBadge(
              offer.dream_classification || offer?.dream_policy_evaluation?.company_type,
            );
            const approaching =
              offer.status === "SENT" && isDeadlineApproaching(offer.response_deadline);
            const passed = offer.status === "SENT" && isDeadlinePassed(offer.response_deadline);

            return (
              <div
                key={offer._id}
                className="rounded-xl border border-slate-200 bg-white p-4 space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="flex items-start gap-3">
                    <input
                      type="checkbox"
                      checked={isSelected}
                      onChange={() => toggleSelection(offer._id)}
                      aria-label={`Select offer ${offer.offer_number}`}
                      className="mt-1 h-4 w-4"
                    />
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-slate-900">
                          {offer.company_name || offer?.offer_snapshot?.company_name || "Company"}
                        </span>
                        <span className="text-xs px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">
                          {offer.offer_number}
                        </span>
                        <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${clsBadge.className}`}>
                          {clsBadge.label}
                        </span>
                      </div>
                      <div className="text-sm text-slate-700 mt-1">
                        {offer.job_title} •{" "}
                        <span className="font-semibold">
                          {formatMoney(
                            offer?.package_breakdown?.total_ctc ?? offer.ctc,
                            offer.currency,
                          )}
                        </span>
                      </div>
                      {offer.response_deadline && (
                        <div
                          className={`text-xs mt-1 ${
                            passed
                              ? "text-rose-700 font-semibold"
                              : approaching
                                ? "text-amber-700 font-semibold"
                                : "text-slate-500"
                          }`}
                        >
                          {passed
                            ? "Response Deadline Passed"
                            : `Response Deadline: ${new Date(offer.response_deadline).toLocaleDateString()}`}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      to={`/dashboard/student/offers/${offer._id}`}
                      className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      View Details
                    </Link>
                    <Link
                      to={`/dashboard/student/offers/${offer._id}/history`}
                      className="px-3 py-1.5 rounded-lg border border-indigo-200 text-xs font-medium text-indigo-700 hover:bg-indigo-50"
                    >
                      History
                    </Link>
                    {offer.can_accept && !passed && (
                      <button
                        type="button"
                        onClick={() => {
                          setActionOffer(offer);
                          setActionMode("ACCEPT");
                        }}
                        className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-medium"
                      >
                        Accept
                      </button>
                    )}
                    {offer.can_decline && !passed && (
                      <button
                        type="button"
                        onClick={() => {
                          setActionOffer(offer);
                          setActionMode("DECLINE");
                        }}
                        className="px-3 py-1.5 rounded-lg border border-rose-300 text-rose-700 text-xs font-medium"
                      >
                        Decline
                      </button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-2 md:grid-cols-4 gap-2 bg-slate-50 rounded-lg p-3 text-xs">
                  <div>
                    <span className="text-slate-500">Offer Status: </span>
                    <span className="font-semibold text-slate-800">{offer.status}</span>
                  </div>
                  <div>
                    <span className="text-slate-500">Response: </span>
                    <span className="font-semibold text-slate-800">
                      {offer.response_status || "PENDING"}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500">Joining: </span>
                    <span className="font-semibold text-slate-800">
                      {offer.joining_summary?.status || "NOT_STARTED"}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500">Placement / Verification: </span>
                    <span className="font-semibold text-slate-800">
                      {offer.placement_summary
                        ? `${offer.placement_summary.placement_status} (${offer.placement_summary.verification_status})`
                        : "Not Created"}
                    </span>
                  </div>
                </div>

                {summary.has_accepted_offer && offer.status === "SENT" && !offer.can_accept && (
                  <div className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded px-3 py-1.5">
                    Acceptance unavailable because another offer is currently accepted under
                    institute placement policy.
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {actionOffer && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 bg-black/40 flex items-center justify-center p-4 z-50"
        >
          <form
            onSubmit={handleConfirmAction}
            className="bg-white rounded-xl max-w-md w-full p-6 space-y-4 shadow-xl"
          >
            <h2 className="text-lg font-semibold text-slate-900">
              {actionMode === "ACCEPT" ? "Accept Offer?" : "Decline Offer?"}
            </h2>
            <p className="text-sm text-slate-600">
              {actionMode === "ACCEPT"
                ? `Are you sure you want to accept ${actionOffer.offer_number}? Accepting this offer may affect your other pending offers according to institute policy.`
                : `Please provide a reason for declining ${actionOffer.offer_number}.`}
            </p>
            {actionMode === "DECLINE" && (
              <div className="space-y-3">
                <select
                  value={declineReason}
                  onChange={(e) => setDeclineReason(e.target.value)}
                  className="w-full border border-slate-300 rounded px-3 py-2 text-sm"
                >
                  {OFFER_DECLINE_REASON_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <textarea
                  rows={2}
                  value={declineDetail}
                  onChange={(e) => setDeclineDetail(e.target.value)}
                  placeholder="Optional details..."
                  className="w-full border border-slate-300 rounded px-3 py-2 text-sm"
                />
              </div>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setActionOffer(null);
                  setActionMode("");
                }}
                className="px-3 py-1.5 rounded border border-slate-300 text-sm"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className={`px-4 py-1.5 rounded text-white text-sm ${
                  actionMode === "ACCEPT" ? "bg-emerald-600" : "bg-rose-600"
                }`}
              >
                {submitting ? "Submitting..." : `Confirm ${actionMode}`}
              </button>
            </div>
          </form>
        </div>
      )}

      {comparisonItems.length >= 2 && (
        <div className="rounded-xl border border-slate-200 bg-white p-4 overflow-x-auto">
          <h2 className="text-lg font-semibold text-slate-900 mb-3">Side-by-Side Comparison</h2>
          <table className="w-full text-sm text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 text-slate-600">
                <th className="py-2 pr-4">Metric</th>
                {comparisonItems.map((item) => (
                  <th key={item._id} className="py-2 px-3">
                    {item.company_name} ({item.offer_number})
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              <tr>
                <td className="py-2 pr-4 font-medium text-slate-700">Role</td>
                {comparisonItems.map((item) => (
                  <td key={item._id} className="py-2 px-3">{item.job_title}</td>
                ))}
              </tr>
              <tr>
                <td className="py-2 pr-4 font-medium text-slate-700">Status</td>
                {comparisonItems.map((item) => (
                  <td key={item._id} className="py-2 px-3">{item.status}</td>
                ))}
              </tr>
              <tr>
                <td className="py-2 pr-4 font-medium text-slate-700">Total CTC</td>
                {comparisonItems.map((item) => (
                  <td key={item._id} className="py-2 px-3 font-semibold">
                    {formatMoney(item.ctc, item.currency)}
                  </td>
                ))}
              </tr>
              <tr>
                <td className="py-2 pr-4 font-medium text-slate-700">Fixed Compensation</td>
                {comparisonItems.map((item) => (
                  <td key={item._id} className="py-2 px-3">
                    {formatMoney(item.fixed_compensation, item.currency)}
                  </td>
                ))}
              </tr>
              <tr>
                <td className="py-2 pr-4 font-medium text-slate-700">Variable / Bonus</td>
                {comparisonItems.map((item) => (
                  <td key={item._id} className="py-2 px-3">
                    {formatMoney(item.variable_compensation + item.bonus, item.currency)}
                  </td>
                ))}
              </tr>
              <tr>
                <td className="py-2 pr-4 font-medium text-slate-700">Location / Work Mode</td>
                {comparisonItems.map((item) => (
                  <td key={item._id} className="py-2 px-3">
                    {item.location} ({item.work_mode})
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
