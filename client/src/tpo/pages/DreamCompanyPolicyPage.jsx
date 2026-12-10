import React, { useEffect, useState } from "react";
import customFetch from "../../utils/customFetch";
import {
  describeDreamPolicy,
  DREAM_POLICY_JOB_SCOPES,
  validateDreamPolicyForm,
} from "../../utils/dreamCompanyPolicy";

function toDateInput(val) {
  if (!val) return "";
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return "";
  return d.toISOString().slice(0, 10);
}

const INITIAL_POLICY_FORM = {
  policy_name: "",
  description: "",
  job_scope: "FULL_TIME_ONLY",
  effective_from: "",
  effective_to: "",
  allow_dream_after_normal_accept: true,
  allow_super_dream_after_dream_accept: true,
  block_lower_priority_after_dream_accept: true,
  block_new_offers_after_dream_joined: true,
  package_threshold_enabled: false,
  package_threshold_ctc: 0,
  super_dream_package_threshold_enabled: false,
  super_dream_package_threshold_ctc: 0,
};

export default function DreamCompanyPolicyPage() {
  const [policies, setPolicies] = useState([]);
  const [dreamCompanies, setDreamCompanies] = useState([]);
  const [companiesMaster, setCompaniesMaster] = useState([]);
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [editingPolicyId, setEditingPolicyId] = useState("");
  const [policyForm, setPolicyForm] = useState(INITIAL_POLICY_FORM);

  const [assignForm, setAssignForm] = useState({
    policy_id: "",
    company_id: "",
    classification: "DREAM_COMPANY",
    priority: 1,
  });

  async function loadAll() {
    setLoading(true);
    setError("");
    try {
      const [polRes, dcRes, repRes, compRes] = await Promise.all([
        customFetch.get("/placement-policy"),
        customFetch.get("/placement-policy/companies"),
        customFetch.get("/placement-policy/report"),
        customFetch.get("/companies?limit=50").catch(() => ({ data: { items: [] } })),
      ]);
      const polList = Array.isArray(polRes?.data?.items) ? polRes.data.items : [];
      setPolicies(polList);
      setDreamCompanies(Array.isArray(dcRes?.data?.items) ? dcRes.data.items : []);
      setReport(repRes?.data?.report || null);
      const compList = compRes?.data?.items || compRes?.data?.companies;
      setCompaniesMaster(Array.isArray(compList) ? compList : []);
      if (polList[0]?._id && !assignForm.policy_id) {
        setAssignForm((prev) => ({ ...prev, policy_id: polList[0]._id }));
      }
    } catch (err) {
      setError(err?.response?.data?.msg || "Failed to load Dream / Super Dream Policy data");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function startEditPolicy(policy) {
    const r = policy.rules || {};
    setEditingPolicyId(policy._id);
    setPolicyForm({
      policy_name: policy.policy_name || "",
      description: policy.description || "",
      job_scope: policy.job_scope || "FULL_TIME_ONLY",
      effective_from: toDateInput(policy.effective_from),
      effective_to: toDateInput(policy.effective_to),
      allow_dream_after_normal_accept: Boolean(r.allow_dream_after_normal_accept ?? true),
      allow_super_dream_after_dream_accept: Boolean(r.allow_super_dream_after_dream_accept ?? true),
      block_lower_priority_after_dream_accept: Boolean(
        r.block_lower_priority_after_dream_accept ?? true,
      ),
      block_new_offers_after_dream_joined: Boolean(r.block_new_offers_after_dream_joined ?? true),
      package_threshold_enabled: Boolean(r.package_threshold_enabled ?? false),
      package_threshold_ctc: Number(r.package_threshold_ctc || 0),
      super_dream_package_threshold_enabled: Boolean(
        r.super_dream_package_threshold_enabled ?? false,
      ),
      super_dream_package_threshold_ctc: Number(r.super_dream_package_threshold_ctc || 0),
    });
  }

  async function handleSavePolicy(e) {
    e.preventDefault();
    const validationErr = validateDreamPolicyForm(policyForm);
    if (validationErr) {
      setError(validationErr);
      return;
    }
    setSaving(true);
    setError("");
    const payload = {
      policy_name: policyForm.policy_name,
      description: policyForm.description,
      job_scope: policyForm.job_scope,
      effective_from: policyForm.effective_from || null,
      effective_to: policyForm.effective_to || null,
      rules: {
        allow_dream_after_normal_accept: policyForm.allow_dream_after_normal_accept,
        allow_super_dream_after_dream_accept: policyForm.allow_super_dream_after_dream_accept,
        block_lower_priority_after_dream_accept: policyForm.block_lower_priority_after_dream_accept,
        block_new_offers_after_dream_joined: policyForm.block_new_offers_after_dream_joined,
        package_threshold_enabled: policyForm.package_threshold_enabled,
        package_threshold_ctc: Number(policyForm.package_threshold_ctc || 0),
        super_dream_package_threshold_enabled: policyForm.super_dream_package_threshold_enabled,
        super_dream_package_threshold_ctc: Number(policyForm.super_dream_package_threshold_ctc || 0),
      },
    };
    try {
      if (editingPolicyId) {
        await customFetch.put(`/placement-policy/${editingPolicyId}`, payload);
      } else {
        await customFetch.post("/placement-policy", payload);
      }
      setEditingPolicyId("");
      setPolicyForm(INITIAL_POLICY_FORM);
      await loadAll();
    } catch (err) {
      setError(err?.response?.data?.msg || "Failed to save policy");
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleActivation(policy) {
    setSaving(true);
    setError("");
    try {
      const action = policy.status === "ACTIVE" ? "deactivate" : "activate";
      await customFetch.post(`/placement-policy/${policy._id}/${action}`);
      await loadAll();
    } catch (err) {
      setError(err?.response?.data?.msg || "Failed to update policy status");
    } finally {
      setSaving(false);
    }
  }

  async function handleAssignCompany(e) {
    e.preventDefault();
    if (!assignForm.policy_id || !assignForm.company_id) {
      setError("Select both a policy and a company.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      await customFetch.post("/placement-policy/companies", assignForm);
      await loadAll();
    } catch (err) {
      setError(err?.response?.data?.msg || "Failed to assign dream company");
    } finally {
      setSaving(false);
    }
  }

  async function handleRemoveCompany(companyId) {
    setSaving(true);
    setError("");
    try {
      await customFetch.delete(`/placement-policy/companies/${companyId}`);
      await loadAll();
    } catch (err) {
      setError(err?.response?.data?.msg || "Failed to remove dream company");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Dream &amp; Super Dream Company Policy</h1>
        <p className="text-sm text-slate-600">
          Configure institute-specific Dream and Super Dream rules, priority tiers, package
          thresholds, effective dates, and multiple-offer acceptance restrictions.
        </p>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {report && (
        <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-xs text-slate-500">Dream / Super Dream</div>
            <div className="text-2xl font-bold">
              {report.total_dream_companies} / {report.total_super_dream_companies || 0}
            </div>
          </div>
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4">
            <div className="text-xs text-emerald-700">Dream Accepted</div>
            <div className="text-2xl font-bold text-emerald-900">{report.dream_offers_accepted}</div>
          </div>
          <div className="rounded-xl border border-purple-200 bg-purple-50 p-4">
            <div className="text-xs text-purple-700">Super Dream Accepted</div>
            <div className="text-2xl font-bold text-purple-900">
              {report.super_dream_offers_accepted || 0}
            </div>
          </div>
          <div className="rounded-xl border border-indigo-200 bg-indigo-50 p-4">
            <div className="text-xs text-indigo-700">Dream / Super Joined</div>
            <div className="text-2xl font-bold text-indigo-900">
              {report.dream_offers_joined} / {report.super_dream_offers_joined || 0}
            </div>
          </div>
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-4">
            <div className="text-xs text-amber-700">Blocks / Overrides</div>
            <div className="text-2xl font-bold text-amber-900">
              {report.dream_company_acceptance_restrictions} / {report.policy_overrides}
            </div>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <form
          onSubmit={handleSavePolicy}
          className="rounded-xl border border-slate-200 bg-white p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold text-slate-900">
              {editingPolicyId ? "Edit Policy" : "Create Policy"}
            </h2>
            {editingPolicyId && (
              <button
                type="button"
                onClick={() => {
                  setEditingPolicyId("");
                  setPolicyForm(INITIAL_POLICY_FORM);
                }}
                className="text-xs text-slate-500 hover:text-slate-800"
              >
                Cancel Edit
              </button>
            )}
          </div>
          <input
            type="text"
            placeholder="Policy Name (e.g. 2026 Placement Dream Policy)"
            value={policyForm.policy_name}
            onChange={(e) => setPolicyForm({ ...policyForm, policy_name: e.target.value })}
            className="w-full border border-slate-300 rounded px-3 py-2 text-sm"
          />
          <textarea
            rows={2}
            placeholder="Policy description..."
            value={policyForm.description}
            onChange={(e) => setPolicyForm({ ...policyForm, description: e.target.value })}
            className="w-full border border-slate-300 rounded px-3 py-2 text-sm"
          />
          <select
            value={policyForm.job_scope}
            onChange={(e) => setPolicyForm({ ...policyForm, job_scope: e.target.value })}
            className="w-full border border-slate-300 rounded px-3 py-2 text-sm"
          >
            {DREAM_POLICY_JOB_SCOPES.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>
          <div className="grid grid-cols-2 gap-3">
            <label className="text-xs text-slate-600">
              Effective From
              <input
                type="date"
                value={policyForm.effective_from}
                onChange={(e) => setPolicyForm({ ...policyForm, effective_from: e.target.value })}
                className="mt-1 w-full border border-slate-300 rounded px-2 py-1.5 text-sm"
              />
            </label>
            <label className="text-xs text-slate-600">
              Effective To
              <input
                type="date"
                value={policyForm.effective_to}
                onChange={(e) => setPolicyForm({ ...policyForm, effective_to: e.target.value })}
                className="mt-1 w-full border border-slate-300 rounded px-2 py-1.5 text-sm"
              />
            </label>
          </div>
          <div className="space-y-2 text-sm text-slate-700">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={policyForm.allow_dream_after_normal_accept}
                onChange={(e) =>
                  setPolicyForm({ ...policyForm, allow_dream_after_normal_accept: e.target.checked })
                }
              />
              Allow Dream offer to supersede an accepted Normal offer
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={policyForm.allow_super_dream_after_dream_accept}
                onChange={(e) =>
                  setPolicyForm({
                    ...policyForm,
                    allow_super_dream_after_dream_accept: e.target.checked,
                  })
                }
              />
              Allow Super Dream offer to supersede an accepted Dream offer
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={policyForm.block_lower_priority_after_dream_accept}
                onChange={(e) =>
                  setPolicyForm({
                    ...policyForm,
                    block_lower_priority_after_dream_accept: e.target.checked,
                  })
                }
              />
              Block lower-priority offers after Dream offer acceptance
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={policyForm.package_threshold_enabled}
                onChange={(e) =>
                  setPolicyForm({ ...policyForm, package_threshold_enabled: e.target.checked })
                }
              />
              Qualify offers above CTC threshold as Dream Company
            </label>
            {policyForm.package_threshold_enabled && (
              <input
                type="number"
                placeholder="Dream CTC Threshold (INR)"
                value={policyForm.package_threshold_ctc}
                onChange={(e) =>
                  setPolicyForm({ ...policyForm, package_threshold_ctc: e.target.value })
                }
                className="w-full border border-slate-300 rounded px-3 py-1.5 text-sm"
              />
            )}
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={policyForm.super_dream_package_threshold_enabled}
                onChange={(e) =>
                  setPolicyForm({
                    ...policyForm,
                    super_dream_package_threshold_enabled: e.target.checked,
                  })
                }
              />
              Qualify offers above Super Dream CTC threshold
            </label>
            {policyForm.super_dream_package_threshold_enabled && (
              <input
                type="number"
                placeholder="Super Dream CTC Threshold (INR)"
                value={policyForm.super_dream_package_threshold_ctc}
                onChange={(e) =>
                  setPolicyForm({
                    ...policyForm,
                    super_dream_package_threshold_ctc: e.target.value,
                  })
                }
                className="w-full border border-slate-300 rounded px-3 py-1.5 text-sm"
              />
            )}
          </div>
          <button
            type="submit"
            disabled={saving}
            className="px-4 py-2 rounded-lg bg-indigo-600 text-white text-sm font-medium disabled:opacity-50"
          >
            {editingPolicyId ? "Save Policy Update" : "Create Policy"}
          </button>
        </form>

        <form
          onSubmit={handleAssignCompany}
          className="rounded-xl border border-slate-200 bg-white p-5 space-y-4"
        >
          <h2 className="text-lg font-semibold text-slate-900">Designate Dream / Super Dream Company</h2>
          <select
            value={assignForm.policy_id}
            onChange={(e) => setAssignForm({ ...assignForm, policy_id: e.target.value })}
            className="w-full border border-slate-300 rounded px-3 py-2 text-sm"
          >
            <option value="">Select Policy...</option>
            {policies.map((p) => (
              <option key={p._id} value={p._id}>
                {p.policy_name} (v{p.version} - {p.status})
              </option>
            ))}
          </select>
          <select
            value={assignForm.company_id}
            onChange={(e) => setAssignForm({ ...assignForm, company_id: e.target.value })}
            className="w-full border border-slate-300 rounded px-3 py-2 text-sm"
          >
            <option value="">Select Company from Master...</option>
            {companiesMaster.map((c) => (
              <option key={c._id} value={c._id}>
                {c.company_name || c.display_name}
              </option>
            ))}
          </select>
          <div className="grid grid-cols-2 gap-3">
            <select
              value={assignForm.classification}
              onChange={(e) => setAssignForm({ ...assignForm, classification: e.target.value })}
              className="border border-slate-300 rounded px-3 py-2 text-sm"
            >
              <option value="DREAM_COMPANY">DREAM_COMPANY</option>
              <option value="SUPER_DREAM">SUPER_DREAM</option>
            </select>
            <input
              type="number"
              min={1}
              value={assignForm.priority}
              onChange={(e) => setAssignForm({ ...assignForm, priority: Number(e.target.value) })}
              placeholder="Priority (1 = Highest)"
              className="border border-slate-300 rounded px-3 py-2 text-sm"
            />
          </div>
          <button
            type="submit"
            disabled={saving}
            className="px-4 py-2 rounded-lg bg-slate-900 text-white text-sm font-medium disabled:opacity-50"
          >
            Assign Company Classification
          </button>
        </form>
      </div>

      {loading ? (
        <div className="text-sm text-slate-500">Loading policies...</div>
      ) : (
        <div className="space-y-4">
          <h2 className="text-lg font-semibold text-slate-900">Institute Policies</h2>
          {policies.map((policy) => (
            <div
              key={policy._id}
              className="rounded-xl border border-slate-200 bg-white p-4 flex flex-wrap items-center justify-between gap-4"
            >
              <div>
                <div className="font-semibold text-slate-900">
                  {policy.policy_name}{" "}
                  <span className="text-xs px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">
                    v{policy.version} • {policy.status}
                  </span>
                </div>
                <div className="text-xs text-slate-600 mt-1">{describeDreamPolicy(policy)}</div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => startEditPolicy(policy)}
                  className="px-3 py-1.5 rounded border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Edit
                </button>
                <button
                  type="button"
                  onClick={() => handleToggleActivation(policy)}
                  className={`px-3 py-1.5 rounded text-xs font-medium ${
                    policy.status === "ACTIVE"
                      ? "bg-amber-100 text-amber-800"
                      : "bg-emerald-600 text-white"
                  }`}
                >
                  {policy.status === "ACTIVE" ? "Deactivate" : "Activate"}
                </button>
              </div>
            </div>
          ))}

          {dreamCompanies.length > 0 && (
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <h3 className="font-semibold text-slate-900 mb-2">Designated Companies</h3>
              <ul className="divide-y divide-slate-100 text-sm">
                {dreamCompanies.map((dc) => (
                  <li key={dc._id} className="py-2 flex items-center justify-between">
                    <span>
                      Company ID: {dc.company_id} • {dc.classification} (Priority {dc.priority})
                    </span>
                    <button
                      type="button"
                      onClick={() => handleRemoveCompany(dc.company_id)}
                      className="text-xs text-rose-600 hover:underline"
                    >
                      Remove
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
