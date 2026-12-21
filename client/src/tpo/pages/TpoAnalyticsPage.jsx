import React from "react";
import { FiBarChart2 } from "react-icons/fi";
import PageHeader from "../../common/components/PageHeader";
import TpoAnalyticsCommandCenter from "../components/TpoAnalyticsCommandCenter";
import PlacementPercentageWidget from "../components/PlacementPercentageWidget";
import DepartmentReportsWidget from "../components/DepartmentReportsWidget";
import CompanyRecruitmentWidget from "../components/CompanyRecruitmentWidget";
import PackageAnalyticsWidget from "../components/PackageAnalyticsWidget";
import UniqueStudentsPlacedWidget from "../components/UniqueStudentsPlacedWidget";
import EligibleVsPlacedWidget from "../components/EligibleVsPlacedWidget";
import PlacementTrendWidget from "../components/PlacementTrendWidget";
import TpoReadinessAnalyticsWidget from "../components/TpoReadinessAnalyticsWidget";
import ExportReportsBar from "../components/ExportReportsBar";

export default function TpoAnalyticsPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        icon={FiBarChart2}
        title="Placement Analytics & Reports"
        subtitle="Track placement KPIs, department breakdowns, package trends, readiness analytics, and export reports."
        badge="TPO Analytics"
      />
      <TpoAnalyticsCommandCenter />
      <ExportReportsBar />
      <PlacementPercentageWidget />
      <DepartmentReportsWidget />
      <CompanyRecruitmentWidget />
      <PackageAnalyticsWidget />
      <UniqueStudentsPlacedWidget />
      <EligibleVsPlacedWidget />
      <PlacementTrendWidget />
      <TpoReadinessAnalyticsWidget />
    </div>
  );
}
