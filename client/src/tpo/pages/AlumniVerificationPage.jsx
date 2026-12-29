import React, { useEffect, useState } from "react";
import { toast } from "react-toastify";
import { FiCheck, FiPlus, FiRefreshCw, FiUserPlus, FiUsers, FiX } from "react-icons/fi";
import customFetch from "../../utils/customFetch";

export default function AlumniVerificationPage() {
  const [alumni, setAlumni] = useState([]);
  const [mentors, setMentors] = useState([]);
  const [analytics, setAnalytics] = useState(null);
  const [statusFilter, setStatusFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [remarksById, setRemarksById] = useState({});
  const [showAddForm, setShowAddForm] = useState(false);
  const [addForm, setAddForm] = useState({
    full_name: "",
    department: "",
    graduation_year: "2024",
    current_role: "",
    current_company: "",
    is_mentor: true,
  });
  const [assignForm, setAssignForm] = useState({
    mentor_id: "",
    student_id: "",
    duration_weeks: 12,
  });

  const loadData = async () => {
    setLoading(true);
    try {
      const qs = statusFilter ? `?verification_status=${encodeURIComponent(statusFilter)}` : "";
      const [dirRes, analyticsRes, mentorsRes] = await Promise.all([
        customFetch.get(`/alumni/directory${qs}`),
        customFetch.get("/alumni/analytics").catch(() => ({ data: null })),
        customFetch.get("/mentorship/mentors").catch(() => ({ data: { data: [] } })),
      ]);
      setAlumni(dirRes?.data?.alumni || []);
      setAnalytics(analyticsRes?.data?.analytics || analyticsRes?.data || null);
      setMentors(mentorsRes?.data?.data || []);
    } catch (err) {
      toast.error(err?.response?.data?.msg || "Failed to load alumni verification queue");
    } finally {
      setLoading(false);
    }
  };

  const handleAddAlumni = async (e) => {
    e.preventDefault();
    if (!addForm.full_name.trim()) return toast.error("Full name is required");
    try {
      await customFetch.post("/alumni/register", {
        ...addForm,
        graduation_year: addForm.graduation_year ? Number(addForm.graduation_year) : null,
      });
      toast.success("Alumni profile added & verified");
      setAddForm({ full_name: "", department: "", graduation_year: "2024", current_role: "", current_company: "", is_mentor: true });
      setShowAddForm(false);
      loadData();
    } catch (err) {
      toast.error(err?.response?.data?.msg || "Failed to add alumni");
    }
  };

  const handleAssignMentor = async (e) => {
    e.preventDefault();
    if (!assignForm.mentor_id || !assignForm.student_id.trim()) {
      return toast.error("Select a mentor and enter Student ID");
    }
    try {
      await customFetch.post("/mentorship/assignments", {
        mentor_id: assignForm.mentor_id,
        student_id: assignForm.student_id.trim(),
        duration_weeks: Number(assignForm.duration_weeks) || 12,
      });
      toast.success("Alumni mentor assigned to student");
      setAssignForm({ mentor_id: "", student_id: "", duration_weeks: 12 });
      loadData();
    } catch (err) {
      toast.error(err?.response?.data?.message || err?.response?.data?.msg || "Failed to assign mentor");
    }
  };

  useEffect(() => {
    loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statusFilter]);

  const handleVerify = async (alumniId, status) => {
    try {
      await customFetch.patch(`/alumni/${alumniId}/verification`, {
        status,
        remarks: remarksById[alumniId] || "",
      });
      toast.success(`Alumni profile marked as ${status}`);
      loadData();
    } catch (err) {
      toast.error(err?.response?.data?.msg || "Failed to update verification status");
    }
  };

  return (
    <div className="p-4 md:p-6 max-w-6xl mx-auto space-y-5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 flex items-center gap-2">
            <FiUsers className="text-indigo-600" /> Alumni &amp; Mentor Verification
          </h1>
          <p className="text-slate-500">
            Verify alumni profiles and mentor eligibility before they appear in the student mentorship directory.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-1.5 rounded-xl border border-slate-300 bg-white font-semibold"
          >
            <option value="">All Statuses</option>
            <option value="PENDING_VERIFICATION">Pending Verification</option>
            <option value="VERIFIED">Verified</option>
            <option value="REJECTED">Rejected</option>
            <option value="REQUIRES_INFO">Requires Info</option>
          </select>
          <button
            type="button"
            onClick={() => setShowAddForm((v) => !v)}
            className="px-3 py-1.5 rounded-xl bg-indigo-600 text-white font-bold inline-flex items-center gap-1.5 hover:bg-indigo-700"
          >
            <FiPlus /> {showAddForm ? "Close" : "Add Alumni"}
          </button>
          <button
            type="button"
            onClick={loadData}
            className="px-3 py-1.5 rounded-xl border border-slate-300 bg-white font-bold inline-flex items-center gap-1.5 hover:bg-slate-50"
          >
            <FiRefreshCw /> Refresh
          </button>
        </div>
      </div>

      {showAddForm && (
        <form onSubmit={handleAddAlumni} className="bg-white rounded-2xl border border-indigo-200 p-4 grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <input
            type="text"
            required
            placeholder="Alumni Full Name *"
            value={addForm.full_name}
            onChange={(e) => setAddForm((p) => ({ ...p, full_name: e.target.value }))}
            className="px-3 py-1.5 rounded-lg border border-slate-200"
          />
          <input
            type="text"
            placeholder="Department"
            value={addForm.department}
            onChange={(e) => setAddForm((p) => ({ ...p, department: e.target.value }))}
            className="px-3 py-1.5 rounded-lg border border-slate-200"
          />
          <input
            type="number"
            placeholder="Graduation Year"
            value={addForm.graduation_year}
            onChange={(e) => setAddForm((p) => ({ ...p, graduation_year: e.target.value }))}
            className="px-3 py-1.5 rounded-lg border border-slate-200"
          />
          <input
            type="text"
            placeholder="Current Role"
            value={addForm.current_role}
            onChange={(e) => setAddForm((p) => ({ ...p, current_role: e.target.value }))}
            className="px-3 py-1.5 rounded-lg border border-slate-200"
          />
          <input
            type="text"
            placeholder="Current Company"
            value={addForm.current_company}
            onChange={(e) => setAddForm((p) => ({ ...p, current_company: e.target.value }))}
            className="px-3 py-1.5 rounded-lg border border-slate-200"
          />
          <div className="flex items-center justify-between gap-2">
            <label className="inline-flex items-center gap-1.5 font-semibold text-slate-700">
              <input
                type="checkbox"
                checked={addForm.is_mentor}
                onChange={(e) => setAddForm((p) => ({ ...p, is_mentor: e.target.checked }))}
              />
              Mentor Opt-in
            </label>
            <button type="submit" className="px-4 py-1.5 rounded-lg bg-indigo-600 text-white font-bold">
              Save Alumni
            </button>
          </div>
        </form>
      )}

      <form onSubmit={handleAssignMentor} className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2.5">
        <div className="font-bold text-sm text-slate-900 flex items-center gap-1.5">
          <FiUserPlus className="text-indigo-600" /> Assign Alumni Mentor to Student
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
          <select
            required
            value={assignForm.mentor_id}
            onChange={(e) => setAssignForm((p) => ({ ...p, mentor_id: e.target.value }))}
            className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white"
          >
            <option value="">Select Active Mentor...</option>
            {mentors.map((m) => (
              <option key={m._id} value={m._id}>
                {m.alumni_id?.full_name || m.designation || "Mentor"} ({m.current_company || "Alumni"})
              </option>
            ))}
          </select>
          <input
            type="text"
            required
            placeholder="Student ID *"
            value={assignForm.student_id}
            onChange={(e) => setAssignForm((p) => ({ ...p, student_id: e.target.value }))}
            className="px-3 py-1.5 rounded-lg border border-slate-200"
          />
          <input
            type="number"
            min={1}
            max={52}
            placeholder="Duration (weeks)"
            value={assignForm.duration_weeks}
            onChange={(e) => setAssignForm((p) => ({ ...p, duration_weeks: Number(e.target.value) }))}
            className="px-3 py-1.5 rounded-lg border border-slate-200"
          />
          <button type="submit" className="px-4 py-1.5 rounded-lg bg-emerald-600 text-white font-bold hover:bg-emerald-700">
            Assign Mentor
          </button>
        </div>
      </form>

      {analytics && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="bg-white rounded-2xl border border-slate-200 p-4">
            <div className="text-slate-500 font-semibold">Verified Alumni</div>
            <div className="text-xl font-bold text-emerald-700 mt-1">{analytics.verified_alumni ?? 0}</div>
          </div>
          <div className="bg-white rounded-2xl border border-slate-200 p-4">
            <div className="text-slate-500 font-semibold">Pending Verification</div>
            <div className="text-xl font-bold text-amber-600 mt-1">{analytics.pending_verification ?? 0}</div>
          </div>
          <div className="bg-white rounded-2xl border border-slate-200 p-4">
            <div className="text-slate-500 font-semibold">Active Mentors</div>
            <div className="text-xl font-bold text-indigo-700 mt-1">{analytics.active_mentors ?? 0}</div>
          </div>
        </div>
      )}

      {loading ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-slate-500">
          Loading alumni profiles...
        </div>
      ) : alumni.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-slate-500">
          No alumni profiles found for the selected filter.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {alumni.map((item) => (
            <div key={item._id} className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="font-bold text-sm text-slate-900">{item.full_name || "Alumni Profile"}</h3>
                  <p className="text-slate-500">
                    {item.current_role || "Role N/A"} {item.current_company ? `@ ${item.current_company}` : ""}
                  </p>
                  <p className="text-slate-400 mt-0.5">
                    Batch {item.graduation_year || "—"} {item.is_mentor ? "• Mentor Opt-in" : ""}
                  </p>
                </div>
                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-slate-100 text-slate-700">
                  {item.verification_status || "PENDING_VERIFICATION"}
                </span>
              </div>

              <input
                type="text"
                placeholder="Verification remarks (optional)..."
                value={remarksById[item._id] || ""}
                onChange={(e) => setRemarksById((prev) => ({ ...prev, [item._id]: e.target.value }))}
                className="w-full px-3 py-1.5 rounded-lg border border-slate-200"
              />

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => handleVerify(item._id, "VERIFIED")}
                  className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-bold inline-flex items-center gap-1 hover:bg-emerald-700"
                >
                  <FiCheck /> Verify
                </button>
                <button
                  type="button"
                  onClick={() => handleVerify(item._id, "REQUIRES_INFO")}
                  className="px-3 py-1.5 rounded-lg bg-amber-500 text-white font-bold hover:bg-amber-600"
                >
                  Request Info
                </button>
                <button
                  type="button"
                  onClick={() => handleVerify(item._id, "REJECTED")}
                  className="px-3 py-1.5 rounded-lg bg-rose-600 text-white font-bold inline-flex items-center gap-1 hover:bg-rose-700"
                >
                  <FiX /> Reject
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
