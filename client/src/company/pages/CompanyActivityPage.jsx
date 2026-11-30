import React from "react";
import { useOutletContext } from "react-router-dom";
import { FiClock } from "react-icons/fi";
import PageHeader from "../../common/components/PageHeader";
import CompanyActivityTimeline from "../../common/components/CompanyActivityTimeline";

const CompanyActivityPage = () => {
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

  return (
    <div className="space-y-6">
      <PageHeader
        icon={FiClock}
        title="Activity Timeline"
        subtitle="Audit-backed chronological history of company, contact, recruiter, and primary ownership changes."
        badge={companyName || role || "Company"}
      />
      <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-xs">
        <CompanyActivityTimeline companyId={companyId} companyName={companyName} />
      </div>
    </div>
  );
};

export default CompanyActivityPage;
