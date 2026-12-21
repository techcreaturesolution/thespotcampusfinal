import React, { lazy, Suspense } from "react";
import {
  createBrowserRouter,
  RouterProvider,
} from "react-router-dom";

import { ToastContainer } from "react-toastify";
import Loading from "./common/components/Loading";
import RoleGuard from "./common/components/RoleGuard";
import UnauthorizedPage from "./common/pages/UnauthorizedPage";
import ForbiddenPage from "./common/pages/ForbiddenPage";

// Common / base components
const Landing = lazy(() => import("./common/pages/Landing"));
const SignIn = lazy(() => import("./common/pages/SignIn"));
const DashboardLayout = lazy(() => import("./common/pages/DashboardLayout"));
const VideoInterview = lazy(() => import("./common/pages/VideoInterview"));
const ErrorPage = lazy(() => import("./common/pages/ErrorPage"));
const SignUpStudent = lazy(() => import("./common/pages/SignUpStudent"));
const SignUpCompany = lazy(() => import("./common/pages/SignUpCompany"));
const SignUpUniversity = lazy(() => import("./common/pages/SignUpUniversity"));
const SignUpCollege = lazy(() => import("./common/pages/SignUpCollege"));
const Profile = lazy(() => import("./common/pages/Profile"));
const AccountDeletionRequest = lazy(() => import("./common/pages/AccountDeletionRequest"));
const PrivacyPolicy = lazy(() => import("./common/pages/PrivacyPolicy"));
const TermsOfService = lazy(() => import("./common/pages/TermsOfService"));
const ForgotPassword = lazy(() => import("./common/pages/ForgotPassword"));
const ResetPassword = lazy(() => import("./common/pages/ResetPassword"));
const ViewPdf = lazy(() => import("./common/pages/ViewPdf"));

// Admin Pages
const AdminManageUniversity = lazy(() => import("./admin/pages/ManageUniversity"));
const AdminManageCollege = lazy(() => import("./admin/pages/ManageCollege"));
const AdminManageCompany = lazy(() => import("./admin/pages/ManageCompany"));
const AdminManageStudent = lazy(() => import("./admin/pages/ManageStudent"));
const AdminManageTpo = lazy(() => import("./admin/pages/ManageTpo"));
const AdminManageRecruitmentPlans = lazy(() => import("./admin/pages/ManageRecruitmentPlans"));
const AdminContactList = lazy(() => import("./admin/pages/ContactList"));
const AdminManageCvTemplates = lazy(() => import("./admin/pages/ManageCvTemplates"));
const AdminReport = lazy(() => import("./admin/pages/AdminReport"));
const AdminAllTransactions = lazy(() => import("./admin/pages/AllTransactions"));
const AdminManageSubjects = lazy(() => import("./admin/pages/preparation/ManageSubjects"));
const AdminManageQuestions = lazy(() => import("./admin/pages/preparation/ManageQuestions"));
const AdminManageMockTests = lazy(() => import("./admin/pages/preparation/ManageMockTests"));
const AdminManagePdfs = lazy(() => import("./admin/pages/preparation/ManagePdfs"));
const RolePermissionsManager = lazy(() => import("./admin/pages/RolePermissionsManager"));
const AcceptRbacInvite = lazy(() => import("./common/pages/AcceptRbacInvite"));
const AcademicCoordinatorDashboard = lazy(() => import("./common/pages/AcademicCoordinatorDashboard"));
const EvaluatorMentorDashboard = lazy(() => import("./common/pages/EvaluatorMentorDashboard"));
const DepartmentCoordinatorDashboard = lazy(() => import("./common/pages/DepartmentCoordinatorDashboard"));

