import React, { useEffect, useState } from "react";
import customFetch from "../../../utils/customFetch";

export default function CalendarIntegrationsPage() {
  const [providers, setProviders] = useState([]);
  const [accounts, setAccounts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [statusMessage, setStatusMessage] = useState("");

  async function fetchData() {
    setLoading(true);
    setError("");
    try {
      const [provRes, accRes] = await Promise.all([
        customFetch.get("/calendar-integrations/providers"),
        customFetch.get("/calendar-integrations/accounts"),
      ]);
      setProviders(provRes?.data?.data || []);
      setAccounts(accRes?.data?.data || []);
    } catch (err) {
      setError(err?.response?.data?.message || "Failed to load calendar integrations");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    fetchData();
  }, []);

  async function handleConnect(providerId) {
    setStatusMessage("");
    try {
      const res = await customFetch.post(`/calendar-integrations/${providerId}/connect`);
      setStatusMessage(`OAuth flow initialized for ${res?.data?.data?.provider} (PKCE enabled).`);
    } catch (err) {
      setStatusMessage(err?.response?.data?.message || "Failed to initialize OAuth connection.");
    }
  }

  return (
    <div className="p-6 max-w-5xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">External Calendar Integrations</h1>
        <p className="text-sm text-slate-600">
          Connect Google Calendar or Microsoft Outlook to synchronize interviews, placement drives, and mentorship sessions.
        </p>
      </div>

      {statusMessage ? <div className="p-3 rounded-lg bg-indigo-50 text-indigo-800 text-sm">{statusMessage}</div> : null}

      {loading ? (
        <div className="text-sm text-slate-500">Loading calendar providers...</div>
      ) : error ? (
        <div className="p-4 rounded-lg bg-red-50 text-red-700 text-sm">{error}</div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {providers.map((p) => (
            <div key={p.id} className="bg-white p-5 rounded-xl border border-slate-200 flex items-center justify-between">
              <div>
                <h2 className="font-semibold text-slate-900">{p.name}</h2>
                <p className="text-xs text-slate-500">Scopes: {(p.scopes || []).join(", ")}</p>
              </div>
              <button
                type="button"
                onClick={() => handleConnect(p.id)}
                className="px-3 py-1.5 bg-indigo-600 text-white rounded-lg text-xs font-medium hover:bg-indigo-700"
              >
                Connect
              </button>
            </div>
          ))}
        </div>
      )}

      <div className="bg-white p-5 rounded-xl border border-slate-200">
        <h2 className="font-semibold text-slate-900 mb-2">Connected Accounts ({accounts.length})</h2>
        {accounts.length === 0 ? (
          <p className="text-sm text-slate-500">No external calendar accounts connected yet.</p>
        ) : (
          <ul className="space-y-2 text-sm text-slate-700">
            {accounts.map((acc) => (
              <li key={acc._id} className="flex items-center justify-between border-b border-slate-100 pb-2">
                <span>
                  {acc.provider} ({acc.provider_account_email || "Primary"}) — {acc.status}
                </span>
                <span className="text-xs text-slate-500">{acc.sync_direction}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
