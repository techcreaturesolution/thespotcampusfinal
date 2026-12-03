import React, { useEffect, useState } from "react";
import customFetch from "../../utils/customFetch";
import {
  getJoiningStatusBadgeClass,
  JOINING_STATUS_OPTIONS,
  NON_JOINING_REASON_OPTIONS,
  validateJoiningUpdateForm,
} from "../../utils/joiningStatus";

function toDateInput(val) {
  if (!val) return "";
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return "";
  return d.toISOString().slice(0, 10);
}

export default function JoiningDashboardPage() {
  const [rows, setRows] = useState([]);
  const [summary, setSummary] = useState({
    offers_accepted: 0,
    expected: 0,
    deferred: 0,
    joined: 0,
    not_joined: 0,
    verified_joined: 0,
    unverified_joined: 0,
  });
  const [statusFilter, setStatusFilter] = useState("");
  const [verifiedFilter, setVerifiedFilter] = useState("");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [activeRow, setActiveRow] = useState(null);
  const [form, setForm] = useState({
    status: "EXPECTED",
    expected_joining_date: "",
    joining_date: "",
    joining_location: "",
    joining_mode: "ONSITE",
    deferment_reason: "",
    non_joining_reason: "",
    remarks: "",
  });
  const [saving, setSaving] = useState(false);
  const [historyItems, setHistoryItems] = useState([]);
  const [historyOffer, setHistoryOffer] = useState("");

  async function loadDashboard() {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams();
      if (statusFilter) params.set("status", statusFilter);
      if (verifiedFilter !== "") params.set("verified", verifiedFilter);
      if (search.trim()) params.set("search", search.trim());
      const { data } = await customFetch.get(`/offers/joining-status/dashboard?${params.toString()}`);
      setRows(Array.isArray(data?.items) ? data.items : []);
      if (data?.summary) setSummary(data.summary);
    } catch (err) {
      setError(err?.response?.data?.msg || "Failed to load joining dashboard");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadDashboard();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statusFilter, verifiedFilter]);

  function openEditModal(row) {
    setActiveRow(row);
    setForm({
      status: row.status === "NOT_STARTED" ? "EXPECTED" : row.status,
      expected_joining_date: toDateInput(row.expected_joining_date),
      joining_date: toDateInput(row.joining_date),
      joining_location: row.joining_location || "",
      joining_mode: row.joining_mode || "ONSITE",
      deferment_reason: row.deferment_reason || "",
      non_joining_reason: row.non_joining_reason || "",
      remarks: row.remarks || "",
    });
  }

  async function handleSaveUpdate(e) {
    e.preventDefault();
    if (!activeRow || saving) return;
    const validationErr = validateJoiningUpdateForm(form);
    if (validationErr) {
      setError(validationErr);
      return;
    }
    if (["JOINED", "NOT_JOINED", "CANCELLED"].includes(form.status)) {
      const confirmed = window.confirm(
        `Confirm updating ${activeRow.offer_number} joining status to ${form.status}?`,
      );
      if (!confirmed) return;
    }

    setSaving(true);
    setError("");
    try {
      if (!activeRow.joining_status_id) {
        await customFetch.post(`/offers/${activeRow.offer_id}/joining-status`, form);
      } else {
        await customFetch.patch(`/offers/${activeRow.offer_id}/joining-status`, {
          ...form,
          expected_version: activeRow.version,
        });
      }
      setActiveRow(null);
      await loadDashboard();
    } catch (err) {
      setError(err?.response?.data?.msg || "Failed to update joining status");
    } finally {
      setSaving(false);
    }
  }

  async function handleVerify(row, nextVerified) {
    if (saving) return;
    setSaving(true);
    setError("");
    try {
      await customFetch.post(`/offers/${row.offer_id}/joining-status/verify`, {
        verified: nextVerified,
        reason: nextVerified ? "Verified by placement cell" : "Verification revoked for review",
      });
      await loadDashboard();
    } catch (err) {
      setError(err?.response?.data?.msg || "Failed to update verification");
    } finally {
      setSaving(false);
    }
  }

  async function openHistory(row) {
    setHistoryOffer(row.offer_number);
    try {
      const { data } = await customFetch.get(`/offers/${row.offer_id}/joining-status/history`);
      setHistoryItems(Array.isArray(data?.items) ? data.items : []);
    } catch {
      setHistoryItems([]);
    }
  }

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Joining Status &amp; Verification</h1>
        <p className="text-sm text-slate-600">
          Track expected joining dates, deferments, actual joining confirmations, and TPO verification.
        </p>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {error}
        </div>
      )}

      <div className="grid grid-cols-2 md:grid-cols-6 gap-3">
        <div className="rounded-xl border border-slate-200 bg-white p-3">
          <div className="text-xs text-slate-500">Accepted Offers</div>
          <div className="text-xl font-bold">{summary.offers_accepted}</div>
        </div>
        <div className="rounded-xl border border-blue-200 bg-blue-50 p-3">
          <div className="text-xs text-blue-700">Expected</div>
          <div className="text-xl font-bold text-blue-900">{summary.expected}</div>
        </div>
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-3">
          <div className="text-xs text-amber-700">Deferred</div>
          <div className="text-xl font-bold text-amber-900">{summary.deferred}</div>
        </div>
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3">
          <div className="text-xs text-emerald-700">Joined</div>
          <div className="text-xl font-bold text-emerald-900">{summary.joined}</div>
        </div>
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-3">
          <div className="text-xs text-rose-700">Not Joined</div>
          <div className="text-xl font-bold text-rose-900">{summary.not_joined}</div>
        </div>
        <div className="rounded-xl border border-indigo-200 bg-indigo-50 p-3">
          <div className="text-xs text-indigo-700">Verified Joined</div>
          <div className="text-xl font-bold text-indigo-900">{summary.verified_joined}</div>
        </div>
      </div>

      <div className="flex flex-wrap gap-3 items-center bg-white border border-slate-200 rounded-xl p-4">
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search student, company, offer #..."
          className="border border-slate-300 rounded-md px-3 py-1.5 text-sm w-64"
        />
        <button
          type="button"
          onClick={loadDashboard}
          className="px-3 py-1.5 rounded-md bg-slate-800 text-white text-sm"
        >
          Search
        </button>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="border border-slate-300 rounded-md px-2 py-1.5 text-sm"
        >
          <option value="">All Statuses</option>
          {JOINING_STATUS_OPTIONS.map((st) => (
            <option key={st} value={st}>
              {st}
            </option>
          ))}
        </select>
        <select
          value={verifiedFilter}
          onChange={(e) => setVerifiedFilter(e.target.value)}
          className="border border-slate-300 rounded-md px-2 py-1.5 text-sm"
        >
          <option value="">All Verification</option>
          <option value="true">Verified Only</option>
          <option value="false">Unverified Only</option>
        </select>
      </div>

      {loading ? (
        <div className="text-sm text-slate-500">Loading joining records...</div>
      ) : rows.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-slate-500">
          No accepted offers match the selected joining filters.
        </div>
      ) : (
        <div className="rounded-xl border border-slate-200 bg-white overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="p-3">Student &amp; Offer</th>
                <th className="p-3">Company / Role</th>
                <th className="p-3">Status</th>
                <th className="p-3">Expected / Actual Date</th>
                <th className="p-3">Verification</th>
                <th className="p-3">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((row) => (
                <tr key={row.offer_id}>
                  <td className="p-3">
                    <div className="font-medium text-slate-900">{row.student_name || row.student_id}</div>
                    <div className="text-xs text-slate-500">{row.offer_number}</div>
                  </td>
                  <td className="p-3">
                    <div className="font-medium text-slate-800">{row.company_name}</div>
                    <div className="text-xs text-slate-500">{row.job_title}</div>
                  </td>
                  <td className="p-3">
                    <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${getJoiningStatusBadgeClass(row.status)}`}>
                      {row.status}
                    </span>
                    {row.student_reported_joined && !row.verified && (
                      <div className="text-xs text-indigo-600 mt-1">Student reported joined</div>
                    )}
                  </td>
                  <td className="p-3 text-xs text-slate-600">
                    <div>Expected: {row.expected_joining_date ? toDateInput(row.expected_joining_date) : "—"}</div>
                    <div>Joined: {row.joining_date ? toDateInput(row.joining_date) : "—"}</div>
                  </td>
                  <td className="p-3 text-xs">
                    {row.verified ? (
                      <span className="text-emerald-700 font-semibold">Verified</span>
                    ) : (
                      <span className="text-slate-500">Unverified</span>
                    )}
                  </td>
                  <td className="p-3 space-x-2">
                    <button
                      type="button"
                      onClick={() => openEditModal(row)}
                      className="px-2.5 py-1 rounded border border-slate-300 text-xs hover:bg-slate-50"
                    >
                      Update
                    </button>
                    {row.status === "JOINED" && !row.verified && (
                      <button
                        type="button"
                        onClick={() => handleVerify(row, true)}
                        className="px-2.5 py-1 rounded bg-emerald-600 text-white text-xs"
                      >
                        Verify
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => openHistory(row)}
                      className="px-2.5 py-1 rounded border border-indigo-200 text-indigo-700 text-xs"
                    >
                      History
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {activeRow && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center p-4 z-50">
          <form
            onSubmit={handleSaveUpdate}
            className="bg-white rounded-xl max-w-lg w-full p-6 space-y-4 shadow-xl"
          >
            <h2 className="text-lg font-semibold text-slate-900">
              Update Joining Status — {activeRow.offer_number}
            </h2>
            <div className="grid grid-cols-2 gap-3">
              <label className="text-xs text-slate-700">
                Status
                <select
                  value={form.status}
                  onChange={(e) => setForm({ ...form, status: e.target.value })}
                  className="mt-1 w-full border border-slate-300 rounded px-2 py-1.5 text-sm"
                >
                  {JOINING_STATUS_OPTIONS.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-xs text-slate-700">
                Mode
                <select
                  value={form.joining_mode}
                  onChange={(e) => setForm({ ...form, joining_mode: e.target.value })}
                  className="mt-1 w-full border border-slate-300 rounded px-2 py-1.5 text-sm"
                >
                  <option value="ONSITE">ONSITE</option>
                  <option value="HYBRID">HYBRID</option>
                  <option value="REMOTE">REMOTE</option>
                </select>
              </label>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <label className="text-xs text-slate-700">
                Expected Joining Date
                <input
                  type="date"
                  value={form.expected_joining_date}
                  onChange={(e) => setForm({ ...form, expected_joining_date: e.target.value })}
                  className="mt-1 w-full border border-slate-300 rounded px-2 py-1.5 text-sm"
                />
              </label>
              <label className="text-xs text-slate-700">
                Actual Joining Date
                <input
                  type="date"
                  value={form.joining_date}
                  onChange={(e) => setForm({ ...form, joining_date: e.target.value })}
                  className="mt-1 w-full border border-slate-300 rounded px-2 py-1.5 text-sm"
                />
              </label>
            </div>
            {form.status === "DEFERRED" && (
              <label className="block text-xs text-slate-700">
                Deferment Reason
                <input
                  type="text"
                  value={form.deferment_reason}
                  onChange={(e) => setForm({ ...form, deferment_reason: e.target.value })}
                  className="mt-1 w-full border border-slate-300 rounded px-2 py-1.5 text-sm"
                  placeholder="Company postponed onboarding batch"
                />
              </label>
            )}
            {form.status === "NOT_JOINED" && (
              <label className="block text-xs text-slate-700">
                Non-Joining Reason
                <select
                  value={form.non_joining_reason}
                  onChange={(e) => setForm({ ...form, non_joining_reason: e.target.value })}
                  className="mt-1 w-full border border-slate-300 rounded px-2 py-1.5 text-sm"
                >
                  <option value="">Select reason...</option>
                  {NON_JOINING_REASON_OPTIONS.map((r) => (
                    <option key={r.value} value={r.value}>
                      {r.label}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label className="block text-xs text-slate-700">
              Remarks
              <textarea
                rows={2}
                value={form.remarks}
                onChange={(e) => setForm({ ...form, remarks: e.target.value })}
                className="mt-1 w-full border border-slate-300 rounded px-2 py-1.5 text-sm"
              />
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setActiveRow(null)}
                className="px-3 py-1.5 rounded border border-slate-300 text-sm"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-1.5 rounded bg-indigo-600 text-white text-sm disabled:opacity-50"
              >
                {saving ? "Saving..." : "Save Joining Status"}
              </button>
            </div>
          </form>
        </div>
      )}

      {historyOffer && (
        <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="font-semibold text-slate-900">Joining History — {historyOffer}</h3>
            <button
              type="button"
              onClick={() => {
                setHistoryOffer("");
                setHistoryItems([]);
              }}
              className="text-xs text-slate-500 hover:text-slate-800"
            >
              Close
            </button>
          </div>
          {historyItems.length === 0 ? (
            <div className="text-xs text-slate-500">No joining history events recorded yet.</div>
          ) : (
            <ul className="space-y-1.5 text-xs">
              {historyItems.map((ev, idx) => (
                <li key={ev._id || idx} className="border-l-2 border-indigo-400 pl-3 py-1">
                  <span className="font-semibold">{ev.event_type}</span> ({ev.previous_status || "NONE"} →{" "}
                  {ev.new_status}) by {ev.actor_role} •{" "}
                  {ev.timestamp ? new Date(ev.timestamp).toLocaleString() : ""}
                  {ev.reason ? ` — ${ev.reason}` : ""}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
