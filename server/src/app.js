import "express-async-errors";
import express from "express";
import http from "http";
import { Server } from "socket.io";
import morgan from "morgan";
import cookieParser from "cookie-parser";
import cloudinary from "cloudinary";
import cors from "cors";
import helmet from "helmet";
import { dirname } from "path";
import { fileURLToPath } from "url";
import path from "path";

// Config modules
import { setupSocketIO } from "./config/socket.js";
import { generalLimiter, authLimiter, paymentLimiter } from "./config/rateLimiter.js";
import { setupUploads } from "./config/uploads.js";

// Middleware
import errorHandlerMiddleware from "./middleware/errorHandlerMiddleware.js";
import requestContextMiddleware from "./middleware/requestContextMiddleware.js";
import logger from "./utils/logger.js";
import mongoSanitize from "express-mongo-sanitize";
import { sanitizeInput } from "./middleware/validationMiddleware.js";
import { cleanupUploadOnError } from "./middleware/fileUploadMiddleware.js";
import { requireIdempotency } from "./modules/idempotency/idempotencyMiddleware.js";

// Routers
import JobRouter from "./modules/job/job.route.js";
import OfferRouter from "./modules/offer/offer.route.js";
import OfferHistoryRouter from "./modules/offer/offerHistory.route.js";
import StudentOfferRouter from "./modules/offer/studentOffer.route.js";
import PlacementRecordRouter from "./modules/offer/placementRecord.route.js";
import DreamCompanyPolicyRouter from "./modules/offer/dreamCompanyPolicy.route.js";
import PlacementAnalyticsRouter from "./modules/analytics/placementAnalytics.route.js";
import PlacementDriveRouter from "./modules/placementDrive/placementDrive.route.js";
import NotificationRouter from "./modules/notifications/notification.route.js";
import StatsRouter from "./modules/dashboard/dashboard.route.js";
import UniversityRouter from "./modules/university/university.route.js";
import CompanyRouter from "./modules/company/company.route.js";
import CompanyMasterRouter from "./modules/company/company.master.route.js";
import CompanyContactRouter from "./modules/companyContacts/companyContact.route.js";
import CompanyRecruiterRouter from "./modules/companyRecruiters/companyRecruiter.route.js";
import RecruiterInvitationRouter from "./modules/companyRecruiters/recruiterInvitation.route.js";
import CompanyActivityRouter from "./modules/companyActivities/companyActivity.route.js";
import CompanyReminderRouter from "./modules/companyReminders/companyReminder.route.js";
import CompanyHiringHistoryRouter from "./modules/companyHiringHistory/companyHiringHistory.route.js";
import ApplicationRouter from "./modules/application/application.route.js";
import CollegeRouter from "./modules/college/college.route.js";
import BranchRouter from "./modules/branch/branch.route.js";
import DegreeRouter from "./modules/degree/degree.route.js";
import DegreeMasterRoutes from "./modules/degree/degreemaster.route.js";
import StudentRouter from "./modules/student/student.route.js";
import CvTemplateRouter from "./modules/student/cvTemplate.route.js";
import TPORouter from "./modules/tpo/tpo.route.js";
import authRouter from "./modules/auth/auth.route.js";
import LoginRouter from "./modules/auth/login.route.js";
import userRouter from "./modules/auth/user.route.js";
import DropdownRouter from "./modules/dropdown/dropdown.route.js";
import ExamRouter from "./modules/exam/exam.route.js";
import PaperRouter from "./modules/exam/paper.route.js";
import ContactRouter from "./modules/contact/contact.route.js";
import PaymentRouter from "./modules/subscription/payment.route.js";
import ExamPaymentRouter from "./modules/subscription/exampayment.route.js";
import RoundRouter from "./modules/interview/round.route.js";
import InterviewRouter from "./modules/interview/interview.route.js";
import RecruitmentSubscriptionRouter from "./modules/subscription/subscription.route.js";
import { getActivePlans } from "./modules/subscription/subscription.controller.js";
import PreparationRouter from "./modules/preparation/preparation.route.js";
import TestSeriesRouter from "./modules/testSeries/testSeries.route.js";
import ScheduledPracticeRouter from "./modules/scheduledPractice/scheduledPractice.route.js";
import CompanyMockTemplateRouter from "./modules/companyMockTemplate/companyMockTemplate.route.js";
import MockCampaignRouter from "./modules/mockCampaign/mockCampaign.route.js";
import SectionPerformanceRouter from "./modules/sectionPerformance/sectionPerformance.route.js";
import AssignmentRouter from "./modules/assignment/assignment.route.js";
import StudentPracticeRouter from "./modules/studentPractice/studentPractice.route.js";
import ImprovementReportRouter from "./modules/improvementReport/improvementReport.route.js";
import TestSchedulingNotificationRouter from "./modules/notifications/testSchedulingNotification.route.js";
import PracticeHistoryRouter from "./modules/practiceHistory/practiceHistory.route.js";
import ExamIntegrationRouter from "./modules/examIntegration/examIntegration.route.js";
import CodingProblemRouter from "./modules/codingProblem/codingProblem.route.js";
import TrainingRouter from "./modules/training/training.route.js";
import CertificateRouter from "./modules/certificate/certificate.route.js";
import ReadinessRouter from "./modules/readiness/readiness.route.js";
import CareerAssistantRouter from "./modules/careerAssistant/careerAssistant.route.js";
import ResumeAnalysisRouter from "./modules/resumeAnalysis/resumeAnalysis.route.js";
import MockInterviewRouter from "./modules/mockInterview/mockInterview.route.js";
import AiGovernanceRouter from "./modules/aiGovernance/aiGovernance.route.js";
import AiGatewayRouter from "./modules/aiIntegration/aiGateway.route.js";
import AiHistoryRouter from "./modules/aiHistory/aiHistory.route.js";
import AiQualityRouter from "./modules/aiQuality/aiQuality.route.js";
import CareerEventRouter from "./modules/careerEvent/careerEvent.route.js";
import AlumniRouter from "./modules/alumni/alumni.route.js";
import MentorshipRouter from "./modules/mentorship/mentorship.route.js";
import PlacementPolicyRouter from "./modules/placementPolicy/placementPolicy.route.js";
import RecruiterPortalRouter from "./modules/recruiterPortal/recruiterPortal.route.js";
import MultiInstitutionRouter from "./modules/multiInstitution/multiInstitution.route.js";
import CalendarIntegrationsRouter from "./modules/calendarIntegrations/calendarIntegration.route.js";
import EnterpriseApiRouter from "./modules/enterpriseApi/enterpriseApi.route.js";
import EnterpriseAccessRouter from "./modules/enterpriseAccess/enterpriseAccess.route.js";
import UploadRouter from "./modules/upload/upload.route.js";
import JobFinderRouter from "./modules/jobFinder/jobFinder.route.js";
import AcademicProfileRouter from "./modules/academicProfile/academicProfile.route.js";
import SkillsRouter from "./modules/skills/skills.route.js";
import ProjectsRouter from "./modules/projects/projects.route.js";
import CertificationsRouter from "./modules/certifications/certification.route.js";
import InternshipsRouter from "./modules/internships/internship.route.js";
import ResumeVersionsRouter from "./modules/resumeVersions/resumeVersion.route.js";
import DocumentsRouter from "./modules/documents/document.route.js";
import ProfileCompletenessRouter from "./modules/profileCompleteness/profileCompleteness.route.js";
import ProfilePolicyRouter from "./modules/profilePolicy/profilePolicy.route.js";
import RbacRouter, { rbacPublicRouter } from "./rbac/rbac.route.js";
import AuditRouter from "./modules/audit/audit.route.js";
import InstitutionSettingsRouter from "./modules/college/institutionSettings.route.js";
import MarketplaceOpportunityRouter from "./modules/marketplace/opportunity.route.js";

