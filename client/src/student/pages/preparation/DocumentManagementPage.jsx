import React, { useEffect, useState } from "react";
import customFetch from "../../../utils/customFetch";

export default function DocumentManagementPage() {
  const [documents, setDocuments] = useState([]);
  const [categories, setCategories] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [statusMessage, setStatusMessage] = useState("");

  async function fetchData() {
    setLoading(true);
    setError("");
    try {
      const [docsRes, catsRes] = await Promise.all([
        customFetch.get("/documents/me"),
        customFetch.get("/documents/categories"),
      ]);
      setDocuments(docsRes?.data?.data || []);
      setCategories(catsRes?.data?.data || []);
    } catch (err) {
      setError(err?.response?.data?.message || "Failed to load documents");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    fetchData();
  }, []);

  async function handleSubmitForVerification(docId) {
    setStatusMessage("");
    try {
      await customFetch.post(`/documents/${docId}/submit`);
      setStatusMessage("Document submitted for institutional verification.");
      fetchData();
    } catch (err) {
      setStatusMessage(err?.response?.data?.message || "Failed to submit document.");
    }
  }

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Document Management Vault</h1>
        <p className="text-sm text-slate-600">
          Manage your academic, placement, and training documents with version history and verification tracking.
        </p>
      </div>

      {categories.length > 0 ? (
        <div className="flex flex-wrap gap-2">
          {categories.map((cat) => (
            <span key={cat._id} className="px-3 py-1 rounded-full bg-slate-100 text-slate-700 text-xs font-medium">
              {cat.name} ({cat.group})
            </span>
          ))}
        </div>
      ) : null}

      {statusMessage ? <div className="p-3 rounded-lg bg-indigo-50 text-indigo-800 text-sm">{statusMessage}</div> : null}

      {loading ? (
        <div className="text-sm text-slate-500">Loading documents...</div>
      ) : error ? (
        <div className="p-4 rounded-lg bg-red-50 text-red-700 text-sm">{error}</div>
      ) : documents.length === 0 ? (
        <div className="p-6 rounded-xl bg-white border border-slate-200 text-sm text-slate-600">
          No documents uploaded yet.
        </div>
      ) : (
        <div className="space-y-3">
          {documents.map((doc) => (
            <div key={doc._id} className="bg-white p-4 rounded-xl border border-slate-200 flex items-center justify-between">
              <div>
                <h2 className="font-semibold text-slate-900">{doc.title || doc.original_filename}</h2>
                <p className="text-xs text-slate-500">
                  Type: {doc.document_type} • Version: v{doc.version || 1} • Status: {doc.status}
                </p>
              </div>
              <button
                type="button"
                onClick={() => handleSubmitForVerification(doc._id)}
                className="px-3 py-1.5 bg-indigo-600 text-white rounded-lg text-xs font-medium hover:bg-indigo-700"
              >
                Submit for Verification
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
