import mongoose from "mongoose";
import {
  tbl_mock_campaign_evaluation,
  tbl_mock_campaign_job,
  tbl_mock_campaign_offer,
  tbl_mock_campaign_progress,
  tbl_mock_campaign_registration,
  tbl_mock_campaign_stage,
  tbl_mock_campaign_stage_assignment,
  tbl_mock_placement_campaign,
} from "../modules/mockCampaign/mockCampaign.model.js";

export const id = "20261204_004_mock_campaign_indexes";
export const name = "Create indexes for Mock Placement Campaigns and related collections";

async function dropNamedIndexes(model, indexNames = []) {
  if (mongoose.connection.readyState !== 1) return 0;
  const existing = await model.collection.indexes().catch(() => []);
  const existingNames = new Set(existing.map((i) => i.name));
  let dropped = 0;
  for (const idxName of indexNames) {
    if (idxName !== "_id_" && existingNames.has(idxName)) {
      await model.collection.dropIndex(idxName).catch(() => {});
      dropped += 1;
    }
  }
  return dropped;
}

export async function up(_db, { dryRun = false } = {}) {
  if (dryRun) {
    return {
      dryRun: true,
      collections: [
        "tbl_mock_placement_campaigns",
        "tbl_mock_campaign_jobs",
        "tbl_mock_campaign_registrations",
        "tbl_mock_campaign_stages",
        "tbl_mock_campaign_stage_assignments",
        "tbl_mock_campaign_evaluations",
        "tbl_mock_campaign_progresses",
        "tbl_mock_campaign_offers",
      ],
    };
  }
  await Promise.all([
    tbl_mock_placement_campaign.syncIndexes(),
    tbl_mock_campaign_job.syncIndexes(),
    tbl_mock_campaign_registration.syncIndexes(),
    tbl_mock_campaign_stage.syncIndexes(),
    tbl_mock_campaign_stage_assignment.syncIndexes(),
    tbl_mock_campaign_evaluation.syncIndexes(),
    tbl_mock_campaign_progress.syncIndexes(),
    tbl_mock_campaign_offer.syncIndexes(),
  ]);
  return { synced: true };
}

export async function down() {
  if (mongoose.connection.readyState !== 1) return { dropped: 0 };
  const counts = await Promise.all([
    dropNamedIndexes(tbl_mock_placement_campaign, ["institute_id_1_campaign_code_1"]),
    dropNamedIndexes(tbl_mock_campaign_job, ["campaign_id_1"]),
    dropNamedIndexes(tbl_mock_campaign_registration, ["campaign_id_1_student_id_1"]),
    dropNamedIndexes(tbl_mock_campaign_stage, ["campaign_id_1_stage_sequence_1"]),
    dropNamedIndexes(tbl_mock_campaign_stage_assignment, ["campaign_id_1", "evaluator_id_1"]),
    dropNamedIndexes(tbl_mock_campaign_evaluation, ["stage_id_1_student_id_1_evaluator_id_1"]),
    dropNamedIndexes(tbl_mock_campaign_progress, ["campaign_id_1_student_id_1"]),
    dropNamedIndexes(tbl_mock_campaign_offer, ["campaign_id_1_student_id_1"]),
  ]);
  return { dropped: counts.reduce((s, v) => s + v, 0) };
}