import { authenticateUser, requireStudentSubscription } from "./middleware/authMiddleware.js";
import { processRazorpayWebhook } from "./services/subscription.service.js";
import { uploadProfileImage, validateUploadedFile } from "./middleware/fileUploadMiddleware.js";
import { studentValidation } from "./middleware/validationMiddleware.js";
import { createStudent } from "./modules/student/student.controller.js";

const allowedOrigins = [
  "https://thespotcampus.netlify.app",
  ...(process.env.CLIENT_URL
    ? process.env.CLIENT_URL.split(",").map(url => url.trim())
    : ["http://localhost:5173", "http://localhost:4173", "http://localhost:5174"])
];

const app = express();
app.set("trust proxy", 1);

// Middleware to clean client IP address (removing port number if forwarded by reverse proxy like IIS ARR)
app.use((req, res, next) => {
  const rawIp = req.ip;
  if (rawIp) {
    let cleanIp = rawIp;
    if (cleanIp.includes('.')) {
      cleanIp = cleanIp.split(':')[0];
    } else if (cleanIp.startsWith('[') && cleanIp.includes(']')) {
      cleanIp = cleanIp.substring(1, cleanIp.indexOf(']'));
    }
    Object.defineProperty(req, 'ip', {
      value: cleanIp,
      configurable: true,
      enumerable: true,
      writable: true
    });
  }
  next();
});

