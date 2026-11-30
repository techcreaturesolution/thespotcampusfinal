import React from "react";
import { useOutletContext } from "react-router-dom";
import { FiUsers } from "react-icons/fi";
import PageHeader from "../../common/components/PageHeader";
import CompanyRecruitersSection from "../../common/components/CompanyRecruitersSection";

const CompanyRecruitersPage = () => {
  const { user, role, activeCompanyId, recruiterMemberships } = useOutletContext() || {};
  const activeMembership =
    (recruiterMemberships || []).find(
      (m) => String(m.company_id) === String(activeCompanyId),
    ) ||
    recruiterMemberships?.[0] ||
    null;

  const companyId = role === "Recruiter" ? activeMembership?.company_id || activeCompanyId || "" : user?._id || "";
  const companyName =
    role === "Recruiter" ? activeMembership?.company_name || "" : user?.company_name || "";

  return (
    <div className="space-y-6">
      <PageHeader
        icon={FiUsers}
        title="Recruiters & Team Access"
        subtitle="Manage recruiters, invitations, least-privilege roles, and primary ownership."
        badge={companyName || role || "Company"}
      />
      <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-xs">
        <CompanyRecruitersSection
          companyId={companyId}
          companyName={companyName}
          role={role || "Company"}
          recruiterRole={activeMembership?.recruiter_role || "COMPANY_ADMIN"}
          actorPermissions={activeMembership?.permissions}
        />
      </div>
    </div>
  );
};

export default CompanyRecruitersPage;
