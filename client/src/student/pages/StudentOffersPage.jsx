import React, { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { toast } from "react-toastify";
import customFetch from "../../utils/customFetch";
import StudentOffersPortfolioPage from "./StudentOffersPortfolioPage";
import {
  canStudentRespondToLetter,
  getOfferLetterStatusMeta,
  OFFER_DECLINE_REASON_OPTIONS,
} from "../../utils/offerLetter";

export default function StudentOffersPage() {
  const { offerId } = useParams();
  if (!offerId) {
    return <StudentOffersPortfolioPage />;
  }
  return <StudentOfferDetailView offerId={offerId} />;
}

function StudentOfferDetailView({ offerId }) {
  const [letter, setLetter] = useState(null);
  const [offerDetail, setOfferDetail] = useState(null);
  const [responseState, setResponseState] = useState(null);
  const [loading, setLoading] = useState(true);
  const [responding, setResponding] = useState(false);
  const [confirmMode, setConfirmMode] = useState(null);
  const [declineReason, setDeclineReason] = useState("ACCEPTED_ANOTHER_OPPORTUNITY");
  const [declineDetail, setDeclineDetail] = useState("");
  const [error, setError] = useState("");

  const loadOfferLetter = useCallback(async () => {
    if (!offerId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError("");
    try {
      const [detailRes, letterRes, respRes] = await Promise.all([
        customFetch.get(`/offers/student/my/${offerId}`).catch(() => ({ data: null })),
        customFetch.get(`/offers/${offerId}/letter`).catch(() => ({ data: { letter: null } })),
        customFetch.get(`/offers/${offerId}/response`).catch(() => ({ data: { response: null } })),
      ]);
      setOfferDetail(detailRes.data || null);
      setLetter(letterRes.data?.letter || detailRes.data?.letter || null);
      setResponseState(respRes.data?.response || null);
    } catch (err) {
      setError(err?.response?.data?.msg || err?.response?.data?.error || err?.message || "Offer not available");
    } finally {
      setLoading(false);
    }
  }, [offerId]);

  useEffect(() => {
    loadOfferLetter();
  }, [loadOfferLetter]);

  const handleConfirmResponse = async () => {
    if (responding || !confirmMode) return;
    setResponding(true);
    try {
      if (confirmMode === "ACCEPT") {
        await customFetch.post(`/offers/${offerId}/accept`, {
          idempotency_key: `accept-${offerId}`,
        });
        toast.success("Offer accepted successfully");
      } else {
        await customFetch.post(`/offers/${offerId}/decline`, {
          reason: declineReason,
          reason_detail: declineDetail,
          idempotency_key: `decline-${offerId}`,
        });
        toast.success("Offer declined");
      }
      setConfirmMode(null);
      await loadOfferLetter();
    } catch (err) {
      toast.error(err?.response?.data?.error || "Failed to record response");
    } finally {
      setResponding(false);
    }
  };

  if (loading) {
    return <div className="p-6 text-sm text-slate-500">Loading your offer letter...</div>;
  }

  if (error) {
    return (
      <div className="mx-auto max-w-3xl p-6">
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
          {error}
        </div>
      </div>
    );
  }

  if (!letter && offerDetail?.offer) {
    const o = offerDetail.offer;
    return (
      <div className="mx-auto max-w-3xl p-6 space-y-4">
        <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h1 className="text-xl font-bold text-slate-900">
              {o.company_name || "Offer"} — {o.job_title}
            </h1>
            <Link
              to={`/dashboard/student/offers/${offerId}/history`}
              className="text-xs text-indigo-600 hover:underline"
            >
              View Offer History
            </Link>
          </div>
          <div className="text-sm text-slate-600">
            Offer #{o.offer_number} • Status: {o.status} • Response: {o.response_status || "PENDING"}
          </div>
          {offerDetail.joining_status && (
            <div className="text-sm text-slate-700">
              Joining Status: <span className="font-semibold">{offerDetail.joining_status.status}</span>
            </div>
          )}
          {offerDetail.placement_record && (
            <div className="text-sm text-slate-700">
              Placement: <span className="font-semibold">{offerDetail.placement_record.placement_status}</span> (
              {offerDetail.placement_record.verification_status})
            </div>
          )}
          <div className="text-xs text-slate-500">
            Offer letter has not been issued yet.
          </div>
        </div>
      </div>
    );
  }

  if (!letter) {
    return (
      <div className="mx-auto max-w-3xl p-6">
        <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">
          Select an issued offer to view your offer letter.
        </div>
      </div>
    );
  }

  const effectiveDeadline = responseState?.response_deadline || letter.expiry_date || null;
  const meta = getOfferLetterStatusMeta(letter.status);
  const canRespond =
    (responseState?.response_status || "PENDING") === "PENDING" &&
    canStudentRespondToLetter(letter.status, effectiveDeadline);

  return (
    <div className="mx-auto max-w-4xl p-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Official Offer Letter</h1>
          <p className="text-xs text-slate-500">
            {letter.offer_snapshot?.company_name} • {letter.offer_snapshot?.job_title} •{" "}
            {letter.letter_number}
          </p>
        </div>
        <div className="flex flex-col items-end gap-1">
          <span className={`rounded-full border px-3 py-1 text-xs font-semibold ${meta.badgeClass}`}>
            {meta.label}
          </span>
          {responseState?.responded_at && (
            <span className="text-[11px] text-slate-500">
              Responded: {new Date(responseState.responded_at).toLocaleString()}
            </span>
          )}
        </div>
      </div>

      {responseState?.response_reason && responseState?.response_status === "DECLINED" && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800">
          <strong>Decline Reason:</strong> {responseState.response_reason}
        </div>
      )}

      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <div dangerouslySetInnerHTML={{ __html: letter.rendered_html }} />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <a
          href={`/api/offers/letters/${letter._id}/download`}
          target="_blank"
          rel="noreferrer"
          className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700"
        >
          Download Offer Letter
        </a>

        {canRespond && (
          <div className="flex gap-2">
            <button
              type="button"
              disabled={responding}
              onClick={() => setConfirmMode("DECLINE")}
              className="rounded-lg border border-rose-300 px-4 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50"
            >
              Decline Offer
            </button>
            <button
              type="button"
              disabled={responding}
              onClick={() => setConfirmMode("ACCEPT")}
              className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              Accept Offer
            </button>
          </div>
        )}
      </div>

      {confirmMode && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl space-y-4">
            <h2 className="text-lg font-bold text-slate-900">
              {confirmMode === "ACCEPT" ? "Confirm Offer Acceptance" : "Confirm Offer Decline"}
            </h2>

            {confirmMode === "ACCEPT" ? (
              <div className="space-y-1 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900">
                <p>You are about to accept this offer:</p>
                <p>
                  <strong>Company:</strong> {letter.offer_snapshot?.company_name}
                </p>
                <p>
                  <strong>Position:</strong> {letter.offer_snapshot?.job_title}
                </p>
                <p>
                  <strong>Total CTC:</strong> {letter.package_snapshot?.currency || "INR"}{" "}
                  {letter.package_snapshot?.total_ctc ?? 0}
                </p>
              </div>
            ) : (
              <div className="space-y-3 text-xs">
                <p className="text-rose-700">
                  This action cannot be reversed unless a placement administrator reopens the offer.
                </p>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Reason *</label>
                  <select
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                    value={declineReason}
                    onChange={(e) => setDeclineReason(e.target.value)}
                  >
                    {OFFER_DECLINE_REASON_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Additional Details (optional)
                  </label>
                  <input
                    type="text"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                    value={declineDetail}
                    onChange={(e) => setDeclineDetail(e.target.value)}
                  />
                </div>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={responding}
                onClick={() => setConfirmMode(null)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={responding}
                onClick={handleConfirmResponse}
                className={`rounded-lg px-4 py-2 text-xs font-semibold text-white disabled:opacity-50 ${
                  confirmMode === "ACCEPT"
                    ? "bg-emerald-600 hover:bg-emerald-700"
                    : "bg-rose-600 hover:bg-rose-700"
                }`}
              >
                {responding
                  ? "Submitting..."
                  : confirmMode === "ACCEPT"
                    ? "Confirm Accept"
                    : "Confirm Decline"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
