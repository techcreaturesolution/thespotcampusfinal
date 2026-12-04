# S10-01 — Existing Exam Engine Audit

**Feature:** S10-01 — Existing Exam Engine Audit (Step 10 — Advanced Practice & Mock System)  
**Priority:** P1  
**Status:** COMPLETE

---

## A. Existing Exam Engine Architecture

The codebase currently contains **two distinct assessment engines** that serve different parts of the product lifecycle:

1. **Placement & Recruitment Exam Engine (`server/src/modules/exam/`)**:
   - Used for Company/TPO recruitment drives (Step 7: Aptitude, MCQ, Coding, Group Discussion).
   - Canonical models: `tbl_exam` (`exam.model.js`) and `tbl_paper` (`paper.model.js`).
   - Modern Step 7 services (`aptitude.service.js`, `coding.service.js`, `gd.service.js`) handle server-authoritative timers (`expires_at`), attempt limits, negative marking, question/option randomization, autosave, and `tbl_round_history_event` integration.
   - Legacy endpoints (`exam.controller.js`, `paper.controller.js`) remain mounted at `/api/exam` and `/api/paper`.

2. **Preparation & Practice Mock Engine (`server/src/modules/preparation/`)**:
   - Used for Student self-preparation, subjects, question bank, mock tests, daily challenges, previous-year papers, bookmarks, and progress tracking.
   - Mounted at `/api/preparation` behind `authenticateUser` + `requireStudentSubscription`.
   - Canonical models: `tbl_prep_subject`, `tbl_prep_subjectcategory`, `tbl_prep_question`, `tbl_prep_mocktest`, `tbl_prep_testattempt`, `tbl_prep_dailychallenge`, `tbl_prep_bookmark`, `tbl_prep_studentprogress`, `tbl_prep_pdfmaterial`.

---

## B. Frontend Modules

### Placement Exam UI (`client/src/`)
- `client/src/student/pages/StudentAptitudeTest.jsx` — Aptitude/MCQ student exam runner (overview, server `expires_at` countdown timer, auto-submit on timeout, option selection + autosave, submission result).
- `client/src/student/pages/StudentCodingTest.jsx` — Coding round runner (draft autosave, sample test run, solution submit, finalize).
- `client/src/student/pages/ExamPaper.jsx` & `ExamResult.jsx` — Legacy job-exam runner & result view.
- `client/src/tpo/components/AptitudeRoundManager.jsx` & `CodingRoundManager.jsx` — TPO/Recruiter configuration, question management, publish results.
- `client/src/company/components/CreateExamFromJDModal.jsx` — AI/JD-based exam generator.

### Preparation & Practice UI (`client/src/`)
- `client/src/student/pages/preparation/PreparationDashboard.jsx` — Hub for preparation features.
- `client/src/student/pages/preparation/MockTests.jsx` — Lists active mock tests (`company`, `subject`, `mixed`).
- `client/src/student/pages/preparation/TakeTest.jsx` — Mock test runner (question navigation, mark for review, autosave on selection, countdown timer, auto-submit).
- `client/src/student/pages/preparation/TestResult.jsx` — Displays score, accuracy, and question-by-question answer explanations after completion.
- `client/src/student/pages/preparation/PracticeSession.jsx` — Subject-wise untimed practice with instant answer reveal + bookmarks.
- `client/src/student/pages/preparation/SubjectPractice.jsx`, `PreviousYearPapers.jsx`, `DailyChallenge.jsx`, `PerformanceDashboard.jsx`, `Bookmarks.jsx`, `ReadingMaterial.jsx`.
- `client/src/admin/pages/preparation/ManageMockTests.jsx`, `ManageQuestions.jsx`, `ManageSubjects.jsx`, `ManagePdfs.jsx`, `CreateMockTestModal.jsx`.

---

## C. Backend Modules

