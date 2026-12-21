import React from "react";
import { FiCode } from "react-icons/fi";
import PageHeader from "../../common/components/PageHeader";
import CodingProblemLibraryManager from "../components/CodingProblemLibraryManager";

export default function TpoCodingLibraryPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        icon={FiCode}
        title="Coding Problem Library & Assessments"
        subtitle="Author coding problems, manage visible/hidden test cases, and track student coding analytics."
        badge="Coding Practice"
      />
      <CodingProblemLibraryManager userRole="TPO" />
    </div>
  );
}
