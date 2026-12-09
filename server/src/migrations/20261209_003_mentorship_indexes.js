export const migration = {
  id: "20261209_003_mentorship_indexes",
  description: "Add indexes for S15-03 Alumni Mentorship profiles, assignments, goals, sessions, and feedback",
  async up(db) {
    await db.collection("tbl_mentor_profiles").createIndex({ alumni_id: 1 }, { unique: true, name: "idx_mentor_alumni_unique" });
    await db.collection("tbl_mentor_profiles").createIndex(
      { institute_id: 1, status: 1, industry: 1 },
      { name: "idx_mentor_inst_status_industry" },
    );
    await db.collection("tbl_mentorship_assignments").createIndex(
      { mentor_id: 1, student_id: 1, status: 1 },
      { name: "idx_assignment_mentor_student_status" },
    );
    await db.collection("tbl_mentorship_goals").createIndex(
      { assignment_id: 1, status: 1 },
      { name: "idx_goal_assignment_status" },
    );
    await db.collection("tbl_mentorship_sessions").createIndex(
      { assignment_id: 1, scheduled_at: 1 },
      { name: "idx_session_assignment_date" },
    );
    await db.collection("tbl_mentorship_feedbacks").createIndex(
      { assignment_id: 1, author_role: 1 },
      { name: "idx_feedback_assignment_role" },
    );
  },
};

export default migration;
