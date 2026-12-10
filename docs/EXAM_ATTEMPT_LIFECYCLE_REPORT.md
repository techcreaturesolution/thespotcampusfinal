# EXAM TIMER, AUTOSAVE, RECOVERY & AUTO-SUBMISSION ARCHITECTURE REPORT

## 1. Audit Summary & Lifecycle Architecture

- **Authoritative Timestamps (`TestAttemptSchema`)**:
  - Added `expires_at`, `auto_submitted`, `submission_reason` (`manual`, `timeout`, `auto_worker`), `last_question_index`, `last_saved_at`, and per-answer `marked_for_review`, `client_seq`, `updated_at`, indexed by `{ status: 1, expires_at: 1 }`.
- **Attempt Limits & Scheduling (`MockTestSchema`)**:
  - Added `max_attempts`, `available_from`, and `available_until` enforced in `startMockTest` (`403 ASSESSMENT_NOT_STARTED`, `403 START_DEADLINE_PASSED`, `403 ATTEMPT_LIMIT_REACHED`).
  - Existing `in_progress` attempt is resumed (`resumed: true`) with server-computed `remaining_seconds` — never restarted on refresh. If expired on resume, it is auto-finalized immediately.

---

## 2. Autosave, Stale-Write Protection & Recovery

- `POST /api/preparation/mock-tests/save/:attemptId` (`saveAttemptProgress`):
  - Enforces expiry (`now >= expires_at` -> atomically finalizes and returns `409 ATTEMPT_EXPIRED`).
  - Ignores client `time_taken_seconds` (server computes elapsed time from `started_at`).
  - Uses monotonic `client_seq` per question so out-of-order stale writes cannot overwrite newer answers.
  - Persists `marked_for_review` and `last_question_index`.
- `GET /api/preparation/mock-tests/attempt/:attemptId/recover` (`recoverAttemptState`):
  - Verifies attempt ownership (`403` for other students), auto-finalizes if expired, and returns sanitized questions, saved answers, `marked_for_review`, `last_question_index`, and server `remaining_seconds`.

---

## 3. Background Auto-Submission & Recovery Instructions

- [attemptExpiry.worker.js](file:///d:/Ravi/Radhe/thespotcampusfinal/server/src/modules/preparation/mocktest/attemptExpiry.worker.js) runs every 30s from [server.js](file:///d:/Ravi/Radhe/thespotcampusfinal/server/server.js) (`startAttemptExpiryWorker` / `stopAttemptExpiryWorker`).
- Uses `finalizeMockTestAttempt` with atomic `TestAttempt.findOneAndUpdate({ _id, student_id, status: "in_progress" }, ...)` so concurrent worker sweeps, expiry-on-save, and manual submits can finalize an attempt **at most once**.
- **Server Restart Recovery**: Because `expires_at` is persisted in MongoDB and swept by `processExpiredMockTestAttempts()` on startup/tick + checked inline on `recoverAttemptState` / `saveAttemptProgress` / `startMockTest`, server restarts never lose timers or leave expired attempts ungraded.