// Student Pages
const StudentJobFinder = lazy(() => import("./student/pages/JobFinder"));
const StudentOpeningList = lazy(() => import("./student/pages/OpeningList"));
const StudentApplyList = lazy(() => import("./student/pages/ApplyList"));
const StudentExamPaper = lazy(() => import("./student/pages/ExamPaper"));
const StudentAptitudeTest = lazy(() => import("./student/pages/StudentAptitudeTest"));
const StudentCodingTest = lazy(() => import("./student/pages/StudentCodingTest"));
const StudentGdRound = lazy(() => import("./student/pages/StudentGdRound"));
const StudentTechnicalInterview = lazy(() => import("./student/pages/StudentTechnicalInterview"));
const EvaluatorDashboard = lazy(() => import("./tpo/pages/EvaluatorDashboard"));
const InterviewCalendarPage = lazy(() => import("./tpo/pages/InterviewCalendarPage"));
const StudentFeedbackView = lazy(() => import("./student/pages/StudentFeedbackView"));
const PanelScoreComparisonPage = lazy(() => import("./tpo/pages/PanelScoreComparisonPage"));
const StageDecisionsPage = lazy(() => import("./tpo/pages/StageDecisionsPage"));
const StageAdvancementPage = lazy(() => import("./tpo/pages/StageAdvancementPage"));
const ApplicationTimelinePage = lazy(() => import("./tpo/pages/ApplicationTimelinePage"));
const JobEligibilityOperationsPage = lazy(() => import("./common/components/JobEligibilityOperationsPage"));
const RoundExecutionHubPage = lazy(() => import("./tpo/pages/RoundExecutionHubPage"));
const SessionEvaluationPage = lazy(() => import("./tpo/pages/SessionEvaluationPage"));
const FeedbackDashboardPage = lazy(() => import("./tpo/pages/FeedbackDashboardPage"));
const OffersManagementPage = lazy(() => import("./tpo/pages/OffersManagementPage"));
const StudentOffersPage = lazy(() => import("./student/pages/StudentOffersPage"));
const StudentOffersPortfolioPage = lazy(() => import("./student/pages/StudentOffersPortfolioPage"));
const StudentJoiningPage = lazy(() => import("./student/pages/StudentJoiningPage"));
const JoiningDashboardPage = lazy(() => import("./tpo/pages/JoiningDashboardPage"));
const DreamCompanyPolicyPage = lazy(() => import("./tpo/pages/DreamCompanyPolicyPage"));
const PlacementsDashboardPage = lazy(() => import("./tpo/pages/PlacementsDashboardPage"));
const StudentPlacementPage = lazy(() => import("./student/pages/StudentPlacementPage"));
const OfferHistoryPage = lazy(() => import("./pages/OfferHistoryPage"));
const MultipleOffersManagementPage = lazy(() => import("./tpo/pages/MultipleOffersManagementPage"));
const StudentExamResult = lazy(() => import("./student/pages/ExamResult"));
const StudentInterviews = lazy(() => import("./student/pages/StudentInterviews"));
const Plans = lazy(() => import("./student/pages/Plans"));
const StudentResumeBuilder = lazy(() => import("./student/pages/ResumeBuilder"));
const StudentAcademicProfile = lazy(() => import("./student/pages/AcademicProfilePage"));
const StudentTechnicalSkills = lazy(() => import("./student/pages/TechnicalSkillsPage"));
const StudentProjects = lazy(() => import("./student/pages/ProjectsPage"));
const StudentCertifications = lazy(() => import("./student/pages/CertificationsPage"));
const StudentInternships = lazy(() => import("./student/pages/InternshipsPage"));
const StudentResumeVersions = lazy(() => import("./student/pages/ResumeVersionsPage"));
const StudentDocuments = lazy(() => import("./student/pages/DocumentsPage"));
const PreparationDashboard = lazy(() => import("./student/pages/preparation/PreparationDashboard"));
const PreviousYearPapers = lazy(() => import("./student/pages/preparation/PreviousYearPapers"));
const MockTests = lazy(() => import("./student/pages/preparation/MockTests"));
const StudentTestSeries = lazy(() => import("./student/pages/preparation/StudentTestSeries"));
const StudentScheduledTests = lazy(() => import("./student/pages/preparation/StudentScheduledTests"));
const StudentCompanyMocks = lazy(() => import("./student/pages/preparation/StudentCompanyMocks"));
const StudentMockCampaigns = lazy(() => import("./student/pages/preparation/StudentMockCampaigns"));
const StudentSectionPerformance = lazy(() => import("./student/pages/preparation/StudentSectionPerformance"));
const StudentAssignments = lazy(() => import("./student/pages/preparation/StudentAssignments"));
const StudentCodingLibrary = lazy(() => import("./student/pages/preparation/StudentCodingLibrary"));
const StudentCodingProblemDetail = lazy(() => import("./student/pages/preparation/StudentCodingProblemDetail"));
const StudentTrainingDashboard = lazy(() => import("./student/pages/preparation/StudentTrainingDashboard"));
const StudentReadinessDashboard = lazy(() => import("./student/pages/preparation/StudentReadinessDashboard"));
const StudentCareerAssistant = lazy(() => import("./student/pages/preparation/StudentCareerAssistant"));
const StudentResumeAnalysis = lazy(() => import("./student/pages/preparation/StudentResumeAnalysis"));
const StudentMissingSkills = lazy(() => import("./student/pages/preparation/StudentMissingSkills"));
const StudentMockInterview = lazy(() => import("./student/pages/preparation/StudentMockInterview"));
const StudentCareerRecommendations = lazy(() => import("./student/pages/preparation/StudentCareerRecommendations"));
const StudentPerformanceInsights = lazy(() => import("./student/pages/preparation/StudentPerformanceInsights"));
const StudentAiUsage = lazy(() => import("./student/pages/preparation/StudentAiUsage"));
const StudentAiHistory = lazy(() => import("./student/pages/preparation/StudentAiHistory"));
const StudentCareerEvents = lazy(() => import("./student/pages/preparation/StudentCareerEvents"));
const AlumniDirectoryPage = lazy(() => import("./student/pages/preparation/AlumniDirectoryPage"));
const AlumniMentorshipPage = lazy(() => import("./student/pages/preparation/AlumniMentorshipPage"));
const PlacementPolicyPage = lazy(() => import("./tpo/pages/PlacementPolicyPage"));
const DocumentManagementPage = lazy(() => import("./student/pages/preparation/DocumentManagementPage"));
const RecruiterPortalPage = lazy(() => import("./recruiter/pages/RecruiterPortalPage"));
const MultiInstitutionCampaignsPage = lazy(() => import("./recruiter/pages/MultiInstitutionCampaignsPage"));
const CalendarIntegrationsPage = lazy(() => import("./student/pages/preparation/CalendarIntegrationsPage"));
const EnterpriseApiPage = lazy(() => import("./admin/pages/EnterpriseApiPage"));
const EnterpriseAccessPage = lazy(() => import("./admin/pages/EnterpriseAccessPage"));
const StudentPracticeDashboard = lazy(() => import("./student/pages/preparation/StudentPracticeDashboard"));
const StudentImprovementReports = lazy(() => import("./student/pages/preparation/StudentImprovementReports"));
const StudentPracticeHistory = lazy(() => import("./student/pages/preparation/StudentPracticeHistory"));
const TakeTest = lazy(() => import("./student/pages/preparation/TakeTest"));
const TestResult = lazy(() => import("./student/pages/preparation/TestResult"));
const SubjectPractice = lazy(() => import("./student/pages/preparation/SubjectPractice"));
const PracticeSession = lazy(() => import("./student/pages/preparation/PracticeSession"));
const ReadingMaterial = lazy(() => import("./student/pages/preparation/ReadingMaterial"));
const DailyChallenge = lazy(() => import("./student/pages/preparation/DailyChallenge"));
const PerformanceDashboard = lazy(() => import("./student/pages/preparation/PerformanceDashboard"));
const Bookmarks = lazy(() => import("./student/pages/preparation/Bookmarks"));

