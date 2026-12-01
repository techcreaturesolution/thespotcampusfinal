import EligibilityResult from "../modules/eligibility/eligibilityResult.model.js";

export const id = "013_eligibility_result_indexes";
export const description = "Ensure compound unique and query indexes exist for EligibilityResult";

export async function up() {
  await EligibilityResult.syncIndexes();
}

export async function down() {
  // Indexes are non-destructive; no-op on rollback
}
