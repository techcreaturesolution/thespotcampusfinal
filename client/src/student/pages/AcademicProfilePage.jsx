import React, { useState } from "react";
import { useOutletContext, useSearchParams } from "react-router-dom";
import { FiBookOpen, FiCompass } from "react-icons/fi";
import PageHeader from "../../common/components/PageHeader";
import AcademicProfileSection from "../../common/components/AcademicProfileSection";
import CareerPreferencesSection from "../../common/components/CareerPreferencesSection";

const AcademicProfilePage = () => {
  const { role, reloadUser } = useOutletContext() || {};
  const [searchParams] = useSearchParams();
  const initialTab =
    searchParams.get("tab") === "preferences" ? "preferences" : "academic";
  const [activeTab, setActiveTab] = useState(initialTab);

  return (
    <div className="max-w-5xl mx-auto py-2 space-y-6">
      <PageHeader
        icon={FiBookOpen}
        title="Academic & Career Profile"
        subtitle="Manage your institutional details, academic progress, career objective, and role preferences."
        badge={role || "Student"}
      />

      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
        <button
          type="button"
          onClick={() => setActiveTab("academic")}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-colors ${
            activeTab === "academic"
              ? "bg-[#3730a3] text-white shadow-sm"
              : "bg-white text-slate-600 border border-slate-200 hover:bg-slate-50"
          }`}
        >
          <FiBookOpen /> Academic &amp; Institutional
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("preferences")}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-colors ${
            activeTab === "preferences"
              ? "bg-[#3730a3] text-white shadow-sm"
              : "bg-white text-slate-600 border border-slate-200 hover:bg-slate-50"
          }`}
        >
          <FiCompass /> Career Preferences
        </button>
      </div>

      {activeTab === "academic" ? (
        <AcademicProfileSection role={role || "Student"} canEdit={true} onUpdated={reloadUser} />
      ) : (
        <CareerPreferencesSection onUpdated={reloadUser} />
      )}
    </div>
  );
};

export default AcademicProfilePage;
