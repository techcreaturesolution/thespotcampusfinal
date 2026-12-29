import React, { useEffect, useState } from "react";
import { toast } from "react-toastify";
import { FiCheckCircle, FiEdit2, FiEye, FiLayers, FiPlus, FiPower } from "react-icons/fi";
import customFetch from "../../utils/customFetch";
import { hasAllowedRole } from "../../common/utils/roleUtils";

const EMPTY_FORM = {
  name: "",
  code: "",
  description: "",
  category_key: "APTITUDE",
  data_source: "APTITUDE_EXAM",
  weight: 25,
  min_score: 0,
  max_score: 100,
  calculation_method: "BEST_ATTEMPT",
  normalization_method: "PERCENTAGE",
  min_required_attempts: 1,
  attempt_selection_rule: "BEST",
  is_mandatory: false,
  display_order: 1,
};

const ScoreComponentManager = ({ userRole = "College" }) => {
  const canManage = hasAllowedRole(userRole, ["Admin", "College", "TPO", "Academic & Training Coordinator"]);
  const [components, setComponents] = useState([]);
  const [compatibleMethods, setCompatibleMethods] = useState({});
  const [dataSources, setDataSources] = useState([]);
  const [categoryFilter, setCategoryFilter] = useState("");
  const [validation, setValidation] = useState(null);
  const [loading, setLoading] = useState(true);
  const [editingId, setEditingId] = useState(null);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [details, setDetails] = useState(null);
  const [previewResult, setPreviewResult] = useState(null);
  const [sampleInput, setSampleInput] = useState("72, 85, 90");

  const loadComponents = async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (categoryFilter) qs.set("category_key", categoryFilter);
      const [listRes, valRes] = await Promise.all([
        customFetch.get(`/readiness/components?${qs.toString()}`),
        customFetch.post("/readiness/components/validate", { category_key: categoryFilter || null }).catch(() => ({ data: null })),
      ]);
      setComponents(listRes.data?.components || []);
      setCompatibleMethods(listRes.data?.compatible_methods || {});
      setDataSources(listRes.data?.data_sources || []);
      setValidation(valRes.data || null);
    } catch {
      toast.error("Failed to load score components");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadComponents();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [categoryFilter]);

  const handleSave = async (e) => {
    e.preventDefault();
    try {
      if (editingId) {
        await customFetch.put(`/readiness/components/${editingId}`, form);
        toast.success("Score component updated");
      } else {
        await customFetch.post("/readiness/components", form);
        toast.success("Score component created");
      }
      setShowForm(false);
      setEditingId(null);
      setForm(EMPTY_FORM);
      await loadComponents();
    } catch (err) {
      toast.error(err?.response?.data?.msg || "Failed to save score component");
    }
  };

  const handleToggleStatus = async (comp) => {
    try {
      await customFetch.patch(`/readiness/components/${comp._id}/status`, {
        is_enabled: !comp.is_enabled,
      });
      toast.success(`Component ${comp.is_enabled ? "deactivated" : "activated"}`);
      await loadComponents();
    } catch (err) {
      toast.error(err?.response?.data?.msg || "Failed to toggle component status");
    }
  };

  const handleViewDetails = async (comp) => {
    if (String(comp._id).startsWith("default_")) {
      setDetails({ component: comp, history: [] });
      return;
    }
    try {
      const { data } = await customFetch.get(`/readiness/components/${comp._id}`);
      setDetails(data);
    } catch (err) {
      toast.error(err?.response?.data?.msg || "Failed to load component details");
    }
  };

  const handlePreview = async (comp) => {
    try {
      const nums = sampleInput
        .split(",")
        .map((s) => Number(s.trim()))
        .filter((n) => Number.isFinite(n));
      const { data } = await customFetch.post("/readiness/components/preview", {
        component: comp,
        sample_records: nums,
      });
      setPreviewResult(data.preview || null);
    } catch (err) {
      toast.error(err?.response?.data?.msg || "Preview calculation failed");
    }
  };

  const allowedMethods = compatibleMethods[form.data_source] || [form.calculation_method];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="text-base font-bold text-slate-900 flex items-center gap-2">
            <FiLayers className="text-indigo-600" /> Configurable Score Components
          </h4>
          <p className="text-xs text-slate-500">
            Configure individual scoring components, data sources, calculation methods, and category weight splits.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs"
          >
            <option value="">All Categories</option>
            {["APTITUDE", "TECHNICAL", "CODING", "COMMUNICATION", "TRAINING", "INTERVIEW", "ACADEMIC", "PLACEMENT_PREPARATION"].map((k) => (
              <option key={k} value={k}>{k}</option>
            ))}
          </select>
          {canManage && (
            <button
              type="button"
              onClick={() => {
                setEditingId(null);
                setForm(EMPTY_FORM);
                setShowForm((v) => !v);
              }}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-indigo-600 text-white text-xs font-bold"
            >
              <FiPlus /> {showForm ? "Close Form" : "Add Component"}
            </button>
          )}
        </div>
      </div>

      {validation && !validation.valid && (
        <div className="p-3 rounded-xl border border-amber-200 bg-amber-50 text-xs text-amber-800 space-y-1">
          <p className="font-bold">Component Weight Validation Warnings:</p>
          {(validation.errors || []).map((err, i) => (
            <p key={i}>• {err}</p>
          ))}
        </div>
      )}

      {showForm && canManage && (
        <form onSubmit={handleSave} className="p-4 rounded-xl border border-slate-200 bg-slate-50 space-y-3 text-xs">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <input
              required
              placeholder="Component Name"
              value={form.name}
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
              className="border border-slate-200 rounded-lg px-2.5 py-1.5 bg-white"
            />
            <input
              required
              placeholder="Unique Code (e.g. APT_QUANT)"
              value={form.code}
              onChange={(e) => setForm((f) => ({ ...f, code: e.target.value.toUpperCase() }))}
              className="border border-slate-200 rounded-lg px-2.5 py-1.5 bg-white"
            />
            <select
              value={form.category_key}
              onChange={(e) => setForm((f) => ({ ...f, category_key: e.target.value }))}
              className="border border-slate-200 rounded-lg px-2.5 py-1.5 bg-white"
            >
              {["APTITUDE", "TECHNICAL", "CODING", "COMMUNICATION", "TRAINING", "INTERVIEW", "ACADEMIC", "PLACEMENT_PREPARATION"].map((k) => (
                <option key={k} value={k}>{k}</option>
              ))}
            </select>
            <select
              value={form.data_source}
              onChange={(e) => {
                const ds = e.target.value;
                const methods = compatibleMethods[ds] || [];
                setForm((f) => ({
                  ...f,
                  data_source: ds,
                  calculation_method: methods[0] || f.calculation_method,
                }));
              }}
              className="border border-slate-200 rounded-lg px-2.5 py-1.5 bg-white"
            >
              {(dataSources.length ? dataSources : ["APTITUDE_EXAM", "PREP_MOCK_TEST", "CODING_PRACTICE", "TRAINING_ASSESSMENT", "TRAINING_ATTENDANCE", "TRAINING_COMPLETION", "ASSIGNMENT", "INTERVIEW_FEEDBACK", "ACADEMIC_PROFILE"]).map((ds) => (
                <option key={ds} value={ds}>{ds}</option>
              ))}
            </select>
            <select
              value={form.calculation_method}
              onChange={(e) => setForm((f) => ({ ...f, calculation_method: e.target.value }))}
              className="border border-slate-200 rounded-lg px-2.5 py-1.5 bg-white"
            >
              {allowedMethods.map((m) => (
                <option key={m} value={m}>{m}</option>
              ))}
            </select>
            <input
              type="number"
              min="0"
              max="100"
              step="0.5"
              placeholder="Weight %"
              value={form.weight}
              onChange={(e) => setForm((f) => ({ ...f, weight: Number(e.target.value) }))}
              className="border border-slate-200 rounded-lg px-2.5 py-1.5 bg-white"
            />
          </div>
          <div className="flex items-center justify-between">
            <label className="inline-flex items-center gap-1.5 text-slate-700">
              <input
                type="checkbox"
                checked={Boolean(form.is_mandatory)}
                onChange={(e) => setForm((f) => ({ ...f, is_mandatory: e.target.checked }))}
              />
              Mandatory Component
            </label>
            <button type="submit" className="px-4 py-1.5 rounded-lg bg-emerald-600 text-white font-bold">
              {editingId ? "Update Component" : "Create Component"}
            </button>
          </div>
        </form>
      )}

      <div className="flex items-center gap-2 text-xs">
        <span className="font-semibold text-slate-600">Preview Sample Scores:</span>
        <input
          value={sampleInput}
          onChange={(e) => setSampleInput(e.target.value)}
          className="border border-slate-200 rounded-lg px-2 py-1 w-48"
          placeholder="72, 85, 90"
        />
        {previewResult && (
          <span className="px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-700 font-semibold">
            Preview ({previewResult.component_name}): {previewResult.calculated_score ?? "N/A"} [Not Saved]
          </span>
        )}
      </div>

      {loading ? (
        <p className="text-xs text-slate-500">Loading score components...</p>
      ) : (
        <div className="overflow-x-auto border border-slate-200 rounded-xl">
          <table className="min-w-full text-xs">
            <thead className="bg-slate-50 text-slate-600">
              <tr>
                <th className="text-left px-3 py-2">Component</th>
                <th className="text-left px-3 py-2">Code</th>
                <th className="text-left px-3 py-2">Category</th>
                <th className="text-left px-3 py-2">Data Source</th>
                <th className="text-left px-3 py-2">Weight</th>
                <th className="text-left px-3 py-2">Method</th>
                <th className="text-left px-3 py-2">Status</th>
                <th className="text-left px-3 py-2">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {components.map((c) => (
                <tr key={c._id || c.code}>
                  <td className="px-3 py-2 font-semibold text-slate-800">{c.name}</td>
                  <td className="px-3 py-2 font-mono text-slate-600">{c.code}</td>
                  <td className="px-3 py-2">{c.category_key}</td>
                  <td className="px-3 py-2">{c.data_source}</td>
                  <td className="px-3 py-2 font-bold">{c.weight}%</td>
                  <td className="px-3 py-2">{c.calculation_method}</td>
                  <td className="px-3 py-2">
                    <span className={`px-2 py-0.5 rounded-full font-semibold ${c.is_enabled !== false ? "bg-emerald-100 text-emerald-700" : "bg-slate-100 text-slate-500"}`}>
                      {c.is_enabled !== false ? "Active" : "Inactive"}
                    </span>
                  </td>
                  <td className="px-3 py-2 flex items-center gap-2">
                    <button type="button" onClick={() => handlePreview(c)} title="Preview" className="text-indigo-600 hover:underline inline-flex items-center gap-0.5">
                      <FiCheckCircle /> Preview
                    </button>
                    <button type="button" onClick={() => handleViewDetails(c)} title="Details" className="text-slate-600 hover:underline inline-flex items-center gap-0.5">
                      <FiEye /> Details
                    </button>
                    {canManage && !String(c._id).startsWith("default_") && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingId(c._id);
                            setForm({ ...EMPTY_FORM, ...c });
                            setShowForm(true);
                          }}
                          className="text-amber-600 hover:underline inline-flex items-center gap-0.5"
                        >
                          <FiEdit2 /> Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => handleToggleStatus(c)}
                          className="text-rose-600 hover:underline inline-flex items-center gap-0.5"
                        >
                          <FiPower /> {c.is_enabled !== false ? "Disable" : "Enable"}
                        </button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {details && (
        <div className="p-3 rounded-xl border border-slate-200 bg-slate-50 text-xs space-y-1">
          <div className="flex items-center justify-between">
            <p className="font-bold text-slate-800">
              {details.component.name} ({details.component.code}) — Version {details.component.config_version || 1}
            </p>
            <button type="button" onClick={() => setDetails(null)} className="text-slate-500 hover:underline">Close</button>
          </div>
          <p className="text-slate-600">{details.component.description || "No description"}</p>
          <p className="text-slate-500">History entries: {(details.history || []).length}</p>
        </div>
      )}
    </div>
  );
};

export default ScoreComponentManager;
