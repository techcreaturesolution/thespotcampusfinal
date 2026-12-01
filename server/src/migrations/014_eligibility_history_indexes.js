import EligibilityHistory from "../modules/eligibility/eligibilityHistory.model.js";

export const id = "014_eligibility_history_indexes";
export const description =
  "Create immutable EligibilityHistory compound query and idempotency indexes";

export async function up() {
  await EligibilityHistory.syncIndexes();
}
