import mongoose from "mongoose";
import {
  tbl_company_mock_attempt_mapping,
  tbl_company_mock_question_rule,
  tbl_company_mock_section,
  tbl_company_mock_template,
  tbl_company_mock_template_version,
} from "../modules/companyMockTemplate/companyMockTemplate.model.js";

export const id = "20261204_003_company_mock_template_indexes";
export const name = "Create indexes for Company Mock Templates, Sections, Rules, Versions, and Attempts";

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
        "tbl_company_mock_templates",
        "tbl_company_mock_sections",
        "tbl_company_mock_question_rules",
        "tbl_company_mock_template_versions",
        "tbl_company_mock_attempt_mappings",
      ],
    };
  }
  await Promise.all([
    tbl_company_mock_template.syncIndexes(),
    tbl_company_mock_section.syncIndexes(),
    tbl_company_mock_question_rule.syncIndexes(),
    tbl_company_mock_template_version.syncIndexes(),
    tbl_company_mock_attempt_mapping.syncIndexes(),
  ]);
  return { synced: true };
}

export async function down() {
  if (mongoose.connection.readyState !== 1) return { dropped: 0 };
  const counts = await Promise.all([
    dropNamedIndexes(tbl_company_mock_template, ["institute_id_1_template_code_1", "company_id_1_status_1_is_deleted_1"]),
    dropNamedIndexes(tbl_company_mock_section, ["template_id_1_version_number_1_section_sequence_1"]),
    dropNamedIndexes(tbl_company_mock_question_rule, ["template_id_1"]),
    dropNamedIndexes(tbl_company_mock_template_version, ["template_id_1_version_number_1"]),
    dropNamedIndexes(tbl_company_mock_attempt_mapping, ["attempt_id_1", "student_id_1_template_id_1_version_number_1", "company_id_1_student_id_1"]),
  ]);
  return { dropped: counts.reduce((s, v) => s + v, 0) };
}
