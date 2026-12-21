import React from "react";
import { FiLayers } from "react-icons/fi";
import PageHeader from "../../common/components/PageHeader";
import MockCampaignManager from "../components/MockCampaignManager";

export default function TpoMockPlacementPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        icon={FiLayers}
        title="Mock Placement Campaigns"
        subtitle="Design and run simulated recruitment campaigns with multi-stage evaluation and student improvement plans."
        badge="Mock Placement"
      />
      <MockCampaignManager />
    </div>
  );
}
