import React from "react";
import { useOutletContext } from "react-router-dom";
import { FiAward } from "react-icons/fi";
import PageHeader from "../../common/components/PageHeader";
import CompanyHiringHistorySection from "../../common/components/CompanyHiringHistorySection";

const CompanyHiringHistoryPage = () => {
  const { user, role, activeCompanyId, recruiterMemberships } = useOutletContext() || {};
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
  const canCorrect =
    role === "Company" ||
    activeMembership?.recruiter_role === "COMPANY_ADMIN" ||
    perms.has("MANAGE_RECRUITERS");

  return (
    <div className="space-y-6">
      <PageHeader
        icon={FiAward}
        title="Hiring History"
        subtitle="Immutable chronological record of completed company hiring cycles, outcomes, and historical attribution."
        badge={companyName || role || "Company"}
      />
      <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-xs">
        <CompanyHiringHistorySection
          companyId={companyId}
          companyName={companyName}
          canManage={canManage}
          canCorrect={canCorrect}
        />
      </div>
    </div>
  );
};

export default CompanyHiringHistoryPage;