// Company Pages
const CompanyManageJob = lazy(() => import("./company/pages/ManageJob"));
const CompanyInterviews = lazy(() => import("./company/pages/CompanyInterviews"));
const CompanyRoundManagement = lazy(() => import("./company/pages/RoundManagement"));
const CompanyApplicants = lazy(() => import("./company/pages/CompanyApplications"));
const CompanyContactsPage = lazy(() => import("./company/pages/CompanyContactsPage"));
const CompanyRecruitersPage = lazy(() => import("./company/pages/CompanyRecruitersPage"));
const CompanyActivityPage = lazy(() => import("./company/pages/CompanyActivityPage"));
const CompanyRemindersPage = lazy(() => import("./company/pages/CompanyRemindersPage"));
const CompanyHiringHistoryPage = lazy(() => import("./company/pages/CompanyHiringHistoryPage"));
const AcceptRecruiterInvite = lazy(() => import("./company/pages/AcceptRecruiterInvite"));

// College Pages
const CollegeManageJob = lazy(() => import("./college/pages/ManageJob"));
const CollegeManageStudent = lazy(() => import("./college/pages/ManageStudent"));
const CollegeManageDegree = lazy(() => import("./college/pages/ManageDegree"));
const CollegeManageBranch = lazy(() => import("./college/pages/ManageBranch"));
const CollegeManageTpo = lazy(() => import("./college/pages/ManageTpo"));
const CollegeApplications = lazy(() => import("./college/pages/CollegeApplications"));