const server = http.createServer(app);

// Socket.IO for real-time proctoring
const io = new Server(server, {
  cors: {
    origin: allowedOrigins,
    credentials: true,
  },
});

// Setup Socket.IO Event Handlers
setupSocketIO(io);

// Cloudinary config
cloudinary.config({
  cloud_name: process.env.CLOUD_NAME || process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUD_API_KEY || process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUD_API_SECRET || process.env.CLOUDINARY_API_SECRET,
});

const __dirname = dirname(fileURLToPath(import.meta.url));
const serverRoot = path.resolve(__dirname, "..");

// Security & correlation middleware
app.use(requestContextMiddleware);
app.use(helmet({ contentSecurityPolicy: false }));
app.use(mongoSanitize());
app.use(
  cors({
    origin: allowedOrigins,
    credentials: true,
  })
);

if (process.env.NODE_ENV === "development") {
  app.use(morgan("dev"));
}



// Serve uploaded files securely
setupUploads(app, serverRoot);

app.use(cookieParser());

// Razorpay webhooks must be mounted before express.json() and outside authenticateUser
// so signature verification receives the exact raw request body.
const handleRazorpayWebhook = async (req, res) => {
  try {
    const rawPayload = Buffer.isBuffer(req.body) ? req.body.toString("utf8") : req.body;
    const result = await processRazorpayWebhook(rawPayload, req.headers["x-razorpay-signature"]);
    return res.status(result.status).json({ msg: result.msg });
  } catch {
    return res.status(400).json({ msg: "Invalid webhook payload" });
  }
};
app.post("/api/payment/webhook", express.raw({ type: "application/json", limit: "2mb" }), handleRazorpayWebhook);
app.post("/api/recruitment-subscription/webhook", express.raw({ type: "application/json", limit: "2mb" }), handleRazorpayWebhook);

app.use(express.json({ limit: "10mb" }));
app.use(express.urlencoded({ extended: true, limit: "10mb" }));

// Input sanitization middleware
app.use(sanitizeInput);

// Apply rate limiting & idempotency
app.use("/api/", generalLimiter); // General rate limiting for all API routes
app.use("/api/", requireIdempotency); // Enforce request idempotency (anti-duplicate guard)
app.use("/api/auth", authLimiter); // Strict limiting for auth routes
app.use("/api/login", authLimiter); // Strict limiting for login routes
app.use("/api/order", paymentLimiter); // Strict limiting for payment routes
app.use("/api/payment", paymentLimiter); // Strict limiting for payment routes

