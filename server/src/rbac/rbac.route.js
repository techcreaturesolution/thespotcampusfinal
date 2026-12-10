import { Router } from "express";
import {
  authorizePermissions,
  requireModulePermissions,
} from "../middleware/authMiddleware.js";
import { CANONICAL_ROLES, PERMISSIONS } from "./roleRegistry.js";
import {
  acceptRbacInvitationHandler,
  createRbacUserHandler,
  getCoordinatorOverviewHandler,
  getDepartmentCoordinatorOverviewHandler,
  getEvaluatorMentorOverviewHandler,
  getRbacMeHandler,
  getRbacRegistryHandler,
  getRbacScopeOptionsHandler,
  getRbacUserDetailHandler,
  getScopedCoordinatorExamHandler,
  getScopedEvaluatorExamHandler,
  getScopedEvaluatorInterviewHandler,
  getScopedMentorStudentHandler,
  listRbacUsersHandler,
  resendRbacInvitationHandler,
  updateUserPermissionsHandler,
  updateUserScopeHandler,
  updateUserStatusHandler,
} from "./rbac.controller.js";

export const rbacPublicRouter = Router();
rbacPublicRouter.post("/invitations/:token/accept", acceptRbacInvitationHandler);

const router = Router();
const PROVISIONING_ROLES = [
  CANONICAL_ROLES.SUPER_ADMIN,
  CANONICAL_ROLES.UNIVERSITY_ADMIN,
  CANONICAL_ROLES.COLLEGE_ADMIN,
  CANONICAL_ROLES.TPO_PLACEMENT_OFFICER,
];

router.get("/me", getRbacMeHandler);
router.get("/registry", getRbacRegistryHandler);
router.get(
  "/scope-options",
  authorizePermissions(...PROVISIONING_ROLES),
  requireModulePermissions(PERMISSIONS.RBAC_MANAGE),
  getRbacScopeOptionsHandler,
);

router.get(
  "/users",
  authorizePermissions(...PROVISIONING_ROLES),
  requireModulePermissions(PERMISSIONS.RBAC_MANAGE),
  listRbacUsersHandler,
);

router.post(
  "/users",
  authorizePermissions(...PROVISIONING_ROLES),
  requireModulePermissions(PERMISSIONS.RBAC_MANAGE),
  createRbacUserHandler,
);

router.get(
  "/users/:userId",
  authorizePermissions(...PROVISIONING_ROLES),
  requireModulePermissions(PERMISSIONS.RBAC_MANAGE),
  getRbacUserDetailHandler,
);

router.patch(
  "/users/:userId/permissions",
  authorizePermissions(...PROVISIONING_ROLES),
  requireModulePermissions(PERMISSIONS.RBAC_MANAGE),
  updateUserPermissionsHandler,
);

router.patch(
  "/users/:userId/scope",
  authorizePermissions(...PROVISIONING_ROLES),
  requireModulePermissions(PERMISSIONS.RBAC_MANAGE),
  updateUserScopeHandler,
);

router.patch(
  "/users/:userId/status",
  authorizePermissions(...PROVISIONING_ROLES),
  requireModulePermissions(PERMISSIONS.RBAC_MANAGE),
  updateUserStatusHandler,
);

router.post(
  "/users/:userId/resend-invite",
  authorizePermissions(...PROVISIONING_ROLES),
  requireModulePermissions(PERMISSIONS.RBAC_MANAGE),
  resendRbacInvitationHandler,
);

// Academic & Training Coordinator scoped endpoints
router.get(
  "/coordinator/overview",
  authorizePermissions(
    CANONICAL_ROLES.ACADEMIC_TRAINING_COORDINATOR,
    CANONICAL_ROLES.SUPER_ADMIN,
    CANONICAL_ROLES.COLLEGE_ADMIN,
    CANONICAL_ROLES.TPO_PLACEMENT_OFFICER,
  ),
  getCoordinatorOverviewHandler,
);

router.get(
  "/coordinator/exams/:examId",
  authorizePermissions(
    CANONICAL_ROLES.ACADEMIC_TRAINING_COORDINATOR,
    CANONICAL_ROLES.SUPER_ADMIN,
  ),
  requireModulePermissions(PERMISSIONS.EXAM_MANAGE),
  getScopedCoordinatorExamHandler,
);

// Evaluator & Mentor scoped endpoints
router.get(
  "/evaluator-mentor/overview",
  authorizePermissions(
    CANONICAL_ROLES.EVALUATOR_MENTOR,
    CANONICAL_ROLES.SUPER_ADMIN,
  ),
  getEvaluatorMentorOverviewHandler,
);

router.get(
  "/evaluator-mentor/exams/:examId",
  authorizePermissions(
    CANONICAL_ROLES.EVALUATOR_MENTOR,
    CANONICAL_ROLES.SUPER_ADMIN,
  ),
  requireModulePermissions(PERMISSIONS.ASSIGNED_EXAM_EVALUATE),
  getScopedEvaluatorExamHandler,
);

router.get(
  "/evaluator-mentor/interviews/:interviewId",
  authorizePermissions(
    CANONICAL_ROLES.EVALUATOR_MENTOR,
    CANONICAL_ROLES.SUPER_ADMIN,
  ),
  requireModulePermissions(PERMISSIONS.ASSIGNED_INTERVIEW_EVALUATE),
  getScopedEvaluatorInterviewHandler,
);

router.get(
  "/evaluator-mentor/students/:studentId/mentoring",
  authorizePermissions(
    CANONICAL_ROLES.EVALUATOR_MENTOR,
    CANONICAL_ROLES.SUPER_ADMIN,
  ),
  requireModulePermissions(PERMISSIONS.ASSIGNED_STUDENT_MENTOR),
  getScopedMentorStudentHandler,
);

// Department Placement Coordinator scoped endpoints
router.get(
  "/department-coordinator/overview",
  authorizePermissions(
    CANONICAL_ROLES.DEPARTMENT_PLACEMENT_COORDINATOR,
    CANONICAL_ROLES.SUPER_ADMIN,
    CANONICAL_ROLES.COLLEGE_ADMIN,
    CANONICAL_ROLES.TPO_PLACEMENT_OFFICER,
  ),
  requireModulePermissions(PERMISSIONS.DEPARTMENT_STUDENT_VIEW),
  getDepartmentCoordinatorOverviewHandler,
);

export default router;