- **Exam Module (`server/src/modules/exam/`)**: `exam.model.js`, `paper.model.js`, `exam.controller.js`, `exam.route.js`, `paper.controller.js`, `paper.route.js`, `aptitude.controller.js`, `aptitude.route.js`, `aptitude.service.js`, `coding.controller.js`, `coding.route.js`, `coding.service.js`, `codeExecution.service.js`, `gd.controller.js`, `gd.route.js`, `gd.service.js`.
- **Preparation Module (`server/src/modules/preparation/`)**: `preparation.route.js`, `mocktest/mocktest.controller.js`, `mocktest/mocktest.model.js`, `mocktest/testattempt.model.js`, `question/question.controller.js`, `question/question.model.js`, `subject/subject.controller.js`, `subject/subject.model.js`, `subject/subjectcategory.model.js`, `dailychallenge/dailychallenge.controller.js`, `dailychallenge/dailychallenge.model.js`, `bookmark/bookmark.controller.js`, `bookmark/bookmark.model.js`, `progress/progress.controller.js`, `progress/studentprogress.model.js`, `pdfmaterial/pdfmaterial.controller.js`, `pdfmaterial/pdfmaterial.model.js`.

---

## D. Database Models

| Model | Collection | Key Fields & Relationships | Indexes |
|---|---|---|---|
| `tbl_exam` | `tbl_exams` | `institute_id`, `company_id`, `job_id`, `placement_drive_id`, `assessment_kind`, embedded `questions[]` (`marks`, `negative_marks`, `difficulty`, `explanation`, `options[]`), `proctoring`, `status`, `lifecycle_status` | Company/Job/Drive refs |
| `tbl_paper` | `tbl_papers` | `institute_id`, `exam_id`, `student_id`, `application_id`, `attempt_number`, `expires_at`, `positive_marks`, `negative_marks`, `final_score`, `max_score`, `percentage`, `passed`, `evaluation_status`, `answers[]` | Student/Exam/Attempt |
| `tbl_prep_subject` | `tbl_prep_subjects` | `name`, `category`, `description`, `is_active` | Subject name/category |
| `tbl_prep_question` | `tbl_prep_questions` | `subject_id`, `category`, `company_id`, `company_name`, `year`, `question_text`, `options[]`, `correct_option_index`, `explanation`, `difficulty`, `tags[]`, `is_active`, `is_previous_year` | `{subject_id, difficulty}`, `{company_name, is_previous_year}`, `{is_active, difficulty}`, `{tags}` |
| `tbl_prep_mocktest` | `tbl_prep_mocktests` | `title`, `test_type` (`company\|subject\|mixed`), `company_name`, `subject_id`, `questions[]`, `total_questions`, `duration_minutes`, `negative_marking`, `negative_mark_value`, `marks_per_question`, `passing_percentage`, `randomize_questions`, `difficulty`, `is_active` | `{test_type, is_active}`, `{company_name}`, `{subject_id}` |
| `tbl_prep_testattempt` | `tbl_prep_testattempts` | `student_id`, `test_type` (`mock_test\|practice\|daily_challenge\|previous_year`), `mock_test_id`, `subject_id`, `answers[]` (`question_id`, `selected_option`, `is_correct`, `is_skipped`, `time_spent_seconds`), `score`, `max_score`, `accuracy`, `time_taken_seconds`, `status`, `started_at`, `completed_at` | `{student_id, test_type}`, `{student_id, mock_test_id}`, `{student_id, status}`, `{student_id, createdAt}` |
| `tbl_prep_studentprogress` | `tbl_prep_studentprogresses` | `student_id`, `total_questions_solved`, `total_correct`, `tests_attempted`, `overall_accuracy`, `current_streak`, `longest_streak`, `weekly_activity[]`, `subject_progress[]` | `student_id` |

**Schema Readiness for S10:** `tbl_prep_question`, `tbl_prep_mocktest`, and `tbl_prep_testattempt` already support multiple attempts, difficulty, subject/category, tags (topics), negative marking, and per-question timing. Future S10 features need optional additions (e.g., `topic` / `subtopic` on `Question`, `mode: "practice" | "mock" | "custom"` + `is_timed` + `instant_result` + `custom_config` on `MockTest` / `TestAttempt`, and `is_marked_for_review` in `AnswerSchema`).