// Health check
app.get("/api/test", (req, res) => {
  res.json({ message: "The Spot Campus Final API v2.0 - Running" });
});

// Certificate Transparency report endpoint
app.post("/api/ct-report", (req, res) => {
  logger.info({
    module: "securityReports",
    requestId: req.requestId,
    message: "CT Report received",
    context: { body: req.body },
  });
  res.status(200).json({ received: true, requestId: req.requestId });
});

// Content Security Policy violation report endpoint
app.post("/api/csp-report", (req, res) => {
  logger.warn({
    module: "securityReports",
    requestId: req.requestId,
    errorCode: "CSP_VIOLATION",
    message: "CSP Violation received",
    context: { body: req.body },
  });
  res.status(200).json({ received: true, requestId: req.requestId });
});

// Mount Routes directly
app.use("/api/job-finder", authenticateUser, JobFinderRouter);
app.use("/api/jobs", authenticateUser, JobRouter);
app.use("/api/placement-drives", authenticateUser, PlacementDriveRouter);
app.use("/api/notifications", authenticateUser, NotificationRouter);
app.use("/api/stats", authenticateUser, StatsRouter);
app.use("/api/contact", ContactRouter);
app.use("/api/university", UniversityRouter);
app.use("/api/dropdown", DropdownRouter);
app.use("/api/order", authenticateUser, PaymentRouter);
app.use("/api/payment", authenticateUser, PaymentRouter);
app.use("/api/aiexam", authenticateUser, ExamPaymentRouter);
app.use("/api/exam", authenticateUser, ExamRouter);
app.use("/api/paper", authenticateUser, PaperRouter);
app.use("/api/rounds", authenticateUser, RoundRouter);
app.use("/api/interviews", authenticateUser, InterviewRouter);
app.get("/api/recruitment-subscription/plans/active", getActivePlans);
app.use("/api/recruitment-subscription", authenticateUser, RecruitmentSubscriptionRouter);
app.use("/api/preparation", authenticateUser, requireStudentSubscription, PreparationRouter);
app.use("/api/test-series", authenticateUser, TestSeriesRouter);
app.use("/api/scheduled-practice", authenticateUser, ScheduledPracticeRouter);
app.use("/api/company-mock-templates", authenticateUser, CompanyMockTemplateRouter);
app.use("/api/mock-campaigns", authenticateUser, MockCampaignRouter);
app.use("/api/section-performance", authenticateUser, SectionPerformanceRouter);
app.use("/api/assignments", authenticateUser, AssignmentRouter);
app.use("/api/student-practice", authenticateUser, StudentPracticeRouter);
app.use("/api/improvement-reports", authenticateUser, ImprovementReportRouter);
app.use("/api/test-notifications", authenticateUser, TestSchedulingNotificationRouter);
app.use("/api/practice-history", authenticateUser, PracticeHistoryRouter);
app.use("/api/student/assessments", authenticateUser, ExamIntegrationRouter);
app.use("/api/coding-problems", authenticateUser, CodingProblemRouter);
app.use("/api/training", authenticateUser, TrainingRouter);
app.use("/api/certificates", CertificateRouter);
app.use("/api/readiness", authenticateUser, ReadinessRouter);
app.use("/api/career-assistant", authenticateUser, CareerAssistantRouter);
app.use("/api/resume-analysis", authenticateUser, ResumeAnalysisRouter);
app.use("/api/mock-interviews", authenticateUser, MockInterviewRouter);
app.use("/api/ai-governance", authenticateUser, AiGovernanceRouter);
app.use("/api/ai", authenticateUser, AiGatewayRouter);
app.use("/api/ai-history", authenticateUser, AiHistoryRouter);
app.use("/api/ai-quality", authenticateUser, AiQualityRouter);
app.use("/api/career-events", authenticateUser, CareerEventRouter);
app.use("/api/alumni", authenticateUser, AlumniRouter);
app.use("/api/mentorship", authenticateUser, MentorshipRouter);
app.use("/api/placement-policies", authenticateUser, PlacementPolicyRouter);
app.use("/api/recruiter", authenticateUser, RecruiterPortalRouter);
app.use("/api/multi-institution", authenticateUser, MultiInstitutionRouter);
app.use("/api/calendar-integrations", authenticateUser, CalendarIntegrationsRouter);
app.use("/api/enterprise-api", authenticateUser, EnterpriseApiRouter);
app.use("/api/enterprise-access", authenticateUser, EnterpriseAccessRouter);
app.use("/api/upload", UploadRouter);
app.use("/api/company", CompanyRouter);
app.use("/api/companies", authenticateUser, CompanyMasterRouter);
app.use("/api/company-contacts", authenticateUser, CompanyContactRouter);
app.use("/api/company-recruiters", authenticateUser, CompanyRecruiterRouter);
app.use("/api/company-activities", authenticateUser, CompanyActivityRouter);
app.use("/api/recruiter-invitations", RecruiterInvitationRouter);
app.use("/api/reminders", authenticateUser, CompanyReminderRouter);
app.use("/api/hiring-history", authenticateUser, CompanyHiringHistoryRouter);
app.use("/api/application", authenticateUser, ApplicationRouter);
app.use("/api/offers", authenticateUser, OfferRouter);
app.use("/api/offer-history", authenticateUser, OfferHistoryRouter);
app.use("/api/student/offers", authenticateUser, StudentOfferRouter);
app.use("/api/placements", authenticateUser, PlacementRecordRouter);
app.use("/api/placement-policy", authenticateUser, DreamCompanyPolicyRouter);
app.use("/api/analytics", authenticateUser, PlacementAnalyticsRouter);
app.use("/api/college", CollegeRouter);
app.use("/api/audit-logs", authenticateUser, AuditRouter);
app.use("/api/institution-settings", authenticateUser, InstitutionSettingsRouter);
app.use("/api/opportunities", authenticateUser, MarketplaceOpportunityRouter);
app.use("/api/branch", authenticateUser, BranchRouter);
app.use("/api/degree", authenticateUser, DegreeRouter);
app.use("/api/degreeMaster", authenticateUser, DegreeMasterRoutes);
app.use("/api/student", authenticateUser, StudentRouter);
app.use("/api/academic-profile", authenticateUser, AcademicProfileRouter);
app.use("/api/skills", authenticateUser, SkillsRouter);
app.use("/api/projects", authenticateUser, ProjectsRouter);
app.use("/api/certifications", authenticateUser, CertificationsRouter);
app.use("/api/internships", authenticateUser, InternshipsRouter);
app.use("/api/resume-versions", ResumeVersionsRouter);
app.use("/api/documents", authenticateUser, DocumentsRouter);
app.use("/api/profile-completeness", authenticateUser, ProfileCompletenessRouter);
app.use("/api/profile-policy", ProfilePolicyRouter);
app.use("/api/cv-templates", authenticateUser, CvTemplateRouter);
app.post("/api/register", uploadProfileImage, validateUploadedFile, studentValidation, createStudent);
app.use("/api/tpo", authenticateUser, TPORouter);
app.use("/api/auth", authRouter);
app.use("/api/login", LoginRouter);
app.use("/api/logout", LoginRouter);
app.use("/api/users", authenticateUser, userRouter);
app.use("/api/rbac", rbacPublicRouter);
app.use("/api/rbac", authenticateUser, RbacRouter);




app.use("*", (req, res) => {
  res.status(404).json({ msg: "not found" });
});

// File upload error cleanup middleware
app.use(cleanupUploadOnError);

app.use(errorHandlerMiddleware);

export { app, server, io };
