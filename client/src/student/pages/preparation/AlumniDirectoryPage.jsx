import React, { useEffect, useState } from "react";
import { useOutletContext } from "react-router-dom";
import { toast } from "react-toastify";
import { FiRefreshCw, FiUsers } from "react-icons/fi";
import customFetch from "../../../utils/customFetch";
import { normalizeRole } from "../../../common/utils/roleUtils";

const AlumniDirectoryPage = () => {
  const outlet = useOutletContext() || {};
  const canonicalRole = normalizeRole(outlet.canonicalRole || outlet.role);
  const canSelfRegister = Boolean(canonicalRole && canonicalRole !== "Student");
  const [alumni, setAlumni] = useState([]);
  const [mentorOnly, setMentorOnly] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [showRegister, setShowRegister] = useState(false);
  const [regForm, setRegForm] = useState({ full_name: "", department: "", branch: "", graduation_year: "2025", current_location: "" });

  const loadDirectory = async () => {
    setLoading(true);
    setError("");
    try {
      const qs = mentorOnly ? "?is_mentor=true" : "";
      const { data } = await customFetch.get(`/alumni/directory${qs}`);
      setAlumni(data?.alumni || []);
    } catch (err) {
      setError(err?.response?.data?.msg || "Failed to load Alumni Directory");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDirectory();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mentorOnly]);

  const handleRequestMentorship = async (mentorId) => {
    try {
      await customFetch.post("/alumni/mentorship/requests", {
        mentor_alumni_id: mentorId,
        topic: "Career & Placement Guidance",
      });
      toast.success("Mentorship request submitted");
    } catch (err) {
      toast.error(err?.response?.data?.msg || "Failed to request mentorship");
    }
  };

  if (loading) return <div className="p-6 max-w-6xl mx-auto text-sm text-slate-500">Loading Alumni Directory...</div>;
  if (error) {
    return (
      <div className="p-6 max-w-6xl mx-auto">
        <div className="p-4 rounded-2xl border border-rose-200 bg-rose-50 text-xs text-rose-700 flex items-center justify-between">
          <span>{error}</span>
          <button type="button" onClick={loadDirectory} className="px-3 py-1.5 rounded-lg bg-rose-600 text-white font-bold">
            <FiRefreshCw /> Retry
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="p-4 md:p-6 max-w-6xl mx-auto space-y-5 text-xs">
      {canSelfRegister && (
        <div className="flex justify-end">
          <button
            type="button"
            onClick={() => setShowRegister((v) => !v)}
            className="px-4 py-2 rounded-xl bg-indigo-600 text-white font-bold hover:bg-indigo-700"
          >
            {showRegister ? "Close Registration" : "+ Register as Alumni"}
          </button>
        </div>
      )}

      {canSelfRegister && showRegister && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              await customFetch.post("/alumni/register", {
                ...regForm,
                graduation_year: regForm.graduation_year ? Number(regForm.graduation_year) : null,
              });
              toast.success("Alumni profile submitted for verification");
              setShowRegister(false);
              loadDirectory();
            } catch (err) {
              toast.error(err?.response?.data?.msg || err?.response?.data?.message || "Failed to register alumni");
            }
          }}
          className="bg-white rounded-2xl border border-slate-200 p-4 grid grid-cols-1 md:grid-cols-3 gap-3"
        >
          <input
            type="text"
            required
            placeholder="Full Name *"
            value={regForm.full_name}
            onChange={(e) => setRegForm({ ...regForm, full_name: e.target.value })}
            className="px-3 py-2 border border-slate-300 rounded-xl"
          />
          <input
            type="text"
            placeholder="Department (e.g. Engineering)"
            value={regForm.department}
            onChange={(e) => setRegForm({ ...regForm, department: e.target.value })}
            className="px-3 py-2 border border-slate-300 rounded-xl"
          />
          <input
            type="text"
            placeholder="Branch (e.g. CSE)"
            value={regForm.branch}
            onChange={(e) => setRegForm({ ...regForm, branch: e.target.value })}
            className="px-3 py-2 border border-slate-300 rounded-xl"
          />
          <input
            type="number"
            placeholder="Graduation Year (e.g. 2025)"
            value={regForm.graduation_year}
            onChange={(e) => setRegForm({ ...regForm, graduation_year: e.target.value })}
            className="px-3 py-2 border border-slate-300 rounded-xl"
          />
          <input
            type="text"
            placeholder="Current Location"
            value={regForm.current_location}
            onChange={(e) => setRegForm({ ...regForm, current_location: e.target.value })}
            className="px-3 py-2 border border-slate-300 rounded-xl"
          />
          <button type="submit" className="px-4 py-2 rounded-xl bg-emerald-600 text-white font-bold hover:bg-emerald-700">
            Submit Alumni Profile
          </button>
        </form>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-black text-slate-900 flex items-center gap-2">
            <FiUsers className="text-indigo-600" /> Alumni Directory & Mentorship
          </h1>
          <p className="text-slate-500">Connect with verified institutional alumni and request mentorship.</p>
        </div>
        <div className="flex items-center gap-2">
          <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-slate-200 cursor-pointer">
            <input type="checkbox" checked={mentorOnly} onChange={(e) => setMentorOnly(e.target.checked)} />
            Mentors Only
          </label>
          <button type="button" onClick={loadDirectory} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-slate-100 text-slate-700 font-bold">
            <FiRefreshCw /> Refresh
          </button>
        </div>
      </div>

      {alumni.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-6 text-center text-slate-500">
          No verified alumni profiles found.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {alumni.map((a) => (
            <div key={a._id} className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2">
              <div className="font-black text-slate-900 text-sm">{a.full_name}</div>
              <div className="text-slate-600">
                {a.department} {a.branch ? `· ${a.branch}` : ""} {a.graduation_year ? `(${a.graduation_year})` : ""}
              </div>
              {a.current_location && <div className="text-slate-500">Location: {a.current_location}</div>}
              {a.is_mentor && (
                <button
                  type="button"
                  onClick={() => handleRequestMentorship(a._id)}
                  className="px-3 py-1.5 rounded-xl bg-indigo-600 text-white font-bold"
                >
                  Request Mentorship
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default AlumniDirectoryPage;
