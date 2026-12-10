import React, { useEffect, useState } from "react";
import { toast } from "react-toastify";
import { FiSave, FiSliders } from "react-icons/fi";
import customFetch from "../../utils/customFetch";

export default function InstitutionSettingsPage() {
  const [settings, setSettings] = useState({
    placement_cycle_year: "2026-2027",
    allow_student_self_registration: true,
    require_tpo_verification_for_students: true,
    max_active_applications_per_student: 10,
    default_min_cgpa: 0,
    auto_notify_eligible_students: true,
    support_email: "",
    placement_cell_contact: "",
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    customFetch
      .get("/institution-settings")
      .then(({ data }) => {
        if (data?.settings) {
          setSettings((prev) => ({ ...prev, ...data.settings }));
        }
      })
      .catch(() => {
        toast.error("Failed to load institution settings");
      })
      .finally(() => setLoading(false));
  }, []);

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const { data } = await customFetch.put("/institution-settings", settings);
      if (data?.settings) setSettings((prev) => ({ ...prev, ...data.settings }));
      toast.success("Institution settings saved");
    } catch (err) {
      toast.error(err?.response?.data?.msg || "Failed to save settings");
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return <div className="p-6 max-w-4xl mx-auto text-xs text-slate-500">Loading settings...</div>;
  }

  return (
    <div className="p-4 md:p-6 max-w-4xl mx-auto space-y-5 text-xs">
      <div>
        <h1 className="text-xl font-bold text-slate-900 flex items-center gap-2">
          <FiSliders className="text-indigo-600" /> Institution &amp; Placement Settings
        </h1>
        <p className="text-slate-500">
          Configure placement cycle defaults, student onboarding rules, and application limits for your institution.
        </p>
      </div>

      <form onSubmit={handleSave} className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Placement Cycle Year</label>
            <input
              type="text"
              value={settings.placement_cycle_year || ""}
              onChange={(e) => setSettings((s) => ({ ...s, placement_cycle_year: e.target.value }))}
              className="w-full px-3 py-2 rounded-xl border border-slate-300"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">
              Max Active Applications per Student
            </label>
            <input
              type="number"
              min={1}
              max={100}
              value={settings.max_active_applications_per_student ?? 10}
              onChange={(e) =>
                setSettings((s) => ({ ...s, max_active_applications_per_student: Number(e.target.value) }))
              }
              className="w-full px-3 py-2 rounded-xl border border-slate-300"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Default Minimum CGPA</label>
            <input
              type="number"
              step="0.1"
              min={0}
              max={10}
              value={settings.default_min_cgpa ?? 0}
              onChange={(e) => setSettings((s) => ({ ...s, default_min_cgpa: Number(e.target.value) }))}
              className="w-full px-3 py-2 rounded-xl border border-slate-300"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Placement Support Email</label>
            <input
              type="email"
              value={settings.support_email || ""}
              onChange={(e) => setSettings((s) => ({ ...s, support_email: e.target.value }))}
              className="w-full px-3 py-2 rounded-xl border border-slate-300"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block font-semibold text-slate-700 mb-1">Placement Cell Contact</label>
            <input
              type="text"
              value={settings.placement_cell_contact || ""}
              onChange={(e) => setSettings((s) => ({ ...s, placement_cell_contact: e.target.value }))}
              className="w-full px-3 py-2 rounded-xl border border-slate-300"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2">
          {[
            { key: "allow_student_self_registration", label: "Allow Student Self-Registration" },
            { key: "require_tpo_verification_for_students", label: "Require TPO Verification" },
            { key: "auto_notify_eligible_students", label: "Auto-Notify Eligible Students" },
          ].map((item) => (
            <label
              key={item.key}
              className="flex items-center justify-between p-3 rounded-xl border border-slate-200 cursor-pointer"
            >
              <span className="font-semibold text-slate-800">{item.label}</span>
              <input
                type="checkbox"
                checked={Boolean(settings[item.key])}
                onChange={(e) => setSettings((s) => ({ ...s, [item.key]: e.target.checked }))}
                className="w-4 h-4 accent-indigo-600"
              />
            </label>
          ))}
        </div>

        <button
          type="submit"
          disabled={saving}
          className="px-4 py-2 rounded-xl bg-indigo-600 text-white font-bold inline-flex items-center gap-1.5 hover:bg-indigo-700 disabled:opacity-50"
        >
          <FiSave /> {saving ? "Saving..." : "Save Settings"}
        </button>
      </form>
    </div>
  );
}