---

## E. APIs

### Placement Exam APIs
- `GET /api/exam`, `POST /api/exam/from-jd`, `GET /api/exam/:id`, `PATCH /api/exam/:id`, `DELETE /api/exam/:id`, `GET /api/exam/detail/:id`, `PATCH /api/exam/:id/proctoring`
- `POST/GET /api/paper/:id`, `DELETE /api/paper/:id`, `POST /api/paper/session/:examId`, `POST /api/paper/:paperId/violation|snapshot|auto-submit`, `GET /api/paper/:paperId/proctoring`
- `POST /api/aptitude`, `PATCH /api/aptitude/:examId`, `POST /api/aptitude/:examId/questions`, `GET /api/aptitude/:examId/student/overview`, `POST /api/aptitude/:examId/student/start`, `PATCH /api/aptitude/student/attempts/:attemptId/answers`, `POST /api/aptitude/student/attempts/:attemptId/submit`
- `POST /api/coding`, `GET /api/coding/:examId/student/overview`, `POST /api/coding/:examId/student/start`, `PATCH /api/coding/student/attempts/:attemptId/draft`, `POST /api/coding/student/attempts/:attemptId/run`, `POST /api/coding/student/attempts/:attemptId/submit-solution`, `POST /api/coding/student/attempts/:attemptId/finalize`

### Preparation & Mock Test APIs (`/api/preparation/*`)
- Subjects: `GET /subjects/active`, `GET /subjects`, `POST/PATCH/DELETE /subjects` (Admin)
- Questions: `GET /questions` (now Admin-only), `GET /questions/practice/:subjectId`, `GET /questions/previous-year`, `POST/PATCH/DELETE /questions` (Admin)
- Mock Tests: `GET /mock-tests` (now Admin-only), `GET /mock-tests/active`, `POST/PATCH/DELETE /mock-tests` (Admin), `POST /mock-tests/:id/start`, `POST /mock-tests/save/:attemptId`, `POST /mock-tests/submit/:attemptId`, `GET /mock-tests/result/:attemptId`, `GET /mock-tests/my-attempts`
- Progress & Daily Challenge: `GET /progress`, `GET /progress/subjects`, `GET /progress/graphs`, `GET /progress/activity`, `POST /progress/practice/update`, `GET /daily-challenge`, `POST /daily-challenge/submit`

---

## F. Exam Lifecycle

- **Placement Aptitude/MCQ (`aptitude.service.js`)**: `DRAFT` -> `PUBLISHED` -> Student `overview` -> `start` (creates `tbl_paper` with `expires_at`, enforces `attempt_limit`) -> `saveAnswers` (autosave) -> `submit` (server-authoritative scoring + negative marking + expiry check) -> `publishResults` -> `tbl_round_history_event`.
- **Preparation Mock Test (`mocktest.controller.js`)**: Admin creates `MockTest` -> Student lists `/mock-tests/active` -> `POST /mock-tests/:id/start` (resumes `in_progress` attempt or samples questions & creates `TestAttempt`, sanitizes answers) -> `POST /mock-tests/save/:attemptId` (autosave) -> `POST /mock-tests/submit/:attemptId` (server grading, updates `StudentProgress`) -> `GET /mock-tests/result/:attemptId` (reveals answers & explanations only when `status === "completed"`).

---

## G. Scoring / Result Logic

- **Aptitude/MCQ (`aptitude.service.js`)**: Server-side grading per question `marks` and `negative_marks`, supports single/multiple choice, prevents duplicate submission, enforces `expires_at`.
- **Preparation Mock Test (`mocktest.controller.js`)**: Server-side grading against `dbQ.correct_option_index`, applies `marks_per_question` and `negative_mark_value` when `negative_marking` is true, floors score at `0`, computes `accuracy` and updates `StudentProgress`.

---

