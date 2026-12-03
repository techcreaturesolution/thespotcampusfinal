import React, { useEffect, useState } from "react";
import customFetch from "../../utils/customFetch";
import {
  formatPlacementPackage,
  formatVerificationLabel,
  getPlacementStatusBadgeClass,
  getVerificationStatusBadgeClass,
  PLACEMENT_STATUS_OPTIONS,
  PLACEMENT_TYPE_OPTIONS,
  VERIFICATION_STATUS_OPTIONS,
} from "../../utils/placementRecord";

export default function PlacementsDashboardPage() {
  const [items, setItems] = useState([]);
  const [summary, setSummary] = useState({
    total_placements: 0,
    confirmed_placements: 0,
    pending_verification: 0,
    dream_placements: 0,
    super_dream_placements: 0,
    average_ctc: 0,
    highest_ctc: 0,
  });
  const [statusFilter, setStatusFilter] = useState("");
  const [verificationFilter, setVerificationFilter] = useState("");
  const [dreamFilter, setDreamFilter] = useState("");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState("");
  const [historyItems, setHistoryItems] = useState([]);
  const [historyTarget, setHistoryTarget] = useState("");

  // Create Placement Record Modal state
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [acceptedOffers, setAcceptedOffers] = useState([]);
  const [selectedOfferId, setSelectedOfferId] = useState("");
  const [placementType, setPlacementType] = useState("FULL_TIME");
  const [allowPendingJoining, setAllowPendingJoining] = useState(false);
  const [createRemarks, setCreateRemarks] = useState("");
  const [creating, setCreating] = useState(false);

  async function loadPlacements() {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams();
      if (statusFilter) params.set("placement_status", statusFilter);
      if (verificationFilter) params.set("verification_status", verificationFilter);
      if (dreamFilter) params.set("dream_company_type", dreamFilter);
      if (search.trim()) params.set("search", search.trim());
      const { data } = await customFetch.get(`/placements?${params.toString()}`);
      setItems(Array.isArray(data?.items) ? data.items : []);
      if (data?.summary) setSummary(data.summary);
    } catch (err) {
      setError(err?.response?.data?.msg || "Failed to load placement records");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadPlacements();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statusFilter, verificationFilter, dreamFilter]);

  async function openCreateModal() {
    setShowCreateModal(true);
    setError("");
    try {
      const { data } = await customFetch.get("/offers?status=ACCEPTED&limit=100");
      setAcceptedOffers(Array.isArray(data?.offers) ? data.offers : []);
    } catch {
      setAcceptedOffers([]);
    }
  }

  async function handleCreatePlacement(e) {
    e.preventDefault();
    if (!selectedOfferId || creating) return;
    setCreating(true);
    setError("");
    try {
      await customFetch.post(`/offers/${selectedOfferId}/placement`, {
        placement_type: placementType,
        allow_pending_joining: allowPendingJoining,
        remarks: createRemarks.trim(),
      });
      setShowCreateModal(false);
      setSelectedOfferId("");
      setCreateRemarks("");
      await loadPlacements();
    } catch (err) {
      setError(err?.response?.data?.msg || "Failed to create placement record");
    } finally {
      setCreating(false);
    }
  }

  async function runAction(id, action, body = {}) {
    if (busyId) return;
    setBusyId(id);
    setError("");
    try {
      await customFetch.post(`/placements/${id}/${action}`, body);
      await loadPlacements();
    } catch (err) {
      setError(err?.response?.data?.msg || `Failed to ${action} placement`);
    } finally {
      setBusyId("");
    }
  }

  async function handleRevoke(item) {
    const reason = window.prompt("Enter revocation reason (min 5 characters):");
    if (!reason || reason.trim().length < 5) return;
    await runAction(item._id, "revoke", { reason: reason.trim() });
  }

  async function handleVerify(item) {
    if (
      !window.confirm(
        `Are you sure you want to verify this placement for ${item.student_name_snapshot || "student"}?`,
      )
    ) {
      return;
    }
    await runAction(item._id, "verify", { verification_remarks: "Verified via placement queue" });
  }

  async function handleRejectVerification(item) {
    const reason = window.prompt("Enter verification rejection reason (min 5 characters):");
    if (!reason || reason.trim().length < 5) return;
    await runAction(item._id, "reject", { reason: reason.trim() });
  }

  async function handleRequestCorrection(item) {
    const reason = window.prompt("Enter correction remarks (min 5 characters):");
    if (!reason || reason.trim().length < 5) return;
    await runAction(item._id, "request-correction", { reason: reason.trim() });
  }

  async function handleRevokeVerification(item) {
    const reason = window.prompt("Enter reason to revoke verification (min 5 characters):");
    if (!reason || reason.trim().length < 5) return;
    await runAction(item._id, "revoke-verification", { reason: reason.trim() });
  }

  async function openHistory(item) {
    setHistoryTarget(`${item.student_name_snapshot} — ${item.company_name_snapshot}`);
    try {
      const { data } = await customFetch.get(`/placements/${item._id}/history`);
      setHistoryItems(Array.isArray(data?.items) ? data.items : []);
    } catch {
      setHistoryItems([]);
    }
  }

  const selectedOfferObj = acceptedOffers.find((o) => o._id === selectedOfferId) || null;

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Placement Records &amp; Verification</h1>
          <p className="text-sm text-slate-600">
            Authoritative finalized student placement records, verification lifecycle, and Dream /
            Super Dream placement reporting.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreateModal}
          className="px-4 py-2 rounded-lg bg-indigo-600 text-white text-sm font-medium"
        >
          + Create Placement Record
        </button>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {error}
        </div>
      )}

      <div className="grid grid-cols-2 md:grid-cols-6 gap-3">
        <div className="rounded-xl border border-slate-200 bg-white p-3">
          <div className="text-xs text-slate-500">Total Placements</div>
          <div className="text-xl font-bold">{summary.total_placements}</div>
        </div>
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3">
          <div className="text-xs text-emerald-700">Confirmed</div>
          <div className="text-xl font-bold text-emerald-900">{summary.confirmed_placements}</div>
        </div>
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-3">
          <div className="text-xs text-amber-700">Pending Verification</div>
          <div className="text-xl font-bold text-amber-900">{summary.pending_verification}</div>
        </div>
        <div className="rounded-xl border border-indigo-200 bg-indigo-50 p-3">
          <div className="text-xs text-indigo-700">Dream / Super Dream</div>
          <div className="text-xl font-bold text-indigo-900">
            {summary.dream_placements} / {summary.super_dream_placements}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-3">
          <div className="text-xs text-slate-500">Average CTC</div>
          <div className="text-lg font-bold">
            INR {Number(summary.average_ctc || 0).toLocaleString("en-IN")}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-3">
          <div className="text-xs text-slate-500">Highest CTC</div>
          <div className="text-lg font-bold">
            INR {Number(summary.highest_ctc || 0).toLocaleString("en-IN")}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap gap-3 items-center bg-white border border-slate-200 rounded-xl p-4">
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search student, company, role..."
          className="border border-slate-300 rounded-md px-3 py-1.5 text-sm w-64"
        />
        <button
          type="button"
          onClick={loadPlacements}
          className="px-3 py-1.5 rounded-md bg-slate-900 text-white text-sm"
        >
          Search
        </button>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="border border-slate-300 rounded-md px-2 py-1.5 text-sm"
        >
          <option value="">All Statuses</option>
          {PLACEMENT_STATUS_OPTIONS.map((st) => (
            <option key={st} value={st}>
              {st}
            </option>
          ))}
        </select>
        <select
          value={verificationFilter}
          onChange={(e) => setVerificationFilter(e.target.value)}
          className="border border-slate-300 rounded-md px-2 py-1.5 text-sm"
        >
          <option value="">All Verification</option>
          {VERIFICATION_STATUS_OPTIONS.map((vs) => (
            <option key={vs} value={vs}>
              {vs}
            </option>
          ))}
        </select>
        <select
          value={dreamFilter}
          onChange={(e) => setDreamFilter(e.target.value)}
          className="border border-slate-300 rounded-md px-2 py-1.5 text-sm"
        >
          <option value="">All Company Tiers</option>
          <option value="NORMAL">NORMAL</option>
          <option value="DREAM_COMPANY">DREAM_COMPANY</option>
          <option value="SUPER_DREAM">SUPER_DREAM</option>
        </select>
      </div>

      {loading ? (
        <div className="text-sm text-slate-500">Loading placement records...</div>
      ) : items.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-slate-500">
          No placement records found.
        </div>
      ) : (
        <div className="rounded-xl border border-slate-200 bg-white overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="p-3">Student</th>
                <th className="p-3">Company &amp; Role</th>
                <th className="p-3">Package Snapshot</th>
                <th className="p-3">Tier</th>
                <th className="p-3">Status &amp; Verification</th>
                <th className="p-3">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {items.map((item) => {
                const vStatus =
                  item.verification_status || (item.verified ? "VERIFIED" : "PENDING");
                const isTerminal = ["REVOKED", "CANCELLED"].includes(item.placement_status);

                return (
                  <tr key={item._id}>
                    <td className="p-3">
                      <div className="font-medium text-slate-900">
                        {item.student_name_snapshot || item.student_id}
                      </div>
                      <div className="text-xs text-slate-500">{item.department_snapshot}</div>
                    </td>
                    <td className="p-3">
                      <div className="font-medium text-slate-800">{item.company_name_snapshot}</div>
                      <div className="text-xs text-slate-500">{item.job_title_snapshot}</div>
                    </td>
                    <td className="p-3 font-medium">
                      {formatPlacementPackage(item.package_snapshot)}
                    </td>
                    <td className="p-3 text-xs">{item.dream_company_type}</td>
                    <td className="p-3">
                      <span
                        className={`text-xs px-2 py-0.5 rounded-full font-medium ${getPlacementStatusBadgeClass(
                          item.placement_status,
                        )}`}
                      >
                        {item.placement_status}
                      </span>
                      <div className="mt-1">
                        <span
                          className={`text-xs px-2 py-0.5 rounded-full font-medium ${getVerificationStatusBadgeClass(
                            vStatus,
                          )}`}
                        >
                          {formatVerificationLabel(item)}
                        </span>
                      </div>
                      {item.verified_at && (
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          Verified: {new Date(item.verified_at).toLocaleDateString()}
                        </div>
                      )}
                      {(item.verification_remarks || item.verification_reason) && (
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          {item.verification_remarks || item.verification_reason}
                        </div>
                      )}
                    </td>
                    <td className="p-3 flex flex-wrap gap-1.5">
                      {!isTerminal &&
                        ["PENDING", "REQUIRES_CORRECTION"].includes(vStatus) && (
                          <>
                            <button
                              type="button"
                              disabled={busyId === item._id}
                              onClick={() => handleVerify(item)}
                              className="px-2 py-1 rounded border border-slate-300 text-xs"
                            >
                              Verify
                            </button>
                            <button
                              type="button"
                              disabled={busyId === item._id}
                              onClick={() => handleRequestCorrection(item)}
                              className="px-2 py-1 rounded border border-amber-300 text-amber-800 text-xs"
                            >
                              Correction
                            </button>
                            <button
                              type="button"
                              disabled={busyId === item._id}
                              onClick={() => handleRejectVerification(item)}
                              className="px-2 py-1 rounded border border-rose-300 text-rose-700 text-xs"
                            >
                              Reject
                            </button>
                          </>
                        )}
                      {!isTerminal &&
                        ["REQUIRES_CORRECTION", "REJECTED"].includes(vStatus) && (
                          <button
                            type="button"
                            disabled={busyId === item._id}
                            onClick={() =>
                              runAction(item._id, "resubmit-verification", {
                                reason: "Resubmitted after review",
                              })
                            }
                            className="px-2 py-1 rounded border border-indigo-300 text-indigo-700 text-xs"
                          >
                            Resubmit
                          </button>
                        )}
                      {!isTerminal && vStatus === "VERIFIED" && (
                        <button
                          type="button"
                          disabled={busyId === item._id}
                          onClick={() => handleRevokeVerification(item)}
                          className="px-2 py-1 rounded border border-amber-300 text-amber-800 text-xs"
                        >
                          Revoke Verification
                        </button>
                      )}
                      {item.placement_status === "PENDING_VERIFICATION" && (
                        <button
                          type="button"
                          disabled={busyId === item._id}
                          onClick={() => runAction(item._id, "confirm")}
                          className="px-2 py-1 rounded bg-emerald-600 text-white text-xs"
                        >
                          Confirm
                        </button>
                      )}
                      {!isTerminal && (
                        <button
                          type="button"
                          disabled={busyId === item._id}
                          onClick={() => handleRevoke(item)}
                          className="px-2 py-1 rounded border border-rose-200 text-rose-700 text-xs"
                        >
                          Revoke
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => openHistory(item)}
                        className="px-2 py-1 rounded border border-indigo-200 text-indigo-700 text-xs"
                      >
                        History
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {showCreateModal && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center p-4 z-50">
          <form
            onSubmit={handleCreatePlacement}
            className="bg-white rounded-xl max-w-lg w-full p-6 space-y-4 shadow-xl"
          >
            <h2 className="text-lg font-semibold text-slate-900">
              Create Placement Record from Accepted Offer
            </h2>
            <select
              value={selectedOfferId}
              onChange={(e) => setSelectedOfferId(e.target.value)}
              className="w-full border border-slate-300 rounded px-3 py-2 text-sm"
              required
            >
              <option value="">Select Accepted Offer...</option>
              {acceptedOffers.map((o) => (
                <option key={o._id} value={o._id}>
                  {o.offer_number} — {o?.offer_snapshot?.candidate_name || o.student_id} (
                  {o.company_name || o?.offer_snapshot?.company_name} / {o.job_title})
                </option>
              ))}
            </select>
            {selectedOfferObj && (
              <div className="rounded-lg bg-slate-50 p-3 text-xs space-y-1 text-slate-700">
                <div>
                  <span className="font-semibold">Student:</span>{" "}
                  {selectedOfferObj?.offer_snapshot?.candidate_name || selectedOfferObj.student_id}
                </div>
                <div>
                  <span className="font-semibold">Company / Role:</span>{" "}
                  {selectedOfferObj.company_name || selectedOfferObj?.offer_snapshot?.company_name}{" "}
                  — {selectedOfferObj.job_title}
                </div>
                <div>
                  <span className="font-semibold">Package:</span>{" "}
                  {selectedOfferObj?.package_breakdown?.total_ctc ?? selectedOfferObj.ctc ?? 0}{" "}
                  {selectedOfferObj.currency || "INR"}
                </div>
              </div>
            )}
            <select
              value={placementType}
              onChange={(e) => setPlacementType(e.target.value)}
              className="w-full border border-slate-300 rounded px-3 py-2 text-sm"
            >
              {PLACEMENT_TYPE_OPTIONS.map((pt) => (
                <option key={pt.value} value={pt.value}>
                  {pt.label}
                </option>
              ))}
            </select>
            <label className="flex items-center gap-2 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={allowPendingJoining}
                onChange={(e) => setAllowPendingJoining(e.target.checked)}
              />
              Allow creation while joining status is still EXPECTED (creates PENDING_VERIFICATION)
            </label>
            <textarea
              rows={2}
              value={createRemarks}
              onChange={(e) => setCreateRemarks(e.target.value)}
              placeholder="Optional remarks..."
              className="w-full border border-slate-300 rounded px-3 py-2 text-sm"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="px-3 py-1.5 rounded border border-slate-300 text-sm"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={creating || !selectedOfferId}
                className="px-4 py-1.5 rounded bg-indigo-600 text-white text-sm disabled:opacity-50"
              >
                {creating ? "Creating..." : "Create Placement"}
              </button>
            </div>
          </form>
        </div>
      )}

      {historyTarget && (
        <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="font-semibold text-slate-900">Placement History — {historyTarget}</h3>
            <button
              type="button"
              onClick={() => {
                setHistoryTarget("");
                setHistoryItems([]);
              }}
              className="text-xs text-slate-500"
            >
              Close
            </button>
          </div>
          <ul className="space-y-1 text-xs">
            {historyItems.map((ev, idx) => (
              <li key={ev._id || idx} className="border-l-2 border-indigo-400 pl-3 py-1">
                <span className="font-semibold">{ev.event_type}</span> ({ev.previous_status || "NONE"} →{" "}
                {ev.new_status}) by {ev.actor_role}
                {ev.reason ? ` — ${ev.reason}` : ""}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
