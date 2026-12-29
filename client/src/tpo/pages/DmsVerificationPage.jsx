import React, { useEffect, useState } from "react";
import { toast } from "react-toastify";
import { FiCheck, FiFileText, FiRefreshCw, FiX } from "react-icons/fi";
import customFetch from "../../utils/customFetch";

export default function DmsVerificationPage() {
  const [analytics, setAnalytics] = useState(null);
  const [queueDocs, setQueueDocs] = useState([]);
  const [expiringDocs, setExpiringDocs] = useState([]);
  const [categories, setCategories] = useState([]);
  const [loading, setLoading] = useState(true);
  const [reasonById, setReasonById] = useState({});
  const [manualDocId, setManualDocId] = useState("");
  const [manualReason, setManualReason] = useState("");

  const loadData = async () => {
    setLoading(true);
    try {
      const [analyticsRes, queueRes, expiringRes, catRes] = await Promise.all([
        customFetch.get("/documents/analytics"),
        customFetch.get("/documents/queue").catch(() => ({ data: { data: [] } })),
        customFetch.get("/documents/expiring?days=365").catch(() => ({ data: { data: [] } })),
        customFetch.get("/documents/categories").catch(() => ({ data: { data: [] } })),
      ]);
      setAnalytics(analyticsRes?.data?.data || analyticsRes?.data || null);
      setQueueDocs(queueRes?.data?.data || []);
      setExpiringDocs(expiringRes?.data?.data || []);
      setCategories(catRes?.data?.data || []);
    } catch (err) {
      toast.error(err?.response?.data?.message || "Failed to load DMS verification data");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleAction = async (docId, action, reasonText = "") => {
    if (!docId?.trim()) {
      toast.error("Document ID is required");
      return;
    }
    try {
      if (action === "verify") {
        await customFetch.post(`/documents/${docId.trim()}/verify`, { remarks: reasonText });
        toast.success("Document verified");
      } else if (action === "reject") {
        await customFetch.post(`/documents/${docId.trim()}/reject`, { reason: reasonText || "Rejected by verifier" });
        toast.success("Document rejected");
      } else {
        await customFetch.post(`/documents/${docId.trim()}/request-correction`, {
          reason: reasonText || "Please upload a corrected document",
        });
        toast.success("Correction requested");
      }
      loadData();
    } catch (err) {
      toast.error(err?.response?.data?.message || "Failed to process document action");
    }
  };

  return (
    <div className="p-4 md:p-6 max-w-6xl mx-auto space-y-5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 flex items-center gap-2">
            <FiFileText className="text-indigo-600" /> DMS Document Verification
          </h1>
          <p className="text-slate-500">
            Review institutional document verifications, expiring records, and correction requests.
          </p>
        </div>
        <button
          type="button"
          onClick={loadData}
          className="px-3 py-1.5 rounded-xl border border-slate-300 bg-white font-bold inline-flex items-center gap-1.5 hover:bg-slate-50"
        >
          <FiRefreshCw /> Refresh
        </button>
      </div>

      {analytics && (
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
          <div className="bg-white rounded-2xl border border-slate-200 p-4">
            <div className="text-slate-500 font-semibold">Submitted</div>
            <div className="text-xl font-bold text-amber-600 mt-1">{analytics.submitted ?? 0}</div>
          </div>
          <div className="bg-white rounded-2xl border border-slate-200 p-4">
            <div className="text-slate-500 font-semibold">Verified</div>
            <div className="text-xl font-bold text-emerald-700 mt-1">{analytics.verified ?? 0}</div>
          </div>
          <div className="bg-white rounded-2xl border border-slate-200 p-4">
            <div className="text-slate-500 font-semibold">Correction Requested</div>
            <div className="text-xl font-bold text-indigo-700 mt-1">{analytics.correctionRequested ?? 0}</div>
          </div>
          <div className="bg-white rounded-2xl border border-slate-200 p-4">
            <div className="text-slate-500 font-semibold">Rejected</div>
            <div className="text-xl font-bold text-rose-700 mt-1">{analytics.rejected ?? 0}</div>
          </div>
          <div className="bg-white rounded-2xl border border-slate-200 p-4">
            <div className="text-slate-500 font-semibold">Active Shares</div>
            <div className="text-xl font-bold text-slate-800 mt-1">{analytics.activeShares ?? 0}</div>
          </div>
        </div>
      )}

      {categories.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {categories.map((cat) => (
            <span key={cat._id} className="px-3 py-1 rounded-full bg-slate-100 text-slate-700 font-semibold">
              {cat.name} ({cat.group})
            </span>
          ))}
        </div>
      )}

      <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
        <h2 className="text-sm font-bold text-slate-900">Pending Verification Queue ({queueDocs.length})</h2>
        {queueDocs.length === 0 ? (
          <p className="text-slate-500">No documents pending verification.</p>
        ) : (
          <div className="space-y-2">
            {queueDocs.map((doc) => (
              <div key={doc._id} className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl border border-slate-200 bg-slate-50">
                <div>
                  <div className="font-semibold text-slate-900">Document ID: {String(doc.document_id)}</div>
                  <div className="text-[11px] text-slate-500">Status: {doc.status}</div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <input
                    type="text"
                    placeholder="Remarks / reason..."
                    value={reasonById[doc.document_id] || ""}
                    onChange={(e) => setReasonById((p) => ({ ...p, [doc.document_id]: e.target.value }))}
                    className="rounded-lg border border-slate-200 px-2 py-1 bg-white"
                  />
                  <button type="button" onClick={() => handleAction(String(doc.document_id), "verify", reasonById[doc.document_id])} className="px-2.5 py-1 rounded bg-emerald-600 text-white font-bold inline-flex items-center gap-1">
                    <FiCheck /> Verify
                  </button>
                  <button type="button" onClick={() => handleAction(String(doc.document_id), "reject", reasonById[doc.document_id])} className="px-2.5 py-1 rounded bg-rose-600 text-white font-bold inline-flex items-center gap-1">
                    <FiX /> Reject
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
        <h2 className="font-bold text-sm text-slate-900">Quick Document Verification by ID</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <input
            type="text"
            placeholder="Document ID"
            value={manualDocId}
            onChange={(e) => setManualDocId(e.target.value)}
            className="px-3 py-2 rounded-xl border border-slate-300"
          />
          <input
            type="text"
            placeholder="Remarks / Reason"
            value={manualReason}
            onChange={(e) => setManualReason(e.target.value)}
            className="px-3 py-2 rounded-xl border border-slate-300"
          />
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => handleAction(manualDocId, "verify", manualReason)}
            className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-bold inline-flex items-center gap-1"
          >
            <FiCheck /> Verify
          </button>
          <button
            type="button"
            onClick={() => handleAction(manualDocId, "correction", manualReason)}
            className="px-3 py-1.5 rounded-lg bg-amber-500 text-white font-bold"
          >
            Request Correction
          </button>
          <button
            type="button"
            onClick={() => handleAction(manualDocId, "reject", manualReason)}
            className="px-3 py-1.5 rounded-lg bg-rose-600 text-white font-bold inline-flex items-center gap-1"
          >
            <FiX /> Reject
          </button>
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
        <h2 className="font-bold text-sm text-slate-900">Expiring &amp; Tracked Verifications</h2>
        {loading ? (
          <div className="text-slate-500 py-4">Loading document records...</div>
        ) : expiringDocs.length === 0 ? (
          <div className="text-slate-500 py-4">No expiring verification records found.</div>
        ) : (
          <div className="space-y-3">
            {expiringDocs.map((doc) => {
              const targetId = doc.document_id || doc._id;
              return (
                <div key={doc._id} className="border border-slate-200 rounded-xl p-3 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="font-bold text-slate-900">Document: {String(targetId)}</div>
                    <div className="text-slate-500">
                      Status: {doc.status} • Expiry: {doc.expiry_date ? new Date(doc.expiry_date).toLocaleDateString() : "N/A"}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      placeholder="Remarks / Reason"
                      value={reasonById[targetId] || ""}
                      onChange={(e) => setReasonById((prev) => ({ ...prev, [targetId]: e.target.value }))}
                      className="px-2.5 py-1 rounded-lg border border-slate-200"
                    />
                    <button
                      type="button"
                      onClick={() => handleAction(targetId, "verify", reasonById[targetId] || "")}
                      className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-bold"
                    >
                      Verify
                    </button>
                    <button
                      type="button"
                      onClick={() => handleAction(targetId, "correction", reasonById[targetId] || "")}
                      className="px-2.5 py-1 rounded-lg bg-amber-500 text-white font-bold"
                    >
                      Correction
                    </button>
                    <button
                      type="button"
                      onClick={() => handleAction(targetId, "reject", reasonById[targetId] || "")}
                      className="px-2.5 py-1 rounded-lg bg-rose-600 text-white font-bold"
                    >
                      Reject
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
