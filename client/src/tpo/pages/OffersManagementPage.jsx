import React, { useCallback, useEffect, useState } from "react";
import { Link, useOutletContext } from "react-router-dom";
import customFetch from "../../utils/customFetch";
import Loading from "../../common/components/Loading";
import OfferCreateModal from "../../common/components/OfferCreateModal";
import OfferPackageEditorModal from "../../common/components/OfferPackageEditorModal";
import OfferLetterModal from "../../common/components/OfferLetterModal";
import { canManageOffers, OFFER_STATUS_META } from "../../utils/offer";

export default function OffersManagementPage() {
  const outlet = useOutletContext() || {};
  const userRole = outlet.role || "";

  const [offers, setOffers] = useState([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [statusFilter, setStatusFilter] = useState("");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [editingOffer, setEditingOffer] = useState(null);
  const [packageOffer, setPackageOffer] = useState(null);
  const [letterOffer, setLetterOffer] = useState(null);

  const loadOffers = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams({ page: String(page), limit: "15" });
      if (statusFilter) params.set("status", statusFilter);
      if (search.trim()) params.set("search", search.trim());

      const res = await customFetch.get(`/offers?${params.toString()}`);
      setOffers(res.data?.offers || []);
      setTotalPages(res.data?.pagination?.total_pages || 1);
    } catch (err) {
      setError(err?.response?.data?.error || err?.message || "Failed to load offers");
    } finally {
      setLoading(false);
    }
  }, [page, statusFilter, search]);

  useEffect(() => {
    loadOffers();
  }, [loadOffers]);

  return (
    <div className="mx-auto max-w-6xl p-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Placement Offers</h1>
          <p className="text-xs text-slate-500">
            Manage created offers and drafts for final-selected candidates
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <input
          type="search"
          placeholder="Search by offer #, candidate, company, or role..."
          className="w-full max-w-sm rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
          value={search}
          onChange={(e) => {
            setPage(1);
            setSearch(e.target.value);
          }}
        />
        <select
          aria-label="Filter offers by status"
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
          value={statusFilter}
          onChange={(e) => {
            setPage(1);
            setStatusFilter(e.target.value);
          }}
        >
          <option value="">All Statuses</option>
          <option value="DRAFT">Draft</option>
          <option value="CREATED">Created</option>
          <option value="PENDING_APPROVAL">Pending Approval</option>
          <option value="APPROVED">Approved</option>
          <option value="SENT">Sent</option>
          <option value="ACCEPTED">Accepted</option>
        </select>
      </div>

      {error && (
        <div className="flex items-center justify-between rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700">
          <span>{error}</span>
          <button
            type="button"
            onClick={loadOffers}
            className="rounded border border-rose-300 bg-white px-3 py-1 font-semibold"
          >
            Retry
          </button>
        </div>
      )}

      {loading ? (
        <Loading />
      ) : offers.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">
          No offers found. Create an offer from a final-selected candidate application.
        </div>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-xs">
          <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
            <thead className="bg-slate-50 font-semibold uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Offer #</th>
                <th className="px-4 py-3">Candidate</th>
                <th className="px-4 py-3">Company & Role</th>
                <th className="px-4 py-3">CTC</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {offers.map((offer) => {
                const meta = OFFER_STATUS_META[offer.status] || OFFER_STATUS_META.DRAFT;
                const canEdit =
                  canManageOffers(userRole) && ["DRAFT", "CREATED"].includes(offer.status);
                return (
                  <tr key={offer._id} className="hover:bg-slate-50">
                    <td className="px-4 py-3 font-bold text-slate-900">{offer.offer_number}</td>
                    <td className="px-4 py-3 text-slate-700">
                      {offer.offer_snapshot?.candidate_name || String(offer.student_id)}
                    </td>
                    <td className="px-4 py-3 text-slate-700">
                      <div className="font-semibold">{offer.job_title}</div>
                      <div className="text-[11px] text-slate-500">
                        {offer.offer_snapshot?.company_name || "—"}
                      </div>
                    </td>
                    <td className="px-4 py-3 font-semibold text-slate-800">
                      {offer.currency || "INR"} {offer.ctc || 0}
                    </td>
                    <td className="px-4 py-3">
                      <span className={`rounded-full border px-2.5 py-0.5 font-semibold ${meta.badgeClass}`}>
                        {meta.label}
                      </span>
                    </td>
                    <td className="px-4 py-3 flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => setPackageOffer(offer)}
                        className="rounded border border-indigo-300 px-2.5 py-1 font-semibold text-indigo-700 hover:bg-indigo-50"
                      >
                        Package
                      </button>
                      <button
                        type="button"
                        onClick={() => setLetterOffer(offer)}
                        className="rounded border border-emerald-300 px-2.5 py-1 font-semibold text-emerald-700 hover:bg-emerald-50"
                      >
                        Letter
                      </button>
                      <Link
                        to={`/dashboard/offers/${offer._id}/history`}
                        className="rounded border border-purple-300 px-2.5 py-1 font-semibold text-purple-700 hover:bg-purple-50"
                      >
                        History
                      </Link>
                      {canEdit && (
                        <button
                          type="button"
                          onClick={() => setEditingOffer(offer)}
                          className="rounded border border-slate-300 px-2.5 py-1 font-semibold text-slate-700 hover:bg-slate-100"
                        >
                          Edit Draft
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {totalPages > 1 && (
        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs disabled:opacity-50"
          >
            Previous
          </button>
          <span className="text-xs text-slate-600">
            Page {page} of {totalPages}
          </span>
          <button
            type="button"
            disabled={page >= totalPages}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs disabled:opacity-50"
          >
            Next
          </button>
        </div>
      )}

      <OfferCreateModal
        isOpen={Boolean(editingOffer)}
        onClose={() => setEditingOffer(null)}
        existingOffer={editingOffer}
        onSaved={loadOffers}
      />

      <OfferPackageEditorModal
        isOpen={Boolean(packageOffer)}
        onClose={() => setPackageOffer(null)}
        offer={packageOffer}
        onSaved={loadOffers}
      />

      <OfferLetterModal
        isOpen={Boolean(letterOffer)}
        onClose={() => setLetterOffer(null)}
        offer={letterOffer}
        onUpdated={loadOffers}
      />
    </div>
  );
}
