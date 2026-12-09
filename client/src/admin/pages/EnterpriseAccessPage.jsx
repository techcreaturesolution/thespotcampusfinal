import React, { useEffect, useState } from "react";
import customFetch from "../../utils/customFetch";

export default function EnterpriseAccessPage() {
  const [roles, setRoles] = useState([]);
  const [policies, setPolicies] = useState([]);
  const [delegations, setDelegations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    async function load() {
      setLoading(true);
      setError("");
      try {
        const [rolesRes, policiesRes, delRes] = await Promise.all([
          customFetch.get("/enterprise-access/roles"),
          customFetch.get("/enterprise-access/policies"),
          customFetch.get("/enterprise-access/delegations"),
        ]);
        setRoles(rolesRes?.data?.data || []);
        setPolicies(policiesRes?.data?.data || []);
        setDelegations(delRes?.data?.data || []);
      } catch (err) {
        setError(err?.response?.data?.message || "Failed to load enterprise access management");
      } finally {
        setLoading(false);
      }
    }
    load();
  }, []);

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Enterprise Access Management</h1>
        <p className="text-sm text-slate-600">
          Centralized RBAC, access policies, temporary delegations, access reviews, and security audit logs.
        </p>
      </div>

      {loading ? (
        <div className="text-sm text-slate-500">Loading access management...</div>
      ) : error ? (
        <div className="p-4 rounded-lg bg-red-50 text-red-700 text-sm">{error}</div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="bg-white p-5 rounded-xl border border-slate-200">
            <div className="text-xs text-slate-500 uppercase">Configured Role Mappings</div>
            <div className="text-2xl font-bold text-slate-900 mt-1">{roles.length}</div>
          </div>
          <div className="bg-white p-5 rounded-xl border border-slate-200">
            <div className="text-xs text-slate-500 uppercase">Access Policy Versions</div>
            <div className="text-2xl font-bold text-slate-900 mt-1">{policies.length}</div>
          </div>
          <div className="bg-white p-5 rounded-xl border border-slate-200">
            <div className="text-xs text-slate-500 uppercase">Temporary Delegations</div>
            <div className="text-2xl font-bold text-slate-900 mt-1">{delegations.length}</div>
          </div>
        </div>
      )}
    </div>
  );
}