## H. Security Findings & Fixes Applied in S10-01

1. **[FIXED — HIGH] Answer-Key Leakage on `/api/preparation/questions` & `/api/preparation/mock-tests`:**
   - *Finding:* `GET /api/preparation/questions` and `GET /api/preparation/mock-tests` lacked `authorizePermissions("Admin")` in `preparation.route.js`, allowing any authenticated student to fetch full `Question` documents (`correct_option_index`, `options[].is_correct`, `explanation`) even for active mock tests.
   - *Fix:* Restricted `GET /questions` and `GET /mock-tests` to `Admin` via `authorizePermissions("Admin")`.
2. **[FIXED — HIGH] Client-Trusted `time_taken_seconds` & Unvalidated Option Indexes in `mocktest.controller.js`:**
   - *Finding:* `submitMockTest` accepted client-supplied `time_taken_seconds` instead of computing elapsed time solely from server `attempt.started_at`. Also, `NaN` or out-of-range option indexes were penalized as wrong answers instead of treated as skipped.
   - *Fix:* Enforced server-authoritative `finalTimeTaken = Math.min(elapsedSeconds, durationMinutes * 60)` from `attempt.started_at`, and added strict integer + bounds validation (`Number.isInteger(selectedOpt)` and `0 <= selectedOpt < dbQ.options.length`) in both `saveAttemptProgress` and `submitMockTest`.
3. **[DOCUMENTED — MEDIUM] Legacy `paper.controller.js` `createPaper`:**
   - `POST /api/paper/:id` does not check `question.marks` / `negative_marks` and lacks a duplicate-submitted guard if called again after completion. Modern Step 7 `/api/aptitude` already fixes this; legacy `/api/paper` should be deprecated in favor of `/api/aptitude` in future cleanup.

---

## I. Performance Findings

- `mocktest.controller.js` uses `$sample` aggregation for random question selection and indexed `TestAttempt` queries (`{ student_id, mock_test_id }`, `{ student_id, status }`).
- `TakeTest.jsx` triggers an autosave `POST` on every click; future S10 enhancements should debounce rapid clicks or batch dirty answers.
- `getAllPaper` in legacy `paper.controller.js` has an N+1 loop (`for (const paper of uniquePapers)`) querying `tbl_application` and `tbl_candidate_round` individually.

---

## J. Code Quality Findings

- Two parallel test systems exist (`exam` for placement drives vs `preparation` for practice/mocks) — **do not merge them** destructively; instead extend `preparation` for S10 Advanced Practice & Mock System while reusing shared validation/sanitization patterns.
- `MockTest.randomize_questions` uses `questions.sort(() => Math.random() - 0.5)` (biased shuffle); should be replaced with Fisher-Yates shuffle in S10.

---

## K. Reusable Components

- **Backend:** `tbl_prep_question`, `tbl_prep_mocktest`, `tbl_prep_testattempt`, `tbl_prep_studentprogress`, `tbl_prep_subject`, `sanitizeQuestionsForStudent`, `updateStudentProgress`, `authorizePermissions`, `requireStudentSubscription`.
- **Frontend:** `TakeTest.jsx`, `TestResult.jsx`, `PracticeSession.jsx`, `MockTests.jsx`, `PerformanceDashboard.jsx`, `PreparationDashboard.jsx`, `formatRemainingSeconds` (`client/src/utils/aptitudeRound.js`).

---

## L. Missing Capabilities (for S10-02+)

- Custom test generator (student-configurable topic/subject/difficulty/count/timed-or-untimed).
- Option-level randomization & Fisher-Yates shuffling.
- Instant-result / tutor practice mode inside `TestAttempt` (currently `PracticeSession` is stateless on client until page end, not persisted per-question in `TestAttempt`).
- Weak-topic identification & topic-level accuracy analytics (only subject-level progress exists in `StudentProgress`).
- Mock test leaderboard / percentile ranking across students.
- Server-persisted `is_marked_for_review` flag per answer.

---

## M. Recommended Changes (Deferred to S10-02+)

