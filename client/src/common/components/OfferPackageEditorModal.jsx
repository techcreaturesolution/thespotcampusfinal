import React, { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "react-toastify";
import customFetch from "../../utils/customFetch";
import {
  COMPONENT_TYPE_OPTIONS,
  computePackagePreview,
  FREQUENCY_OPTIONS,
  validatePackageComponents,
} from "../../utils/offerPackage";

const DEFAULT_ROW = {
  name: "",
  component_type: "FIXED",
  amount: "",
  frequency: "ANNUAL",
  included_in_ctc: true,
  description: "",
};

export default function OfferPackageEditorModal({ isOpen, onClose, offer, onSaved }) {
  const [components, setComponents] = useState([]);
  const [currency, setCurrency] = useState("INR");
  const [payPeriod, setPayPeriod] = useState("ANNUAL");
  const [offerVersion, setOfferVersion] = useState(1);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const isLocked = offer && !["DRAFT", "CREATED"].includes(offer.status);

  const loadPackage = useCallback(async () => {
    if (!isOpen || !offer?._id) return;
    setLoading(true);
    setError("");
    try {
      const res = await customFetch.get(`/offers/${offer._id}/package`);
      const pkg = res.data?.package;
      setOfferVersion(res.data?.offer_version || offer.offer_version || 1);
      if (pkg && Array.isArray(pkg.components) && pkg.components.length > 0) {
        setComponents(pkg.components);
        setCurrency(pkg.currency || offer.currency || "INR");
        setPayPeriod(pkg.pay_period || "ANNUAL");
      } else {
        setComponents([
          { name: "Basic Salary", component_type: "FIXED", amount: 0, frequency: "ANNUAL", included_in_ctc: true, description: "" },
        ]);
        setCurrency(offer.currency || "INR");
        setPayPeriod("ANNUAL");
      }
    } catch (err) {
      setError(err?.response?.data?.error || err?.message || "Failed to load package breakdown");
    } finally {
      setLoading(false);
    }
  }, [isOpen, offer]);

  useEffect(() => {
    loadPackage();
  }, [loadPackage]);

  const preview = useMemo(() => computePackagePreview(components), [components]);

  if (!isOpen || !offer) return null;

  const handleRowChange = (idx, field, value) => {
    setComponents((prev) => prev.map((row, i) => (i === idx ? { ...row, [field]: value } : row)));
  };

  const handleMove = (idx, direction) => {
    const target = idx + direction;
    if (target < 0 || target >= components.length) return;
    setComponents((prev) => {
      const next = [...prev];
      const [moved] = next.splice(idx, 1);
      next.splice(target, 0, moved);
      return next;
    });
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (isLocked || saving) return;
    setError("");

    const check = validatePackageComponents(components);
    if (!check.valid) {
      setError(check.error);
      return;
    }

    setSaving(true);
    try {
      const payload = {
        currency,
        pay_period: payPeriod,
        expected_version: offerVersion,
        total_ctc: preview.totalCtc,
        components: components.map((c, idx) => ({
          name: String(c.name).trim(),
          component_type: c.component_type,
          amount: Number(c.amount || 0),
          frequency: c.frequency,
          included_in_ctc: c.included_in_ctc !== false,
          description: c.description || "",
          order: idx + 1,
        })),
      };

      const res = await customFetch.put(`/offers/${offer._id}/package`, payload);
      toast.success("Package breakdown saved");
      if (onSaved) onSaved(res.data);
      onClose();
    } catch (err) {
      setError(err?.response?.data?.error || err?.message || "Failed to save package breakdown");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
      <div className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-xl space-y-5">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <div>
            <h2 className="text-lg font-bold text-slate-900">
              Package Breakdown — {offer.offer_number}
            </h2>
            <p className="text-xs text-slate-500">
              {offer.job_title} • Status: {offer.status}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-200 px-3 py-1 text-xs font-medium text-slate-600"
          >
            Close
          </button>
        </div>

        {isLocked && (
          <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-2 text-xs font-semibold text-amber-800">
            Financial terms are locked because this offer is in {offer.status} state.
          </div>
        )}

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
            <div className="text-[11px] text-slate-500">Fixed CTC</div>
            <div className="text-base font-bold text-slate-900">
              {currency} {preview.fixedCtc}
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
            <div className="text-[11px] text-slate-500">Variable CTC</div>
            <div className="text-base font-bold text-slate-900">
              {currency} {preview.variableCtc}
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
            <div className="text-[11px] text-slate-500">Bonuses & Other</div>
            <div className="text-base font-bold text-slate-900">
              {currency} {Number((preview.bonusTotal + preview.otherTotal).toFixed(2))}
            </div>
          </div>
          <div className="rounded-xl border border-indigo-200 bg-indigo-50 p-3">
            <div className="text-[11px] font-semibold text-indigo-700">Total CTC</div>
            <div className="text-base font-extrabold text-indigo-900">
              {currency} {preview.totalCtc}
            </div>
          </div>
        </div>

        {error && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
            {error}
          </div>
        )}

        {loading ? (
          <div className="text-sm text-slate-500">Loading package components...</div>
        ) : (
          <form onSubmit={handleSave} className="space-y-4 text-xs">
            <div className="space-y-3">
              {components.map((row, idx) => (
                <div
                  key={idx}
                  className="grid grid-cols-1 gap-2 rounded-xl border border-slate-200 p-3 sm:grid-cols-12 sm:items-end"
                >
                  <div className="sm:col-span-3">
                    <label className="block font-semibold text-slate-600 mb-1">Component</label>
                    <input
                      type="text"
                      required
                      disabled={isLocked}
                      className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs disabled:bg-slate-100"
                      value={row.name}
                      onChange={(e) => handleRowChange(idx, "name", e.target.value)}
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <label className="block font-semibold text-slate-600 mb-1">Type</label>
                    <select
                      disabled={isLocked}
                      className="w-full rounded-lg border border-slate-300 px-2 py-1.5 text-xs disabled:bg-slate-100"
                      value={row.component_type}
                      onChange={(e) => handleRowChange(idx, "component_type", e.target.value)}
                    >
                      {COMPONENT_TYPE_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block font-semibold text-slate-600 mb-1">Amount</label>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      required
                      disabled={isLocked}
                      className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs disabled:bg-slate-100"
                      value={row.amount}
                      onChange={(e) => handleRowChange(idx, "amount", e.target.value)}
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block font-semibold text-slate-600 mb-1">Frequency</label>
                    <select
                      disabled={isLocked}
                      className="w-full rounded-lg border border-slate-300 px-2 py-1.5 text-xs disabled:bg-slate-100"
                      value={row.frequency}
                      onChange={(e) => handleRowChange(idx, "frequency", e.target.value)}
                    >
                      {FREQUENCY_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="sm:col-span-2 flex items-center justify-end gap-1">
                    {!isLocked && (
                      <>
                        <button
                          type="button"
                          onClick={() => handleMove(idx, -1)}
                          className="rounded border border-slate-300 px-2 py-1 text-[11px]"
                          title="Move up"
                        >
                          ↑
                        </button>
                        <button
                          type="button"
                          onClick={() => handleMove(idx, 1)}
                          className="rounded border border-slate-300 px-2 py-1 text-[11px]"
                          title="Move down"
                        >
                          ↓
                        </button>
                        {components.length > 1 && (
                          <button
                            type="button"
                            onClick={() =>
                              setComponents((prev) => prev.filter((_, i) => i !== idx))
                            }
                            className="rounded border border-rose-200 px-2 py-1 text-[11px] text-rose-600"
                          >
                            ✕
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>

            {!isLocked && (
              <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setComponents((prev) => [...prev, { ...DEFAULT_ROW }])}
                  className="rounded-lg border border-indigo-300 bg-indigo-50 px-3 py-1.5 font-semibold text-indigo-700"
                >
                  + Add Component
                </button>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={onClose}
                    className="rounded-lg border border-slate-300 px-4 py-2 font-semibold text-slate-700"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={saving}
                    className="rounded-lg bg-emerald-600 px-4 py-2 font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                  >
                    {saving ? "Saving..." : "Save Package Breakdown"}
                  </button>
                </div>
              </div>
            )}
          </form>
        )}
      </div>
    </div>
  );
}
