import React from "react";
import { FiBookOpen } from "react-icons/fi";
import PageHeader from "../../common/components/PageHeader";
import TestSeriesManager from "../components/TestSeriesManager";
import ScheduledPracticeManager from "../components/ScheduledPracticeManager";
import CompanyMockTemplateManager from "../components/CompanyMockTemplateManager";
import SectionPerformanceAnalytics from "../components/SectionPerformanceAnalytics";
import AssignmentManager from "../components/AssignmentManager";

export default function TpoPracticeHubPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        icon={FiBookOpen}
        title="Practice Tests, Test Series & Assignments"
        subtitle="Manage practice test series, scheduled assessments, company mock templates, and section performance."
        badge="Practice & Assessment"
      />
      <TestSeriesManager />
      <ScheduledPracticeManager />
      <CompanyMockTemplateManager />
      <AssignmentManager />
      <SectionPerformanceAnalytics />
    </div>
  );
}
