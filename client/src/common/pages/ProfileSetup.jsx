import React, { useEffect, useState } from "react";
import { useNavigate, useOutletContext } from "react-router-dom";
import { toast } from "react-toastify";
import { FiArrowRight, FiCheckCircle, FiSkipForward, FiUser } from "react-icons/fi";
import customFetch from "../../utils/customFetch";
import { normalizeRole } from "../utils/roleUtils";

export default function ProfileSetup() {
  const navigate = useNavigate();
  const outlet = useOutletContext() || {};
  const user = outlet.user || null;
  const canonicalRole = normalizeRole(outlet.canonicalRole || outlet.role) || outlet.role || "";

  const isStudent = canonicalRole === "Student";

  const [step, setStep] = useState(1);
  const [submitting, setSubmitting] = useState(false);
  const [form, setForm] = useState({
    full_name: "",
    phone: "",
    designation: "",
    bio: "",
    linkedin_url: "",
    github_url: "",
    career_objective: "",
    preferred_roles: "",
    preferred_locations: "",
    expected_salary: "",
  });

  useEffect(() => {
    if (!user) return;
    setForm({
      full_name:
        user.full_name ||
        user.student_name ||
        user.tpo_name ||
        user.company_name ||
        "",
      phone:
        user.phone ||
        user.student_contact ||
        user.tpo_contact ||
        user.company_contact ||
        "",
      designation: user.designation || "",
      bio: user.bio || "",
      linkedin_url: user.linkedin_url || "",
      github_url: user.github_url || "",
      career_objective: user.career_objective || "",
      preferred_roles: Array.isArray(user.preferred_roles)
        ? user.preferred_roles.join(", ")
        : "",
      preferred_locations: Array.isArray(user.preferred_locations)
        ? user.preferred_locations.join(", ")
        : "",
      expected_salary:
        user.expected_salary !== null && user.expected_salary !== undefined
          ? String(user.expected_salary)
          : "",
    });
  }, [user]);

  const handleComplete = async (skip = false) => {
    setSubmitting(true);
    try {
      const payload = skip
        ? { skip: true }
        : {
            ...form,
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
          };
      const { data } = await customFetch.post("/users/profile-setup", payload);
      toast.success(data?.msg || "Profile setup completed");
      navigate("/dashboard", { replace: true });
    } catch (err) {
      toast.error(
        err?.response?.data?.msg ||
          err?.response?.data?.message ||
          "Failed to save profile setup",
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-2xl py-6 px-4">
      <div className="rounded-2xl border border-slate-200 bg-white p-6 md:p-8 shadow-sm space-y-6">
        <div className="flex items-start justify-between gap-4">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-700">
              <FiUser /> Account Onboarding • Step {step} of 2
            </span>
            <h1 className="mt-2 text-2xl font-bold text-slate-900">
              Complete Your Profile Setup
            </h1>
            <p className="mt-1 text-xs text-slate-500">
              {isStudent
                ? "Add your contact details and career preferences so TPOs and recruiters can match you with opportunities."
                : "Confirm your identity and professional details before entering your workspace."}
            </p>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={() => handleComplete(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-50"
          >
            <FiSkipForward /> Skip for now
          </button>
        </div>

        <div className="flex gap-2">
          <div
            className={`h-1.5 flex-1 rounded-full ${
              step >= 1 ? "bg-indigo-600" : "bg-slate-200"
            }`}
          />
          <div
            className={`h-1.5 flex-1 rounded-full ${
              step >= 2 ? "bg-indigo-600" : "bg-slate-200"
            }`}
          />
        </div>

        {step === 1 ? (
          <div className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Full Name
              </label>
              <input
                type="text"
                value={form.full_name}
                onChange={(e) => setForm({ ...form, full_name: e.target.value })}
                placeholder="Enter your full name"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Phone Number
              </label>
              <input
                type="text"
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                placeholder="+91 9876543210"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
              />
            </div>

            {!isStudent && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Designation / Title
                </label>
                <input
                  type="text"
                  value={form.designation}
                  onChange={(e) =>
                    setForm({ ...form, designation: e.target.value })
                  }
                  placeholder="e.g. Placement Coordinator / Technical Recruiter"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                />
              </div>
            )}

            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={() => setStep(2)}
                className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700"
              >
                Next <FiArrowRight />
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            {isStudent ? (
              <>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Career Objective
                  </label>
                  <textarea
                    rows={3}
                    value={form.career_objective}
                    onChange={(e) =>
                      setForm({ ...form, career_objective: e.target.value })
                    }
                    placeholder="Briefly describe your career goals and target domain..."
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Preferred Roles (comma-separated)
                    </label>
                    <input
                      type="text"
                      value={form.preferred_roles}
                      onChange={(e) =>
                        setForm({ ...form, preferred_roles: e.target.value })
                      }
                      placeholder="Backend Developer, Full Stack"
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Preferred Locations (comma-separated)
                    </label>
                    <input
                      type="text"
                      value={form.preferred_locations}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          preferred_locations: e.target.value,
                        })
                      }
                      placeholder="Ahmedabad, Bengaluru, Remote"
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Expected CTC (Annual, optional)
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={form.expected_salary}
                      onChange={(e) =>
                        setForm({ ...form, expected_salary: e.target.value })
                      }
                      placeholder="600000"
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      GitHub URL (optional)
                    </label>
                    <input
                      type="url"
                      value={form.github_url}
                      onChange={(e) =>
                        setForm({ ...form, github_url: e.target.value })
                      }
                      placeholder="https://github.com/username"
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                    />
                  </div>
                </div>
              </>
            ) : (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Short Bio / Focus Area
                </label>
                <textarea
                  rows={3}
                  value={form.bio}
                  onChange={(e) => setForm({ ...form, bio: e.target.value })}
                  placeholder="Share your domain, department, or recruitment focus..."
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                LinkedIn URL (optional)
              </label>
              <input
                type="url"
                value={form.linkedin_url}
                onChange={(e) =>
                  setForm({ ...form, linkedin_url: e.target.value })
                }
                placeholder="https://linkedin.com/in/username"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
              />
            </div>

            <div className="flex items-center justify-between pt-2">
              <button
                type="button"
                onClick={() => setStep(1)}
                className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                Back
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => handleComplete(false)}
                className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
              >
                <FiCheckCircle />
                {submitting ? "Saving..." : "Save & Continue to Dashboard"}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
