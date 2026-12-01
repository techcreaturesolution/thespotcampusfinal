import { Router } from "express";
const router = Router();

import {
  getAllJobs,
  getAllJobsClg,
  getJobs,
  createJob,
  getJob,
  updateJob,
  deleteJob,
  approveJobForCollege,
  transitionJobLifecycle,
  createLifecycleActionHandler,
  getJobLifecycleHistory,
  getJobDraftReadiness,
  getJobCounts,
  expireDueJobsHandler,
  getReviewQueueHandler,
  getReviewDetailHandler,
  assignReviewerHandler,
  updateJobDeadlineHandler,
} from "./job.controller.js";
import {
  createEligibilityOverrideHandler,
  deleteSingleEligibilityRuleHandler,
  evaluateBulkEligibilityHandler,
  evaluateEligibilityHandler,
  getEligibilityRegistryHandler,
  getEligibilityResultsHandler,
  getEligibilityWithOverrideHandler,
  getJobEligibilityRulesHandler,
  getOpportunityEligibilityHistoryHandler,
  getStudentEligibilityHistoryHandler,
  getStudentEligibilityResultHandler,
  revertEligibilityOverrideHandler,
  upsertJobEligibilityRulesHandler,
  upsertSingleEligibilityRuleHandler,
} from "../eligibility/eligibilityRule.controller.js";
import { validateIdParam, jobValidation } from "../../middleware/validationMiddleware.js";
import { JOB_LIFECYCLE_ACTIONS, JOB_TYPE } from "../../utils/constants.js";

router.route("/").get(getAllJobs).post(jobValidation, createJob);
router.route("/internships").get((req, res, next) => {
  req.query.job_type = JOB_TYPE.INTERNSHIP;
  return getAllJobs(req, res, next);
});
router.route("/counts").get(getJobCounts);
router.route("/eligibility-rules/registry").get(getEligibilityRegistryHandler);
router.route("/review-queue").get(getReviewQueueHandler);
router.route("/expire-due").post(expireDueJobsHandler);
router.route("/college").get(getAllJobsClg);
router.route("/student").get(getJobs);
router.route("/:id/approve").patch(validateIdParam, approveJobForCollege);
router.route("/:id/lifecycle").get(validateIdParam, getJobLifecycleHistory).patch(validateIdParam, transitionJobLifecycle);
router.route("/:id/readiness").get(validateIdParam, getJobDraftReadiness);
router.route("/:id/deadline").patch(validateIdParam, updateJobDeadlineHandler);
router.route("/:id/review").get(validateIdParam, getReviewDetailHandler);
router.route("/:id/assign-reviewer").post(validateIdParam, assignReviewerHandler);
router.route("/:id/submit").post(validateIdParam, createLifecycleActionHandler(JOB_LIFECYCLE_ACTIONS.SUBMIT_REVIEW));
router.route("/:id/submit-review").post(validateIdParam, createLifecycleActionHandler(JOB_LIFECYCLE_ACTIONS.SUBMIT_REVIEW));
router.route("/:id/approve-lifecycle").post(validateIdParam, createLifecycleActionHandler(JOB_LIFECYCLE_ACTIONS.APPROVE));
router.route("/:id/request-changes").post(validateIdParam, createLifecycleActionHandler(JOB_LIFECYCLE_ACTIONS.REQUEST_CHANGES));
router.route("/:id/reject").post(validateIdParam, createLifecycleActionHandler(JOB_LIFECYCLE_ACTIONS.REJECT));
router.route("/:id/publish").post(validateIdParam, createLifecycleActionHandler(JOB_LIFECYCLE_ACTIONS.PUBLISH));
router.route("/:id/unpublish").post(validateIdParam, createLifecycleActionHandler(JOB_LIFECYCLE_ACTIONS.UNPUBLISH));
router.route("/:id/republish").post(validateIdParam, createLifecycleActionHandler(JOB_LIFECYCLE_ACTIONS.REPUBLISH));
router.route("/:id/pause").post(validateIdParam, createLifecycleActionHandler(JOB_LIFECYCLE_ACTIONS.PAUSE));
router.route("/:id/resume").post(validateIdParam, createLifecycleActionHandler(JOB_LIFECYCLE_ACTIONS.RESUME));
router.route("/:id/complete-hiring").post(validateIdParam, createLifecycleActionHandler(JOB_LIFECYCLE_ACTIONS.COMPLETE_HIRING));
router.route("/:id/close").post(validateIdParam, createLifecycleActionHandler(JOB_LIFECYCLE_ACTIONS.CLOSE));
router.route("/:id/cancel").post(validateIdParam, createLifecycleActionHandler(JOB_LIFECYCLE_ACTIONS.CANCEL));
router.route("/:id/archive").post(validateIdParam, createLifecycleActionHandler(JOB_LIFECYCLE_ACTIONS.ARCHIVE));
router
  .route("/:id/eligibility-rules")
  .get(validateIdParam, getJobEligibilityRulesHandler)
  .post(validateIdParam, upsertJobEligibilityRulesHandler)
  .put(validateIdParam, upsertJobEligibilityRulesHandler);
router
  .route("/:id/eligibility-rules/:ruleId")
  .put(validateIdParam, upsertSingleEligibilityRuleHandler)
  .delete(validateIdParam, deleteSingleEligibilityRuleHandler);
router.route("/:id/eligibility/evaluate").post(validateIdParam, evaluateEligibilityHandler);
router.route("/:id/eligibility/evaluate-bulk").post(validateIdParam, evaluateBulkEligibilityHandler);
router.route("/:id/eligibility/results").get(validateIdParam, getEligibilityResultsHandler);
router
  .route("/:id/eligibility/results/:studentId")
  .get(validateIdParam, getStudentEligibilityResultHandler);
router
  .route("/:id/eligibility/overrides/:studentId")
  .get(validateIdParam, getEligibilityWithOverrideHandler)
  .post(validateIdParam, createEligibilityOverrideHandler)
  .delete(validateIdParam, revertEligibilityOverrideHandler);
router
  .route("/:id/eligibility/overrides/:studentId/revert")
  .post(validateIdParam, revertEligibilityOverrideHandler);
router
  .route("/:id/eligibility/history")
  .get(validateIdParam, getOpportunityEligibilityHistoryHandler);
router
  .route("/:id/eligibility/history/:studentId")
  .get(validateIdParam, getStudentEligibilityHistoryHandler);
router
  .route("/:id")
  .get(validateIdParam, getJob)
  .patch(validateIdParam, jobValidation, updateJob)
  .delete(validateIdParam, deleteJob);

export default router;