1. Add `topic` / `subtopic` fields on `tbl_prep_question` and `custom_config`, `is_timed`, `instant_result` on `tbl_prep_mocktest` / `tbl_prep_testattempt` via migration.
2. Add `is_marked_for_review` boolean to `AnswerSchema` in `testattempt.model.js`.
3. Replace `Array.sort(() => Math.random() - 0.5)` with Fisher-Yates shuffle and add option shuffling with index mapping.
4. Add weak-topic aggregation pipeline over `TestAttempt` + `Question` tags/subjects.
5. Add mock-test ranking/percentile endpoint using `TestAttempt` aggregation.

---

## N. Compatibility with Advanced Practice & Mock System

| Capability | Existing Implementation | Status | Required Change | Priority |
|---|---|---|---|---|
| Exam creation | `tbl_exam` (`aptitude.service.js`) & `tbl_prep_mocktest` (`mocktest.controller.js`) | READY | Reuse `tbl_prep_mocktest` for practice/mocks | P1 |
| Question bank | `tbl_prep_question` with `subject_id`, `difficulty`, `tags`, `explanation`, `is_previous_year` | READY | Add optional `topic` field if finer granularity needed | P1 |
| Exam configuration | `duration_minutes`, `marks_per_question`, `negative_marking`, `passing_percentage`, `randomize_questions` | PARTIAL | Add `is_timed`, `instant_result`, `shuffle_options`, `custom_config` | P1 |
| Timer | Server `started_at` + `remaining_seconds` in `mocktest.controller.js`; `expires_at` in `aptitude.service.js` | READY | Optional untimed mode support (`duration_minutes: 0 / null`) | P1 |
| Randomization | `$sample` + `sort(() => Math.random() - 0.5)` in `mocktest.controller.js` | PARTIAL | Replace with Fisher-Yates + add option randomization | P2 |
| Attempt management | `tbl_prep_testattempt` (`in_progress`, `completed`, `abandoned`) + resume support | READY | Persist `is_marked_for_review` & custom test metadata | P1 |
| Answer submission | `submitMockTest` grades authoritatively against DB `correct_option_index` | READY | None (integer/bounds validation fixed in S10-01) | P1 |
| Autosave | `saveAttemptProgress` + `TakeTest.jsx` auto-saves on selection | PARTIAL | Add debounce/batching & persist `is_marked_for_review` | P2 |
| Scoring | `marks_per_question` + `Math.max(score, 0)` | READY | None | P1 |
| Negative marking | `negative_marking` + `negative_mark_value` in `MockTest` & `submitMockTest` | READY | None | P1 |
| Result generation | `getTestResult` + `TestResult.jsx` (answers hidden until `completed`) | READY | Add topic-wise breakdown in result view | P2 |
| Attempt history | `getMyAttempts` paginated completed attempts | READY | Add filtering by `subject_id`, `difficulty`, `mode` | P2 |
| Practice mode | `PracticeSession.jsx` + `getPracticeQuestions` (stateless UI) | PARTIAL | Persist practice sessions in `TestAttempt` for analytics | P1 |
| Mock mode | `MockTests.jsx` + `TakeTest.jsx` + `mocktest.controller.js` | READY | Add percentile/leaderboard if required | P1 |
| Multiple attempts | `TestAttempt` allows multiple completed attempts per `mock_test_id` | READY | Add `attempt_number` / max-attempt config if needed | P1 |
| Topic-wise practice | `tags[]` + `category` exist on `Question`, no topic practice endpoint | PARTIAL | Add topic filter & topic-based test generation API | P1 |
| Difficulty-based tests | `difficulty` (`easy\|medium\|hard\|mixed`) exists on `Question` & `MockTest` | PARTIAL | Wire difficulty filter into `startMockTest` `$sample` & practice | P1 |
| Performance analytics | `StudentProgress` tracks overall accuracy, streaks, and `subject_progress[]` | PARTIAL | Add weak-topic detection & difficulty/time analytics | P1 |
