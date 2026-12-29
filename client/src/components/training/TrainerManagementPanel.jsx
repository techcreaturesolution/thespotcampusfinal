import React, { useEffect, useState } from "react";
import { toast } from "react-toastify";
import { FiAward, FiCheckCircle, FiClock, FiPlus, FiUserCheck, FiUsers } from "react-icons/fi";
import customFetch from "../../utils/customFetch";
import { hasAllowedRole } from "../../common/utils/roleUtils";

const EMPTY_TRAINER = {
  name: "",
  email: "",
  contact_number: "",
  trainer_type: "Internal Faculty",
  designation: "",
  organization: "",
  highest_qualification: "",
  specialization: "",
  total_experience_years: 2,
};

const TrainerManagementPanel = ({ userRole = "TPO" }) => {
  const isCoordinator = hasAllowedRole(userRole, ["Admin", "TPO", "College", "Academic & Training Coordinator"]);
  const [summary, setSummary] = useState(null);
  const [trainers, setTrainers] = useState([]);
  const [myDashboard, setMyDashboard] = useState(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");

  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState(EMPTY_TRAINER);
  const [selectedTrainer, setSelectedTrainer] = useState(null);
  const [workload, setWorkload] = useState(null);
  const [qualTitle, setQualTitle] = useState("");
  const [skillInput, setSkillInput] = useState("");
  const [availNotes, setAvailNotes] = useState("");

  const loadData = async () => {
    setLoading(true);
    try {
      if (!isCoordinator) {
        const { data } = await customFetch.get("/training/dashboard/trainer");
        setMyDashboard(data);
        setSelectedTrainer(data?.profile || null);
        setWorkload(data?.workload || null);
      } else {
        const qs = new URLSearchParams();
        if (search.trim()) qs.set("search", search.trim());
        if (typeFilter) qs.set("trainer_type", typeFilter);
        if (statusFilter) qs.set("status", statusFilter);
        const [listRes, dashRes] = await Promise.all([
          customFetch.get(`/training/trainers?${qs.toString()}`),
          customFetch.get("/training/trainers/dashboard").catch(() => null),
        ]);
        setTrainers(listRes.data?.trainers || []);
        if (dashRes?.data?.summary) setSummary(dashRes.data.summary);
      }
    } catch (err) {
      toast.error(err.response?.data?.msg || err.response?.data?.message || "Failed to load trainers");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [typeFilter, statusFilter, userRole]);

  const handleCreateTrainer = async (e) => {
    e.preventDefault();
    try {
      await customFetch.post("/training/trainers", form);
      toast.success("Trainer profile created");
      setShowCreate(false);
      setForm(EMPTY_TRAINER);
      await loadData();
    } catch (err) {
      toast.error(err.response?.data?.msg || err.response?.data?.message || "Failed to create trainer");
    }
  };

  const inspectTrainer = async (t) => {
    setSelectedTrainer(t);
    try {
      const { data } = await customFetch.get(`/training/trainers/${t._id}/workload`);
      setWorkload(data);
    } catch {
      setWorkload(null);
    }
  };

  const handleStatusUpdate = async (trainerId, payload) => {
    try {
      await customFetch.patch(`/training/trainers/${trainerId}/status`, payload);
      toast.success("Trainer status updated");
      await loadData();
    } catch (err) {
      toast.error(err.response?.data?.msg || "Failed to update trainer status");
    }
  };

  const handleAddQualification = async (e) => {
    e.preventDefault();
    if (!selectedTrainer || !qualTitle.trim()) return;
    try {
      await customFetch.post(`/training/trainers/${selectedTrainer._id}/qualifications`, {
        title: qualTitle.trim(),
      });
      toast.success("Qualification added");
      setQualTitle("");
      await loadData();
    } catch (err) {
      toast.error(err.response?.data?.msg || "Failed to add qualification");
    }
  };

  const handleVerifyQualification = async (qualId, verification_status) => {
    if (!selectedTrainer) return;
    try {
      await customFetch.patch(
        `/training/trainers/${selectedTrainer._id}/qualifications/${qualId}/verify`,
        { verification_status }
      );
      toast.success(`Qualification ${verification_status}`);
      await loadData();
    } catch (err) {
      toast.error(err.response?.data?.msg || "Failed to verify qualification");
    }
  };

  const handleSaveSkills = async () => {
    if (!selectedTrainer || !skillInput.trim()) return;
    const skills = skillInput
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
      .map((skill_name, idx) => ({
        skill_name,
        category: "Technical Skills",
        proficiency_level: "Advanced",
        is_primary: idx === 0,
      }));
    try {
      await customFetch.put(`/training/trainers/${selectedTrainer._id}/skills`, { skills });
      toast.success("Trainer skills updated");
      setSkillInput("");
      await loadData();
    } catch (err) {
      toast.error(err.response?.data?.msg || "Failed to update skills");
    }
  };

  const handleUpdateAvailability = async () => {
    if (!selectedTrainer) return;
    try {
      await customFetch.put(`/training/trainers/${selectedTrainer._id}/availability`, {
        notes: availNotes,
      });
      toast.success("Availability updated");
      await loadData();
    } catch (err) {
      toast.error(err.response?.data?.msg || "Failed to update availability");
    }
  };

  if (!isCoordinator) {
    return (
      <div className="space-y-4 text-xs">
        <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
          <FiUserCheck className="text-indigo-600" /> My Trainer Dashboard
        </h3>
        {loading ? (
          <div className="text-slate-500">Loading trainer dashboard...</div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <div className="text-slate-500">Assigned Programs</div>
              <div className="text-xl font-bold text-slate-900">{myDashboard?.assigned_programs?.length ?? 0}</div>
            </div>
            <div className="p-3 rounded-xl bg-indigo-50 border border-indigo-200">
              <div className="text-indigo-700">Upcoming Sessions</div>
              <div className="text-xl font-bold text-indigo-900">{workload?.upcoming_sessions_count ?? 0}</div>
            </div>
            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200">
              <div className="text-emerald-700">Verification Status</div>
              <div className="text-xl font-bold text-emerald-900">
                {selectedTrainer?.verification_status || "LINKED"}
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-4 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
          <FiUsers className="text-indigo-600" /> Trainer Directory & Workload
        </h3>
        <button
          type="button"
          onClick={() => setShowCreate((s) => !s)}
          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-indigo-600 text-white font-bold"
        >
          <FiPlus /> {showCreate ? "Close" : "Add Trainer"}
        </button>
      </div>

      {summary && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
            <div className="text-slate-500">Total Trainers</div>
            <div className="text-xl font-bold text-slate-900">{summary.total_trainers}</div>
          </div>
          <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200">
            <div className="text-emerald-700">Active</div>
            <div className="text-xl font-bold text-emerald-900">{summary.active_trainers}</div>
          </div>
          <div className="p-3 rounded-xl bg-indigo-50 border border-indigo-200">
            <div className="text-indigo-700">Internal / External</div>
            <div className="text-xl font-bold text-indigo-900">
              {summary.internal_trainers} / {summary.external_trainers}
            </div>
          </div>
          <div className="p-3 rounded-xl bg-amber-50 border border-amber-200">
            <div className="text-amber-700">Pending Verification</div>
            <div className="text-xl font-bold text-amber-900">{summary.pending_verification}</div>
          </div>
        </div>
      )}

      {showCreate && (
        <form onSubmit={handleCreateTrainer} className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
            <input
              type="text"
              required
              placeholder="Trainer Name *"
              value={form.name}
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
              className="px-3 py-2 rounded-lg border border-slate-200 bg-white"
            />
            <input
              type="email"
              required
              placeholder="Email *"
              value={form.email}
              onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
              className="px-3 py-2 rounded-lg border border-slate-200 bg-white"
            />
            <select
              value={form.trainer_type}
              onChange={(e) => setForm((f) => ({ ...f, trainer_type: e.target.value }))}
              className="px-3 py-2 rounded-lg border border-slate-200 bg-white"
            >
              <option value="Internal Faculty">Internal Faculty</option>
              <option value="Internal Trainer">Internal Trainer</option>
              <option value="External Trainer">External Trainer</option>
              <option value="Industry Expert">Industry Expert</option>
              <option value="Guest Trainer">Guest Trainer</option>
              <option value="Visiting Faculty">Visiting Faculty</option>
            </select>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
            <input
              type="text"
              placeholder="Designation"
              value={form.designation}
              onChange={(e) => setForm((f) => ({ ...f, designation: e.target.value }))}
              className="px-3 py-2 rounded-lg border border-slate-200 bg-white"
            />
            <input
              type="text"
              placeholder="Organization"
              value={form.organization}
              onChange={(e) => setForm((f) => ({ ...f, organization: e.target.value }))}
              className="px-3 py-2 rounded-lg border border-slate-200 bg-white"
            />
            <input
              type="text"
              placeholder="Specialization"
              value={form.specialization}
              onChange={(e) => setForm((f) => ({ ...f, specialization: e.target.value }))}
              className="px-3 py-2 rounded-lg border border-slate-200 bg-white"
            />
          </div>
          <button type="submit" className="px-4 py-2 rounded-lg bg-emerald-600 text-white font-bold">
            Save Trainer Profile
          </button>
        </form>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <input
          type="text"
          placeholder="Search name, email, skill..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="px-3 py-1.5 rounded-lg border border-slate-200"
        />
        <select
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
          className="px-3 py-1.5 rounded-lg border border-slate-200"
        >
          <option value="">All Types</option>
          <option value="Internal Faculty">Internal Faculty</option>
          <option value="External Trainer">External Trainer</option>
          <option value="Industry Expert">Industry Expert</option>
        </select>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-3 py-1.5 rounded-lg border border-slate-200"
        >
          <option value="">All Statuses</option>
          <option value="ACTIVE">Active</option>
          <option value="INACTIVE">Inactive</option>
          <option value="ARCHIVED">Archived</option>
        </select>
        <button
          type="button"
          onClick={loadData}
          className="px-3 py-1.5 rounded-lg bg-slate-800 text-white font-semibold"
        >
          Filter
        </button>
      </div>

      {loading ? (
        <div className="text-slate-500 py-4 text-center">Loading trainers...</div>
      ) : trainers.length === 0 ? (
        <div className="text-slate-500 py-6 text-center border border-dashed border-slate-300 rounded-xl">
          No trainer profiles found.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {trainers.map((t) => (
            <div key={t._id} className="p-3.5 rounded-xl border border-slate-200 space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-bold text-slate-900 text-sm">{t.name}</span>
                <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 font-semibold">
                  {t.status} · {t.verification_status}
                </span>
              </div>
              <div className="text-slate-500">
                {t.trainer_type} · {t.email}
              </div>
              <div className="flex flex-wrap gap-1.5 pt-1">
                <button
                  type="button"
                  onClick={() => inspectTrainer(t)}
                  className="px-2.5 py-1 rounded bg-indigo-50 text-indigo-700 font-semibold"
                >
                  Manage & Workload
                </button>
                {t.verification_status !== "VERIFIED" && (
                  <button
                    type="button"
                    onClick={() => handleStatusUpdate(t._id, { verification_status: "VERIFIED" })}
                    className="px-2.5 py-1 rounded bg-emerald-50 text-emerald-700 font-semibold inline-flex items-center gap-1"
                  >
                    <FiCheckCircle /> Verify
                  </button>
                )}
                <button
                  type="button"
                  onClick={() =>
                    handleStatusUpdate(t._id, { status: t.status === "ACTIVE" ? "INACTIVE" : "ACTIVE" })
                  }
                  className="px-2.5 py-1 rounded bg-amber-50 text-amber-700 font-semibold"
                >
                  {t.status === "ACTIVE" ? "Deactivate" : "Activate"}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {selectedTrainer && (
        <div className="p-4 rounded-xl border border-indigo-200 bg-indigo-50/30 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="font-bold text-slate-900 text-sm">
              {selectedTrainer.name} — Qualifications, Skills & Workload
            </h4>
            {workload && (
              <span className="inline-flex items-center gap-1 text-indigo-800 font-semibold">
                <FiClock /> Programs: {workload.assigned_programs_count} · Upcoming: {workload.upcoming_sessions_count} ({workload.scheduled_hours}h)
              </span>
            )}
          </div>

          <div className="flex flex-wrap gap-2">
            <input
              type="text"
              placeholder="Skills (comma-separated, e.g. DSA, System Design)"
              value={skillInput}
              onChange={(e) => setSkillInput(e.target.value)}
              className="flex-1 px-2.5 py-1.5 rounded border border-slate-200 bg-white"
            />
            <button
              type="button"
              onClick={handleSaveSkills}
              className="px-3 py-1.5 rounded bg-indigo-600 text-white font-semibold"
            >
              Update Skills
            </button>
          </div>

          <form onSubmit={handleAddQualification} className="flex flex-wrap gap-2">
            <input
              type="text"
              placeholder="Add Certification / Qualification"
              value={qualTitle}
              onChange={(e) => setQualTitle(e.target.value)}
              className="flex-1 px-2.5 py-1.5 rounded border border-slate-200 bg-white"
            />
            <button
              type="submit"
              className="px-3 py-1.5 rounded bg-emerald-600 text-white font-semibold inline-flex items-center gap-1"
            >
              <FiAward /> Add Qualification
            </button>
          </form>

          {Array.isArray(selectedTrainer.qualifications) && selectedTrainer.qualifications.length > 0 && (
            <div className="space-y-1">
              {selectedTrainer.qualifications.map((q) => (
                <div key={q._id} className="p-2 rounded bg-white border border-slate-200 flex items-center justify-between">
                  <span>
                    {q.title} — <strong>{q.verification_status}</strong>
                  </span>
                  {q.verification_status === "Pending Verification" && (
                    <button
                      type="button"
                      onClick={() => handleVerifyQualification(q._id, "Verified")}
                      className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 font-semibold"
                    >
                      Verify
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            <input
              type="text"
              placeholder="Availability notes / preferred slots"
              value={availNotes}
              onChange={(e) => setAvailNotes(e.target.value)}
              className="flex-1 px-2.5 py-1.5 rounded border border-slate-200 bg-white"
            />
            <button
              type="button"
              onClick={handleUpdateAvailability}
              className="px-3 py-1.5 rounded bg-slate-800 text-white font-semibold"
            >
              Save Availability
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default TrainerManagementPanel;
