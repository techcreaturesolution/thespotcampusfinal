import React, { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { toast } from "react-toastify";
import { FiCheckCircle, FiLock, FiPhone, FiUser } from "react-icons/fi";
import customFetch from "../../utils/customFetch";

const AcceptRecruiterInvite = () => {
  const { token } = useParams();
  const navigate = useNavigate();

  const [formData, setFormData] = useState({
    full_name: "",
    phone: "",
    password: "",
  });
  const [submitting, setSubmitting] = useState(false);
  const [accepted, setAccepted] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await customFetch.post(`/recruiter-invitations/${token}/accept`, {
        full_name: formData.full_name.trim(),
        phone: formData.phone.trim(),
        password: formData.password,
      });
      setAccepted(true);
      toast.success("Invitation accepted! You can now sign in.");
    } catch (err) {
      toast.error(err?.response?.data?.msg || "Invalid, expired, or revoked invitation");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#f8f9ff] flex items-center justify-center px-4 py-12">
      <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-lg p-7 space-y-5">
        <div className="text-center">
          <h1 className="text-2xl font-extrabold text-slate-900">Accept Recruiter Invitation</h1>
          <p className="text-xs text-slate-500 mt-1">
            Activate or confirm your platform account to join your company&apos;s recruitment team.
          </p>
        </div>

        {accepted ? (
          <div className="p-5 rounded-xl bg-emerald-50 border border-emerald-200 text-center space-y-3">
            <FiCheckCircle className="w-8 h-8 text-emerald-600 mx-auto" />
            <p className="text-sm font-bold text-emerald-800">
              Your recruiter membership is active!
            </p>
            <button
              type="button"
              onClick={() => navigate("/sign-in?redirect=%2Fdashboard%2Fprofile-setup")}
              className="w-full py-2.5 rounded-xl bg-[#3730a3] text-white text-xs font-bold hover:bg-indigo-800"
            >
              Continue to Sign In &amp; Setup Profile
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">
                Full Name (required for new accounts)
              </label>
              <div className="relative">
                <FiUser className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                <input
                  type="text"
                  value={formData.full_name}
                  onChange={(e) => setFormData({ ...formData, full_name: e.target.value })}
                  placeholder="Priya Sharma"
                  className="w-full pl-9 pr-3 py-2.5 text-sm rounded-xl border border-slate-200 outline-none focus:border-[#3730a3]"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">Phone (optional)</label>
              <div className="relative">
                <FiPhone className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                <input
                  type="text"
                  value={formData.phone}
                  onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                  placeholder="+91 9876543210"
                  className="w-full pl-9 pr-3 py-2.5 text-sm rounded-xl border border-slate-200 outline-none focus:border-[#3730a3]"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">
                Account Password (or existing password) *
              </label>
              <div className="relative">
                <FiLock className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                <input
                  type="password"
                  required
                  minLength={6}
                  value={formData.password}
                  onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                  placeholder="Minimum 6 characters"
                  className="w-full pl-9 pr-3 py-2.5 text-sm rounded-xl border border-slate-200 outline-none focus:border-[#3730a3]"
                />
              </div>
            </div>
            <button
              type="submit"
              disabled={submitting}
              className="w-full py-2.5 rounded-xl bg-[#3730a3] text-white text-xs font-bold hover:bg-indigo-800 disabled:opacity-50"
            >
              {submitting ? "Activating..." : "Accept Invitation & Activate Access"}
            </button>
          </form>
        )}

        <div className="text-center text-xs text-slate-500">
          <Link to="/sign-in" className="text-[#3730a3] font-bold hover:underline">
            Back to Sign In
          </Link>
        </div>
      </div>
    </div>
  );
};

export default AcceptRecruiterInvite;