// University Pages
const UniversityManageJob = lazy(() => import("./university/pages/ManageJob"));
const UniversityManageStudent = lazy(() => import("./university/pages/ManageStudent"));
const UniversityManageDegree = lazy(() => import("./university/pages/ManageDegree"));
const UniversityManageCollege = lazy(() => import("./university/pages/ManageCollege"));

// TPO Pages
const TpoManageJob = lazy(() => import("./tpo/pages/ManageJob"));
const TpoManageStudent = lazy(() => import("./tpo/pages/ManageStudent"));
const TpoApplications = lazy(() => import("./tpo/pages/TpoApplications"));
const PlacementDrivesPage = lazy(() => import("./common/pages/PlacementDrives"));




const router = createBrowserRouter([
  {
    path: "/",
    element: <Landing />,
    errorElement: <ErrorPage />,
  },
  {
    path: "/sign-in",
    element: <SignIn />,
  },
  {
    path: "/sign-up-student",
    element: <SignUpStudent />,
  },
  {
    path: "/sign-up-company",
    element: <SignUpCompany />,
  },
  {
    path: "/sign-up-university",
    element: <SignUpUniversity />,
  },
  {
    path: "/sign-up-college",
    element: <SignUpCollege />,
  },
  {
    path: "/account-deletion-request",
    element: <AccountDeletionRequest />,
  },
  {
    path: "/privacy-policy",
    element: <PrivacyPolicy />,
  },
  {
    path: "/terms-of-service",
    element: <TermsOfService />,
  },
  {
    path: "/forgot-password",
    element: <ForgotPassword />,
  },
  {
    path: "/reset-password/:token",
    element: <ResetPassword />,
  },
  {
    path: "/accept-recruiter-invite/:token",
    element: <AcceptRecruiterInvite />,
  },
  {
    path: "/accept-rbac-invite/:token",
    element: <AcceptRbacInvite />,
  },
  {
    path: "/view-pdf",
    element: <ViewPdf />,
  },
  {
    path: "/unauthorized",
    element: <UnauthorizedPage />,
  },
  {
    path: "/forbidden",
    element: <ForbiddenPage />,
  },
  {
    path: "/dashboard",
    element: <DashboardLayout />,
    children: [
      { index: true, element: null },

      // Shared Video Interview
      { path: "video-interview/:roomId", element: <RoleGuard><VideoInterview /></RoleGuard> },

      // Shared Exam Results
      { path: "exam-result/:id", element: <RoleGuard allowedRoles={["Admin", "Student", "Company"]}><StudentExamResult /></RoleGuard> },
      { path: "company/exam-result/:id", element: <RoleGuard allowedRoles={["Admin", "Company"]}><StudentExamResult /></RoleGuard> },

      // Admin Pages
      { path: "admin/manage-university", element: <RoleGuard allowedRoles={["Admin"]}><AdminManageUniversity /></RoleGuard> },
      { path: "admin/manage-college", element: <RoleGuard allowedRoles={["Admin"]}><AdminManageCollege /></RoleGuard> },
      { path: "admin/manage-company", element: <RoleGuard allowedRoles={["Admin"]}><AdminManageCompany /></RoleGuard> },
      { path: "admin/manage-student", element: <RoleGuard allowedRoles={["Admin"]}><AdminManageStudent /></RoleGuard> },
      { path: "admin/manage-tpo", element: <RoleGuard allowedRoles={["Admin"]}><AdminManageTpo /></RoleGuard> },
      { path: "admin/placement-drives", element: <RoleGuard allowedRoles={["Admin"]}><PlacementDrivesPage /></RoleGuard> },
      { path: "admin/manage-recruitment-plans", element: <RoleGuard allowedRoles={["Admin"]}><AdminManageRecruitmentPlans /></RoleGuard> },
      { path: "admin/preparation/subjects", element: <RoleGuard allowedRoles={["Admin", "Academic & Training Coordinator"]}><AdminManageSubjects /></RoleGuard> },
      { path: "admin/preparation/questions", element: <RoleGuard allowedRoles={["Admin", "Academic & Training Coordinator"]}><AdminManageQuestions /></RoleGuard> },
      { path: "admin/preparation/mock-tests", element: <RoleGuard allowedRoles={["Admin", "Academic & Training Coordinator"]}><AdminManageMockTests /></RoleGuard> },
      { path: "admin/preparation/pdfs", element: <RoleGuard allowedRoles={["Admin", "Academic & Training Coordinator"]}><AdminManagePdfs /></RoleGuard> },
      { path: "admin/contact-list", element: <RoleGuard allowedRoles={["Admin"]}><AdminContactList /></RoleGuard> },
      { path: "admin/manage-cv-templates", element: <RoleGuard allowedRoles={["Admin"]}><AdminManageCvTemplates /></RoleGuard> },
      { path: "admin/reports", element: <RoleGuard allowedRoles={["Admin"]}><AdminReport /></RoleGuard> },
      { path: "admin/transactions", element: <RoleGuard allowedRoles={["Admin"]}><AdminAllTransactions /></RoleGuard> },
      { path: "admin/role-permissions", element: <RoleGuard allowedRoles={["Super Admin", "University Admin", "College Admin", "TPO / Placement Officer"]}><RolePermissionsManager /></RoleGuard> },
      { path: "admin/profile", element: <RoleGuard allowedRoles={["Admin"]}><Profile /></RoleGuard> },
      { path: "academic-coordinator", element: <RoleGuard allowedRoles={["Academic & Training Coordinator", "Super Admin", "College Admin", "TPO / Placement Officer"]}><AcademicCoordinatorDashboard /></RoleGuard> },
      { path: "evaluator-mentor", element: <RoleGuard allowedRoles={["Evaluator & Mentor", "Super Admin"]}><EvaluatorMentorDashboard /></RoleGuard> },
      { path: "department-coordinator", element: <RoleGuard allowedRoles={["Department Placement Coordinator", "Super Admin", "College Admin", "TPO / Placement Officer"]}><DepartmentCoordinatorDashboard /></RoleGuard> },

      // Student Pages
      { path: "student/job-finder", element: <RoleGuard allowedRoles={["Student"]}><StudentJobFinder /></RoleGuard> },
      { path: "student/opening-list", element: <RoleGuard allowedRoles={["Student"]}><StudentOpeningList /></RoleGuard> },
      { path: "student/apply", element: <RoleGuard allowedRoles={["Student"]}><StudentOpeningList /></RoleGuard> },
      { path: "student/alumni", element: <RoleGuard allowedRoles={["Student"]}><AlumniDirectoryPage /></RoleGuard> },
      { path: "student/placement-drives", element: <RoleGuard allowedRoles={["Student"]}><PlacementDrivesPage /></RoleGuard> },
      { path: "student/apply-list", element: <RoleGuard allowedRoles={["Student"]}><StudentApplyList /></RoleGuard> },
      { path: "student/exam-paper/:id", element: <RoleGuard allowedRoles={["Student"]}><StudentExamPaper /></RoleGuard> },
      { path: "student/aptitude/:examId", element: <RoleGuard allowedRoles={["Student"]}><StudentAptitudeTest /></RoleGuard> },
      { path: "student/mcq/:examId", element: <RoleGuard allowedRoles={["Student"]}><StudentAptitudeTest /></RoleGuard> },
      { path: "student/coding/:examId", element: <RoleGuard allowedRoles={["Student"]}><StudentCodingTest /></RoleGuard> },
      { path: "student/preparation/coding-library", element: <RoleGuard allowedRoles={["Student"]}><StudentCodingLibrary /></RoleGuard> },
      { path: "student/preparation/coding-library/:problemId", element: <RoleGuard allowedRoles={["Student"]}><StudentCodingProblemDetail /></RoleGuard> },
      { path: "student/gd/:examId", element: <RoleGuard allowedRoles={["Student"]}><StudentGdRound /></RoleGuard> },
      { path: "student/technical-interview/:examId", element: <RoleGuard allowedRoles={["Student"]}><StudentTechnicalInterview /></RoleGuard> },
      { path: "student/hr-interview/:examId", element: <RoleGuard allowedRoles={["Student"]}><StudentTechnicalInterview /></RoleGuard> },
      { path: "student/feedback/:sessionId", element: <RoleGuard allowedRoles={["Student"]}><StudentFeedbackView /></RoleGuard> },
      { path: "interviews/:sessionId/scores", element: <RoleGuard allowedRoles={["Admin", "TPO", "College", "Company", "Recruiter"]}><PanelScoreComparisonPage /></RoleGuard> },
      { path: "interviews/:sessionId/evaluate", element: <RoleGuard allowedRoles={["Admin", "TPO", "College", "Company", "Recruiter", "Evaluator", "Faculty"]}><SessionEvaluationPage /></RoleGuard> },
      { path: "stages/:stageId/decisions", element: <RoleGuard allowedRoles={["Admin", "TPO", "College", "Company", "Recruiter"]}><StageDecisionsPage /></RoleGuard> },
      { path: "stages/:stageId/advancement", element: <RoleGuard allowedRoles={["Admin", "TPO", "College", "Company", "Recruiter"]}><StageAdvancementPage /></RoleGuard> },
      { path: "applications/:applicationId/timeline", element: <RoleGuard allowedRoles={["Admin", "TPO", "College", "Company", "Recruiter", "Student"]}><ApplicationTimelinePage /></RoleGuard> },
      { path: "jobs/:id/eligibility", element: <RoleGuard allowedRoles={["TPO", "College", "Admin", "Company", "Recruiter"]}><JobEligibilityOperationsPage /></RoleGuard> },
      { path: "rounds/aptitude/:examId?", element: <RoleGuard allowedRoles={["Admin", "TPO", "College", "Company", "Recruiter"]}><RoundExecutionHubPage fixedRoundType="APTITUDE" /></RoleGuard> },
      { path: "rounds/mcq/:examId?", element: <RoleGuard allowedRoles={["Admin", "TPO", "College", "Company", "Recruiter"]}><RoundExecutionHubPage fixedRoundType="MCQ" /></RoleGuard> },
      { path: "rounds/coding/:examId?", element: <RoleGuard allowedRoles={["Admin", "TPO", "College", "Company", "Recruiter"]}><RoundExecutionHubPage fixedRoundType="CODING" /></RoleGuard> },
      { path: "rounds/gd/:examId?", element: <RoleGuard allowedRoles={["Admin", "TPO", "College", "Company", "Recruiter"]}><RoundExecutionHubPage fixedRoundType="GROUP_DISCUSSION" /></RoleGuard> },
      { path: "rounds/technical-interview/:examId?", element: <RoleGuard allowedRoles={["Admin", "TPO", "College", "Company", "Recruiter"]}><RoundExecutionHubPage fixedRoundType="TECHNICAL_INTERVIEW" /></RoleGuard> },
      { path: "rounds/hr-interview/:examId?", element: <RoleGuard allowedRoles={["Admin", "TPO", "College", "Company", "Recruiter"]}><RoundExecutionHubPage fixedRoundType="HR_INTERVIEW" /></RoleGuard> },
      { path: "rounds/manage/:roundType/:examId?", element: <RoleGuard allowedRoles={["Admin", "TPO", "College", "Company", "Recruiter"]}><RoundExecutionHubPage /></RoleGuard> },
      { path: "rounds/:examId/evaluators", element: <RoleGuard allowedRoles={["Admin", "TPO", "College", "Company", "Recruiter"]}><RoundExecutionHubPage defaultTab="evaluators" /></RoleGuard> },
      { path: "rounds/:examId/feedback", element: <RoleGuard allowedRoles={["Admin", "TPO", "College", "Company", "Recruiter"]}><FeedbackDashboardPage /></RoleGuard> },
      { path: "offers", element: <RoleGuard allowedRoles={["Admin", "TPO", "College", "Company", "Recruiter"]}><OffersManagementPage /></RoleGuard> },
      { path: "multiple-offers", element: <RoleGuard allowedRoles={["Admin", "TPO", "College", "Company", "Recruiter"]}><MultipleOffersManagementPage /></RoleGuard> },
      { path: "offers/:offerId/history", element: <RoleGuard allowedRoles={["Admin", "TPO", "College", "Company", "Recruiter"]}><OfferHistoryPage /></RoleGuard> },
      { path: "student/offers/:offerId/history", element: <RoleGuard allowedRoles={["Student"]}><OfferHistoryPage /></RoleGuard> },
      { path: "joining-status", element: <RoleGuard allowedRoles={["Admin", "TPO", "College", "Company", "Recruiter"]}><JoiningDashboardPage /></RoleGuard> },
      { path: "dream-company-policy", element: <RoleGuard allowedRoles={["Admin", "TPO", "College"]}><DreamCompanyPolicyPage /></RoleGuard> },
      { path: "placements", element: <RoleGuard allowedRoles={["Admin", "TPO", "College", "Company", "Recruiter"]}><PlacementsDashboardPage /></RoleGuard> },
      { path: "student/offers-portfolio", element: <RoleGuard allowedRoles={["Student"]}><StudentOffersPortfolioPage /></RoleGuard> },
      { path: "student/joining", element: <RoleGuard allowedRoles={["Student"]}><StudentJoiningPage /></RoleGuard> },
      { path: "student/placement", element: <RoleGuard allowedRoles={["Student"]}><StudentPlacementPage /></RoleGuard> },
      { path: "student/offers/:offerId?", element: <RoleGuard allowedRoles={["Student"]}><StudentOffersPage /></RoleGuard> },
      { path: "evaluator/assignments", element: <RoleGuard allowedRoles={["Admin", "TPO", "College", "Company", "Recruiter", "Evaluator", "Faculty"]}><EvaluatorDashboard /></RoleGuard> },
      { path: "interviews/calendar/:examId", element: <RoleGuard allowedRoles={["Admin", "TPO", "College", "Company", "Recruiter"]}><InterviewCalendarPage /></RoleGuard> },
      { path: "student/exam-result/:id", element: <StudentExamResult /> },
      { path: "student/my-interviews", element: <StudentInterviews /> },
      { path: "student/profile", element: <Profile /> },
      { path: "student/academic-profile", element: <StudentAcademicProfile /> },
      { path: "student/skills", element: <StudentTechnicalSkills /> },
      { path: "student/projects", element: <StudentProjects /> },
      { path: "student/certifications", element: <StudentCertifications /> },
      { path: "student/internships", element: <StudentInternships /> },
      { path: "student/resume-versions", element: <StudentResumeVersions /> },
      { path: "student/documents", element: <StudentDocuments /> },
      { path: "student/plans", element: <Plans /> },
      { path: "student/ai-cv-builder", element: <StudentResumeBuilder /> },
      { path: "student/preparation", element: <PreparationDashboard /> },
      { path: "student/preparation/previous-papers", element: <PreviousYearPapers /> },
      { path: "student/preparation/mock-tests", element: <MockTests /> },
      { path: "student/preparation/test-series", element: <StudentTestSeries /> },
      { path: "student/preparation/scheduled-tests", element: <StudentScheduledTests /> },
      { path: "student/preparation/company-mocks", element: <StudentCompanyMocks /> },
      { path: "student/preparation/mock-campaigns", element: <StudentMockCampaigns /> },
      { path: "student/preparation/section-performance", element: <StudentSectionPerformance /> },
      { path: "student/preparation/assignments", element: <StudentAssignments /> },
      { path: "student/preparation/practice-dashboard", element: <StudentPracticeDashboard /> },
      { path: "student/preparation/improvement-reports", element: <StudentImprovementReports /> },
      { path: "student/preparation/practice-history", element: <StudentPracticeHistory /> },
      { path: "student/preparation/take-test/:attemptId", element: <TakeTest /> },
      { path: "student/preparation/test-result/:attemptId", element: <TestResult /> },
      { path: "student/preparation/subjects", element: <SubjectPractice /> },
      { path: "student/preparation/practice/:subjectId", element: <PracticeSession /> },
      { path: "student/preparation/reading-material", element: <ReadingMaterial /> },
      { path: "student/preparation/daily-challenge", element: <DailyChallenge /> },
      { path: "student/preparation/performance", element: <PerformanceDashboard /> },
      { path: "student/preparation/bookmarks", element: <Bookmarks /> },

      // Company Pages
      { path: "company/manage-job", element: <RoleGuard allowedRoles={["Company", "Recruiter"]}><CompanyManageJob /></RoleGuard> },
      { path: "company/round-management/:jobId", element: <RoleGuard allowedRoles={["Company", "Recruiter"]}><CompanyRoundManagement /></RoleGuard> },
      { path: "company/applicants", element: <RoleGuard allowedRoles={["Company", "Recruiter"]}><CompanyApplicants /></RoleGuard> },
      { path: "company/company-interviews", element: <RoleGuard allowedRoles={["Company", "Recruiter"]}><CompanyInterviews /></RoleGuard> },
      { path: "company/contacts", element: <RoleGuard allowedRoles={["Company", "Recruiter"]}><CompanyContactsPage /></RoleGuard> },
      { path: "company/recruiters", element: <RoleGuard allowedRoles={["Company", "Recruiter"]}><CompanyRecruitersPage /></RoleGuard> },
      { path: "company/activity", element: <RoleGuard allowedRoles={["Company", "Recruiter"]}><CompanyActivityPage /></RoleGuard> },
      { path: "company/reminders", element: <RoleGuard allowedRoles={["Company", "Recruiter"]}><CompanyRemindersPage /></RoleGuard> },
      { path: "company/hiring-history", element: <RoleGuard allowedRoles={["Company", "Recruiter"]}><CompanyHiringHistoryPage /></RoleGuard> },
      { path: "company/profile", element: <RoleGuard allowedRoles={["Company", "Recruiter"]}><Profile /></RoleGuard> },

      // College Pages
      { path: "college/manage-job", element: <RoleGuard allowedRoles={["College"]}><CollegeManageJob /></RoleGuard> },
      { path: "college/placement-drives", element: <RoleGuard allowedRoles={["College"]}><PlacementDrivesPage /></RoleGuard> },
      { path: "college/manage-student", element: <RoleGuard allowedRoles={["College"]}><CollegeManageStudent /></RoleGuard> },
      { path: "college/manage-degree", element: <RoleGuard allowedRoles={["College"]}><CollegeManageDegree /></RoleGuard> },
      { path: "college/manage-branch", element: <RoleGuard allowedRoles={["College"]}><CollegeManageBranch /></RoleGuard> },
      { path: "college/manage-tpo", element: <RoleGuard allowedRoles={["College"]}><CollegeManageTpo /></RoleGuard> },
      { path: "college/applications", element: <RoleGuard allowedRoles={["College"]}><CollegeApplications /></RoleGuard> },
      { path: "college/profile", element: <RoleGuard allowedRoles={["College"]}><Profile /></RoleGuard> },

      // University Pages
      { path: "university/manage-college", element: <RoleGuard allowedRoles={["University"]}><UniversityManageCollege /></RoleGuard> },
      { path: "university/manage-job", element: <RoleGuard allowedRoles={["University"]}><UniversityManageJob /></RoleGuard> },
      { path: "university/manage-student", element: <RoleGuard allowedRoles={["University"]}><UniversityManageStudent /></RoleGuard> },
      { path: "university/manage-degree", element: <RoleGuard allowedRoles={["University"]}><UniversityManageDegree /></RoleGuard> },
      { path: "university/profile", element: <RoleGuard allowedRoles={["University"]}><Profile /></RoleGuard> },

      // TPO Pages
      { path: "tpo/manage-job", element: <RoleGuard allowedRoles={["TPO"]}><TpoManageJob /></RoleGuard> },
      { path: "tpo/placement-drives", element: <RoleGuard allowedRoles={["TPO"]}><PlacementDrivesPage /></RoleGuard> },
      { path: "tpo/manage-student", element: <RoleGuard allowedRoles={["TPO"]}><TpoManageStudent /></RoleGuard> },
      { path: "tpo/applications", element: <RoleGuard allowedRoles={["TPO"]}><TpoApplications /></RoleGuard> },
      { path: "tpo/profile", element: <RoleGuard allowedRoles={["TPO"]}><Profile /></RoleGuard> },
      { path: "*", element: <ErrorPage /> },
    ],
  },
  {
    path: "*",
    element: <ErrorPage />,
  },
]);

const App = () => {
  return (
    <>
      <Suspense fallback={<Loading />}>
        <RouterProvider router={router} />
      </Suspense>
      <ToastContainer position="top-right" autoClose={3000} />
    </>
  );
};

export default App;
