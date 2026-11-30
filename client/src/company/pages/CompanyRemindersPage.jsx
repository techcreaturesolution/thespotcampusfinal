import React, { useState } from "react";
import { useOutletContext } from "react-router-dom";
import { FiBell } from "react-icons/fi";
import PageHeader from "../../common/components/PageHeader";
import CompanyRemindersSection from "../../common/components/CompanyRemindersSection";

const CompanyRemindersPage = () => {
  const { user, role, activeCompanyId, recruiterMemberships } = useOutletContext() || {};
  const [viewMode, setViewMode] = useState("company");

  const activeMembership =
    (recruiterMemberships || []).find(
      (m) => String(m.company_id) === String(activeCompanyId),
    ) ||
    recruiterMemberships?.[0] ||
    null;

  const companyId =
    role === "Recruiter" ? activeMembership?.company_id || activeCompanyId || "" : user?._id || "";
  const companyName =
    role === "Recruiter" ? activeMembership?.company_name || "" : user?.company_name || "";

  const perms = new Set(activeMembership?.permissions || []);
  const canManage = role === "Company" || activeMembership?.recruiter_role !== "VIEWER";
  const canReassign =
    role === "Company" ||
    activeMembership?.recruiter_role === "COMPANY_ADMIN" ||
    perms.has("MANAGE_RECRUITERS");

  return (
    <div className="space-y-6">
      <PageHeader
        icon={FiBell}
        title="Follow-up Reminders"
        subtitle="Track upcoming and overdue company, contact, and recruiter follow-ups across timezones."
        badge={companyName || role || "Company"}
      />

      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => setViewMode("company")}
          className={`px-4 py-2 rounded-xl text-xs font-bold border transition ${
            viewMode === "company"
              ? "bg-[#3730a3] text-white border-[#3730a3]"
              : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
          }`}
        >
          Company Reminders
        </button>
        <button
          type="button"
          onClick={() => setViewMode("my")}
          className={`px-4 py-2 rounded-xl text-xs font-bold border transition ${
            viewMode === "my"
              ? "bg-[#3730a3] text-white border-[#3730a3]"
              : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
          }`}
        >
          My Assigned & Alerts
        </button>
      </div>

      <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-xs">
        <CompanyRemindersSection
          companyId={companyId}
          companyName={companyName}
          canManage={canManage}
          canReassign={canReassign}
          mode={viewMode}
        />
      </div>
    </div>
  );
};

export default CompanyRemindersPage;
