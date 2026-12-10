import React from "react";
import { Link } from "react-router-dom";

const UnauthorizedPage = () => {
  return (
    <main className="min-h-screen flex items-center justify-center bg-[#f8f9ff] p-6">
      <div className="max-w-md w-full bg-white rounded-2xl border border-slate-200 p-8 text-center shadow-sm">
        <p className="text-xs font-bold uppercase tracking-wider text-amber-600 mb-2">401 Unauthorized</p>
        <h1 className="text-2xl font-extrabold text-slate-900 mb-2">Authentication Required</h1>
        <p className="text-sm text-slate-600 mb-6">
          Your session is missing or has expired. Please sign in to continue.
        </p>
        <Link
          to="/sign-in"
          className="inline-block px-5 py-2.5 rounded-xl bg-[#3730a3] text-white text-sm font-semibold hover:bg-indigo-800 transition"
        >
          Go to Sign In
        </Link>
      </div>
    </main>
  );
};

export default UnauthorizedPage;
