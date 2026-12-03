import React, { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import customFetch from "../utils/customFetch";
import {
  formatOfferHistoryDate,
  getOfferHistoryCategoryClass,
  OFFER_HISTORY_CATEGORIES,
} from "../utils/offerHistory";

export default function OfferHistoryPage() {
  const { offerId } = useParams();
  const [summary, setSummary] = useState(null);
  const [items, setItems] = useState([]);
  const [category, setCategory] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    async function loadHistory() {
      if (!offerId) return;
      setLoading(true);
      setError("");
      try {
        const params = new URLSearchParams();
        if (category) params.set("category", category);
        const { data } = await customFetch.get(`/offers/${offerId}/history?${params.toString()}`);
        setSummary(data?.offer_summary || null);
        setItems(Array.isArray(data?.items) ? data.items : []);
      } catch (err) {
        setError(err?.response?.data?.msg || "Failed to load offer history");
      } finally {
        setLoading(false);
      }
    }
    loadHistory();
  }, [offerId, category]);

  return (
    <div className="p-6 max-w-4xl mx-auto space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Offer Timeline &amp; History</h1>
          <p className="text-sm text-slate-600">
            Chronological lifecycle history from offer creation through placement verification.
          </p>
        </div>
        <select
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          className="border border-slate-300 rounded-md px-3 py-1.5 text-sm"
        >
          <option value="">All Categories</option>
          {OFFER_HISTORY_CATEGORIES.map((cat) => (
            <option key={cat} value={cat}>
              {cat}
            </option>
          ))}
        </select>
      </div>

      {summary && (
        <div className="rounded-xl border border-slate-200 bg-white p-4 grid grid-cols-2 md:grid-cols-4 gap-3 text-sm">
          <div>
            <div className="text-xs text-slate-500">Offer #</div>
            <div className="font-semibold">{summary.offer_number}</div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Company</div>
            <div className="font-medium">{summary.company_name}</div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Role</div>
            <div className="font-medium">{summary.job_title}</div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Current Status</div>
            <div className="font-semibold">{summary.status}</div>
          </div>
        </div>
      )}

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {loading ? (
        <div className="text-sm text-slate-500">Loading offer timeline...</div>
      ) : items.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-slate-500">
          No history events found for this offer.
        </div>
      ) : (
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <ol className="relative border-l border-slate-200 ml-3 space-y-5">
            {items.map((ev, idx) => (
              <li key={ev._id || idx} className="ml-6">
                <span className="absolute -left-2 flex h-4 w-4 items-center justify-center rounded-full bg-indigo-600 ring-4 ring-white" />
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-slate-900">{ev.title || ev.event_type}</span>
                  <span
                    className={`text-xs px-2 py-0.5 rounded-full font-medium ${getOfferHistoryCategoryClass(
                      ev.event_category,
                    )}`}
                  >
                    {ev.event_category}
                  </span>
                </div>
                <div className="text-xs text-slate-500 mt-0.5">
                  {formatOfferHistoryDate(ev.event_at)} • {ev.actor_role || "SYSTEM"}
                  {ev.new_status ? ` • Status: ${ev.new_status}` : ""}
                </div>
                {ev.description && (
                  <p className="text-sm text-slate-700 mt-1">{ev.description}</p>
                )}
              </li>
            ))}
          </ol>
        </div>
      )}
    </div>
  );
}
