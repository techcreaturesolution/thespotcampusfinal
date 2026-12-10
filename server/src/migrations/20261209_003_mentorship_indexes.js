export const id = "20261209_003_mentorship_indexes";
export const description = "Add indexes for S15-03 Alumni Mentorship profiles, assignments, goals, sessions, and feedback";

const INDEX_SPECS = [
  {
    collection: "tbl_mentor_profiles",
    key: { alumni_id: 1 },
    options: { unique: true, name: "idx_mentor_alumni_unique" },
  },
  {
    collection: "tbl_mentor_profiles",
    key: { institute_id: 1, status: 1, industry: 1 },
    options: { name: "idx_mentor_inst_status_industry" },
  },
  {
    collection: "tbl_mentorship_assignments",
    key: { mentor_id: 1, student_id: 1, status: 1 },
    options: { name: "idx_assignment_mentor_student_status" },
  },
  {
    collection: "tbl_mentorship_goals",
    key: { assignment_id: 1, status: 1 },
    options: { name: "idx_goal_assignment_status" },
  },
  {
    collection: "tbl_mentorship_sessions",
    key: { assignment_id: 1, scheduled_at: 1 },
    options: { name: "idx_session_assignment_date" },
  },
  {
    collection: "tbl_mentorship_feedbacks",
    key: { assignment_id: 1, author_role: 1 },
    options: { name: "idx_feedback_assignment_role" },
  },
];

export async function up(db, { dryRun = false } = {}) {
  if (!dryRun) {
    for (const spec of INDEX_SPECS) {
      await db.collection(spec.collection).createIndex(spec.key, spec.options);
    }
  }
  return {
    id,
    status: dryRun ? "dry-run" : "applied",
    dryRun,
    collections: [...new Set(INDEX_SPECS.map((s) => s.collection))],
  };
}

export async function down(db, { dryRun = false } = {}) {
  if (!dryRun) {
    for (const spec of INDEX_SPECS) {
      try {
        await db.collection(spec.collection).dropIndex(spec.options.name);
      } catch (err) {
        if (err?.codeName !== "IndexNotFound" && err?.code !== 27) throw err;
      }
    }
  }
  return {
    id,
    status: dryRun ? "dry-run" : "rolled-back",
    dryRun,
    collections: [...new Set(INDEX_SPECS.map((s) => s.collection))],
  };
}

export const migration = { id, description, up, down };
export default migration;
