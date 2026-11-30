import React from "react";
import { useOutletContext } from "react-router-dom";
import { FiUsers } from "react-icons/fi";
import PageHeader from "../../common/components/PageHeader";
import CompanyContactsSection from "../../common/components/CompanyContactsSection";

const CompanyContactsPage = () => {
  const { user, role, activeCompanyId, recruiterMemberships } = useOutletContext() || {};
  const activeMembership =
    (recruiterMemberships || []).find((m) => String(m.company_id) === String(activeCompanyId)) ||
    recruiterMemberships?.[0] ||
    null;
  const companyId = role === "Recruiter" ? activeMembership?.company_id || activeCompanyId || "" : user?._id || "";
  const companyName = role === "Recruiter" ? activeMembership?.company_name || "" : user?.company_name || "";
  const canManageAsRecruiter =
    role !== "Recruiter" || activeMembership?.permissions?.includes("MANAGE_COMPANY_CONTACTS");

  return (
    <div className="space-y-6">
      <PageHeader
        icon={FiUsers}
        title="Company Contacts"
        subtitle="Manage recruiters, HR leads, and primary contacts for your organization."
        badge={companyName || "Company"}
      />
      <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-xs">
        <CompanyContactsSection
          companyId={companyId}
          companyName={companyName}
          role={canManageAsRecruiter ? "Company" : "College"}
        />
      </div>
    </div>
  );
};

export default CompanyContactsPage;
