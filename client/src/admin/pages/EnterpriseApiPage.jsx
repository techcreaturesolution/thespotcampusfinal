import React, { useEffect, useState } from "react";
import customFetch from "../../utils/customFetch";

export default function EnterpriseApiPage() {
  const [clients, setClients] = useState([]);
  const [analytics, setAnalytics] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [name, setName] = useState("");
  const [statusMessage, setStatusMessage] = useState("");

  async function fetchData() {
    setLoading(true);
    setError("");
    try {
      const [clientsRes, analyticsRes] = await Promise.all([
        customFetch.get("/enterprise-api/clients"),
        customFetch.get("/enterprise-api/analytics"),
      ]);
      setClients(clientsRes?.data?.data || []);
      setAnalytics(analyticsRes?.data?.data || null);
    } catch (err) {
      setError(err?.response?.data?.message || "Failed to load enterprise API data");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    fetchData();
  }, []);

  async function handleCreateClient(e) {
    e.preventDefault();
    setStatusMessage("");
    try {
      await customFetch.post("/enterprise-api/clients", { name: name.trim() });
      setName("");
      setStatusMessage("API client registered in PENDING state.");
      fetchData();
    } catch (err) {
      setStatusMessage(err?.response?.data?.message || "Failed to register API client.");
    }
  }

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Enterprise API Management</h1>
        <p className="text-sm text-slate-600">
          Manage enterprise API clients, scoped credentials, rate limits, webhooks, and API lifecycle governance.
        </p>
      </div>

      {analytics ? (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <div className="bg-white p-4 rounded-xl border border-slate-200">
            <div className="text-xs text-slate-500">Total Clients</div>
            <div className="text-xl font-bold text-slate-900">{analytics.totalClients}</div>
          </div>
          <div className="bg-white p-4 rounded-xl border border-slate-200">
            <div className="text-xs text-slate-500">Active Clients</div>
            <div className="text-xl font-bold text-slate-900">{analytics.activeClients}</div>
          </div>
          <div className="bg-white p-4 rounded-xl border border-slate-200">
            <div className="text-xs text-slate-500">Active Credentials</div>
            <div className="text-xl font-bold text-slate-900">{analytics.activeCredentials}</div>
          </div>
          <div className="bg-white p-4 rounded-xl border border-slate-200">
            <div className="text-xs text-slate-500">Active Webhooks</div>
            <div className="text-xl font-bold text-slate-900">{analytics.activeWebhooks}</div>
          </div>
        </div>
      ) : null}

      <form onSubmit={handleCreateClient} className="bg-white p-4 rounded-xl border border-slate-200 flex gap-3">
        <input
          type="text"
          required
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="API client name"
          className="flex-1 px-3 py-2 border border-slate-300 rounded-lg text-sm"
        />
        <button
          type="submit"
          className="px-4 py-2 bg-indigo-600 text-white rounded-lg text-sm font-medium hover:bg-indigo-700"
        >
          Register API Client
        </button>
      </form>

      {statusMessage ? <div className="p-3 rounded-lg bg-indigo-50 text-indigo-800 text-sm">{statusMessage}</div> : null}

      {loading ? (
        <div className="text-sm text-slate-500">Loading API clients...</div>
      ) : error ? (
        <div className="p-4 rounded-lg bg-red-50 text-red-700 text-sm">{error}</div>
      ) : clients.length === 0 ? (
        <div className="p-6 rounded-xl bg-white border border-slate-200 text-sm text-slate-600">
          No enterprise API clients registered yet.
        </div>
      ) : (
        <div className="space-y-3">
          {clients.map((c) => (
            <div key={c._id} className="bg-white p-4 rounded-xl border border-slate-200 flex items-center justify-between">
              <div>
                <h2 className="font-semibold text-slate-900">{c.name}</h2>
                <p className="text-xs text-slate-500">
                  Env: {c.environment} • Rate Limit: {c.rate_limit_per_minute}/min
                </p>
              </div>
              <span className="px-2.5 py-1 rounded-full text-xs font-medium bg-slate-100 text-slate-800">
                {c.status}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
