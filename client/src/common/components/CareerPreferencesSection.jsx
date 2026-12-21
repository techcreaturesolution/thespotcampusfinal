import React, { useEffect, useState } from "react";
import { toast } from "react-toastify";
import { FiCompass, FiSave } from "react-icons/fi";
import customFetch from "../../utils/customFetch";

export default function CareerPreferencesSection({ onUpdated }) {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    career_objective: "",
    preferred_roles: "",
    preferred_locations: "",
    expected_salary: "",
    linkedin_url: "",
    github_url: "",
  });

  useEffect(() => {
    let active = true;
    customFetch
      .get("/student/me/preferences")
      .then(({ data }) => {
        if (!active) return;
        const p = data?.preferences || {};
        setForm({
          career_objective: p.career_objective || "",
          preferred_roles: Array.isArray(p.preferred_roles)
            ? p.preferred_roles.join(", ")
            : "",
          preferred_locations: Array.isArray(p.preferred_locations)
            ? p.preferred_locations.join(", ")
            : "",
          expected_salary:
            p.expected_salary !== null && p.expected_salary !== undefined
              ? String(p.expected_salary)
              : "",
          linkedin_url: p.linkedin_url || "",
          github_url: p.github_url || "",
        });
      })
      .catch(() => {
        toast.error("Failed to load career preferences");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        career_objective: form.career_objective,
        preferred_roles: form.preferred_roles
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
        preferred_locations: form.preferred_locations
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
        expected_salary:
          form.expected_salary !== "" ? Number(form.expected_salary) : null,
        linkedin_url: form.linkedin_url,
        github_url: form.github_url,
      };
      const { data } = await customFetch.put("/student/me/preferences", payload);
      toast.success(data?.msg || "Career preferences saved");
      if (typeof onUpdated === "function") onUpdated();
    } catch (err) {
      toast.error(
        err?.response?.data?.msg ||
          err?.response?.data?.message ||
          "Failed to save career preferences",
      );
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 p-6 text-xs text-slate-500">
        Loading career preferences...
      </div>
    );
  }

  return (
    <form
      onSubmit={handleSave}
      className="bg-white rounded-2xl border border-slate-200/80 p-6 shadow-sm space-y-5"
    >
      <div className="flex items-center justify-between border-b border-slate-100 pb-3">
        <div>
          <h2 className="text-base font-extrabold text-slate-800 flex items-center gap-2">
            <FiCompass className="text-[#3730a3]" /> Career Objective &amp; Preferences
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Set your target roles, preferred work locations, expected CTC, and profile links.
          </p>
        </div>
      </div>

      <div>
        <label className="block text-xs font-bold text-slate-700 mb-1">
          Career Objective
        </label>
        <textarea
          rows={3}
          value={form.career_objective}
          onChange={(e) =>
            setForm((prev) => ({ ...prev, career_objective: e.target.value }))
          }
          placeholder="Describe your career goals, strengths, and target domain..."
          className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
        />
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div>
          <label className="block text-xs font-bold text-slate-700 mb-1">
            Preferred Roles (comma-separated)
          </label>
          <input
            type="text"
            value={form.preferred_roles}
            onChange={(e) =>
              setForm((prev) => ({ ...prev, preferred_roles: e.target.value }))
            }
            placeholder="Software Engineer, Backend Developer, Data Analyst"
            className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
          />
        </div>

        <div>
          <label className="block text-xs font-bold text-slate-700 mb-1">
            Preferred Locations (comma-separated)
          </label>
          <input
            type="text"
            value={form.preferred_locations}
            onChange={(e) =>
              setForm((prev) => ({
                ...prev,
                preferred_locations: e.target.value,
              }))
            }
            placeholder="Ahmedabad, Bengaluru, Pune, Remote"
            className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
          />
        </div>

        <div>
          <label className="block text-xs font-bold text-slate-700 mb-1">
            Expected CTC (Annual INR, optional)
          </label>
          <input
            type="number"
            min={0}
            value={form.expected_salary}
            onChange={(e) =>
              setForm((prev) => ({ ...prev, expected_salary: e.target.value }))
            }
            placeholder="600000"
            className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
          />
        </div>

        <div>
          <label className="block text-xs font-bold text-slate-700 mb-1">
            LinkedIn URL
          </label>
          <input
            type="url"
            value={form.linkedin_url}
            onChange={(e) =>
              setForm((prev) => ({ ...prev, linkedin_url: e.target.value }))
            }
            placeholder="https://linkedin.com/in/username"
            className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
          />
        </div>

        <div className="md:col-span-2">
          <label className="block text-xs font-bold text-slate-700 mb-1">
            GitHub / Portfolio URL
          </label>
          <input
            type="url"
            value={form.github_url}
            onChange={(e) =>
              setForm((prev) => ({ ...prev, github_url: e.target.value }))
            }
            placeholder="https://github.com/username"
            className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
          />
        </div>
      </div>

      <div className="flex justify-end pt-2">
        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center gap-2 rounded-xl bg-[#3730a3] px-5 py-2.5 text-xs font-bold text-white hover:bg-indigo-800 disabled:opacity-60"
        >
          <FiSave />
          {saving ? "Saving..." : "Save Career Preferences"}
        </button>
      </div>
    </form>
  );
}
