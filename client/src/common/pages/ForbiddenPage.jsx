import React from "react";
import { Link } from "react-router-dom";

const ForbiddenPage = () => {
  return (
    <main className="min-h-screen flex items-center justify-center bg-[#f8f9ff] p-6">
      <div className="max-w-md w-full bg-white rounded-2xl border border-slate-200 p-8 text-center shadow-sm">
        <p className="text-xs font-bold uppercase tracking-wider text-red-600 mb-2">403 Forbidden</p>
        <h1 className="text-2xl font-extrabold text-slate-900 mb-2">Access Denied</h1>
        <p className="text-sm text-slate-600 mb-6">
          You do not have permission to access this page with your current role.
        </p>
        <Link
          to="/dashboard"
          className="inline-block px-5 py-2.5 rounded-xl bg-[#3730a3] text-white text-sm font-semibold hover:bg-indigo-800 transition"
        >
          Return to Dashboard
        </Link>
      </div>
    </main>
  );
};

export default ForbiddenPage;
