import tbl_student from "../student/student.model.js";
import tbl_company from "../company/company.model.js";
import tbl_job from "../job/job.model.js";
import tbl_application from "../application/application.model.js";
import tbl_college from "../college/college.model.js";
import tbl_university from "../university/university.model.js";
import tbl_exam from "../exam/exam.model.js";
import tbl_paper from "../exam/paper.model.js";
import tbl_tpo from "../tpo/tpo.model.js";
import tbl_interview from "../interview/interview.model.js";
import tbl_branch from "../branch/branch.model.js";
import tbl_degree from "../degree/degree.model.js";
import tbl_contact from "../contact/contact.model.js";
import tbl_payment from "../subscription/payment.model.js";
import { RecruitmentSubscription } from "../subscription/subscription.model.js";
import tbl_exam_payment from "../subscription/exampayment.model.js";
import { StatusCodes } from "http-status-codes";
import { CANONICAL_ROLES, normalizeRole } from "../../rbac/roleRegistry.js";
import { getTpoDashboardAnalytics } from "../analytics/tpoDashboard.service.js";

export const getDashboardStats = async (req, res) => {
  try {
    const canonicalRole = normalizeRole(req.user?.canonicalRole || req.user?.role);
    if (!req.user || !canonicalRole) {
      return res.status(StatusCodes.FORBIDDEN).json({ msg: "Unauthorized role for dashboard stats" });
    }

    let studentQuery = {};
    let companyQuery = {};
    let jobQuery = {};
    let applicationQuery = {};
    let collegeQuery = {};
    let universityQuery = {};
    let examQuery = {};
    let paperQuery = {};
    let tpoQuery = {};
    let interviewQuery = {};
    let branchQuery = {};
    let degreeQuery = {};
    let contactQuery = {};

    const applyEmptyScope = () => {
      const none = { _id: null };
      studentQuery = { ...none };
      companyQuery = { ...none };
      jobQuery = { ...none };
      applicationQuery = { ...none };
      collegeQuery = { ...none };
      universityQuery = { ...none };
      examQuery = { ...none };
      paperQuery = { ...none };
      tpoQuery = { ...none };
      interviewQuery = { ...none };
      branchQuery = { ...none };
      degreeQuery = { ...none };
      contactQuery = { ...none };
    };

    const applyCollegeScope = async (collegeId, degreeId = null, branchId = null) => {
      if (!collegeId) {
        applyEmptyScope();
        return;
      }

      studentQuery.college_id = collegeId;
      branchQuery.college_id = collegeId;
      tpoQuery.tpo_college_id = collegeId;
      degreeQuery.college_id = collegeId;
      collegeQuery._id = collegeId;
      universityQuery._id = null;

      if (degreeId) {
        studentQuery.degree_id = degreeId;
        branchQuery.degree_id = degreeId;
        degreeQuery._id = degreeId;
        jobQuery = {
          job_college: {
            $elemMatch: {
              job_college_id: collegeId,
              job_degree_id: degreeId,
            },
          },
        };
      } else {
        jobQuery = {
          $or: [
            { "job_college.job_college_id": collegeId },
            { approved_colleges: collegeId },
          ],
        };
      }

      if (branchId) {
        studentQuery.branch_id = branchId;
        branchQuery._id = branchId;
      }

      const students = await tbl_student.find(studentQuery).select("_id");
      const studentIds = students.map((s) => s._id);
      applicationQuery.student_id = { $in: studentIds };

      const jobs = await tbl_job.find(jobQuery).select("job_company_id");
      companyQuery._id = { $in: jobs.map((j) => j.job_company_id).filter(Boolean) };

      const exams = await tbl_exam.find({}).populate("job_id");
      const examIds = exams
        .filter((e) => {
          if (!e.job_id) return false;
          if (degreeId) {
            return e.job_id.job_college?.some(
              (jc) =>
                jc.job_college_id?.toString() === collegeId.toString() &&
                jc.job_degree_id?.toString() === degreeId.toString(),
            );
          }
          return (
            e.job_id.job_college?.some((jc) => jc.job_college_id?.toString() === collegeId.toString()) ||
            e.job_id.approved_colleges?.map((id) => id.toString()).includes(collegeId.toString())
          );
        })
        .map((e) => e._id);
      examQuery._id = { $in: examIds };
      paperQuery.student_id = { $in: studentIds };
      interviewQuery.student_id = { $in: studentIds };
      contactQuery._id = null;
    };

    if (canonicalRole === CANONICAL_ROLES.SUPER_ADMIN) {
      // Super Admin sees platform-wide stats
    } else if (canonicalRole === CANONICAL_ROLES.COLLEGE_ADMIN) {
      await applyCollegeScope(req.user.userId);
    } else if (canonicalRole === CANONICAL_ROLES.TPO_PLACEMENT_OFFICER) {
      const tpo = await tbl_tpo.findById(req.user.userId);
      if (tpo) {
        await applyCollegeScope(tpo.tpo_college_id, tpo.tpo_degree_id || null);
      } else {
        applyEmptyScope();
      }
    } else if (canonicalRole === CANONICAL_ROLES.DEPARTMENT_PLACEMENT_COORDINATOR) {
      const scopedCollegeId =
        req.user.scope?.collegeId || req.user.scope?.college_id || req.user.scope?.instituteId || null;
      const scopedDegreeId = req.user.scope?.degreeId || req.user.scope?.degree_id || null;
      const scopedBranchId = req.user.scope?.departmentId || req.user.scope?.branchId || null;
      await applyCollegeScope(scopedCollegeId, scopedDegreeId, scopedBranchId);
    } else if (
      canonicalRole === CANONICAL_ROLES.ACADEMIC_TRAINING_COORDINATOR ||
      canonicalRole === CANONICAL_ROLES.EVALUATOR_MENTOR
    ) {
      const scopedCollegeId =
        req.user.scope?.collegeId || req.user.scope?.college_id || req.user.scope?.instituteId || null;
      await applyCollegeScope(scopedCollegeId);
    } else if (canonicalRole === CANONICAL_ROLES.UNIVERSITY_ADMIN) {
      const colleges = await tbl_college.find({ college_university_id: req.user.userId }).select("_id");
      const collegeIds = colleges.map((c) => c._id);

      studentQuery.college_id = { $in: collegeIds };
      jobQuery = {
        $or: [
          { "job_college.job_college_id": { $in: collegeIds } },
          { approved_colleges: { $in: collegeIds } },
        ],
      };
      tpoQuery.tpo_college_id = { $in: collegeIds };
      collegeQuery.college_university_id = req.user.userId;
      universityQuery._id = req.user.userId;
      degreeQuery.college_id = { $in: collegeIds };
      branchQuery.college_id = { $in: collegeIds };

      const students = await tbl_student.find({ college_id: { $in: collegeIds } }).select("_id");
      const studentIds = students.map((s) => s._id);
      applicationQuery.student_id = { $in: studentIds };

      const jobs = await tbl_job.find(jobQuery).select("job_company_id");
      companyQuery._id = { $in: jobs.map((j) => j.job_company_id).filter(Boolean) };

      const exams = await tbl_exam.find({}).populate("job_id");
      const examIds = exams
        .filter((e) => {
          if (!e.job_id) return false;
          return (
            e.job_id.job_college?.some((jc) =>
              collegeIds.map((cid) => cid.toString()).includes(jc.job_college_id?.toString()),
            ) ||
            e.job_id.approved_colleges?.some((id) =>
              collegeIds.map((cid) => cid.toString()).includes(id.toString()),
            )
          );
        })
        .map((e) => e._id);
      examQuery._id = { $in: examIds };
      paperQuery.student_id = { $in: studentIds };
      interviewQuery.student_id = { $in: studentIds };
      contactQuery._id = null;
    } else if (canonicalRole === CANONICAL_ROLES.STUDENT) {
      studentQuery._id = req.user.userId;
      applicationQuery.student_id = req.user.userId;
      paperQuery.student_id = req.user.userId;
      interviewQuery.student_id = req.user.userId;

      const papers = await tbl_paper.find({ student_id: req.user.userId }).select("exam_id");
      const takenExamIds = papers.map((p) => p.exam_id).filter(Boolean);
      examQuery._id = { $in: takenExamIds };
      contactQuery._id = null;
    } else if (canonicalRole === CANONICAL_ROLES.RECRUITER_COMPANY_HR) {
      const targetCompanyId = req.user.companyId || req.user.userId;
      const jobs = await tbl_job.find({ job_company_id: targetCompanyId }).select("_id");
      const jobIds = jobs.map((j) => j._id);

      companyQuery._id = targetCompanyId;
      jobQuery.job_company_id = targetCompanyId;
      applicationQuery.job_id = { $in: jobIds };
      examQuery.job_id = { $in: jobIds };

      const exams = await tbl_exam.find({ job_id: { $in: jobIds } }).select("_id");
      const examIds = exams.map((e) => e._id);
      paperQuery.exam_id = { $in: examIds };

      interviewQuery.job_id = { $in: jobIds };
      studentQuery._id = null;
      collegeQuery._id = null;
      universityQuery._id = null;
      tpoQuery._id = null;
      branchQuery._id = null;
      degreeQuery._id = null;
      contactQuery._id = null;
    } else {
      return res.status(StatusCodes.FORBIDDEN).json({ msg: "Unauthorized role for dashboard stats" });
    }

    const [
      totalStudents,
      totalCompanies,
      totalJobs,
      totalApplications,
      totalColleges,
      totalUniversities,
      totalExams,
      totalPapers,
      totalTPOs,
      totalInterviews,
      totalBranches,
      totalDegrees,
      totalContacts,
    ] = await Promise.all([
      tbl_student.countDocuments(studentQuery),
      tbl_company.countDocuments(companyQuery),
      tbl_job.countDocuments(jobQuery),
      tbl_application.countDocuments(applicationQuery),
      tbl_college.countDocuments(collegeQuery),
      tbl_university.countDocuments(universityQuery),
      tbl_exam.countDocuments(examQuery),
      tbl_paper.countDocuments(paperQuery),
      tbl_tpo.countDocuments(tpoQuery),
      tbl_interview.countDocuments(interviewQuery),
      tbl_branch.countDocuments(branchQuery),
      tbl_degree.countDocuments(degreeQuery),
      tbl_contact.countDocuments(contactQuery),
    ]);

    const recentJobs = await tbl_job
      .find(jobQuery)
      .populate("job_company_id")
      .sort("-createdAt")
      .limit(5);

    const recentApplications = await tbl_application
      .find(applicationQuery)
      .populate("student_id")
      .populate("job_id")
      .sort("-createdAt")
      .limit(5);

    let placementSummary = null;
    if (
      [
        CANONICAL_ROLES.SUPER_ADMIN,
        CANONICAL_ROLES.UNIVERSITY_ADMIN,
        CANONICAL_ROLES.COLLEGE_ADMIN,
        CANONICAL_ROLES.TPO_PLACEMENT_OFFICER,
      ].includes(canonicalRole)
    ) {
      try {
        const tpoKpis = await getTpoDashboardAnalytics({}, req.user);
        placementSummary = tpoKpis?.summary || tpoKpis || null;
      } catch {
        placementSummary = null;
      }
    }

    res.status(StatusCodes.OK).json({
      stats: {
        totalStudents,
        totalCompanies,
        totalJobs,
        totalApplications,
        totalColleges,
        totalUniversities,
        totalExams,
        totalPapers,
        totalTPOs,
        totalInterviews,
        totalBranches,
        totalDegrees,
        totalContacts,
      },
      recentJobs,
      recentApplications,
    });
  } catch (error) {
    res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({ error: error.message });
  }
};

export const getAdminReport = async (req, res) => {
  try {
    // 1. Basic counts
    const [
      studentsCount,
      verifiedStudentsCount,
      pendingStudentsCount,
      companiesCount,
      approvedCompaniesCount,
      pendingCompaniesCount,
      rejectedCompaniesCount,
      collegesCount,
      approvedCollegesCount,
      pendingCollegesCount,
      rejectedCollegesCount,
      universitiesCount,
      tposCount,
      jobsCount,
      applicationsCount,
      examsCount,
      papersCount,
      interviewsCount,
      contactsCount,
    ] = await Promise.all([
      tbl_student.countDocuments({}),
      tbl_student.countDocuments({ isVerifiedByTPO: true }),
      tbl_student.countDocuments({ isVerifiedByTPO: false }),
      tbl_company.countDocuments({}),
      tbl_company.countDocuments({ company_verified: "Approved" }),
      tbl_company.countDocuments({ company_verified: { $nin: ["Approved", "Rejected"] } }),
      tbl_company.countDocuments({ company_verified: "Rejected" }),
      tbl_college.countDocuments({}),
      tbl_college.countDocuments({ college_verified: "Approved" }),
      tbl_college.countDocuments({ college_verified: { $nin: ["Approved", "Rejected"] } }),
      tbl_college.countDocuments({ college_verified: "Rejected" }),
      tbl_university.countDocuments({}),
      tbl_tpo.countDocuments({}),
      tbl_job.countDocuments({}),
      tbl_application.countDocuments({}),
      tbl_exam.countDocuments({}),
      tbl_paper.countDocuments({}),
      tbl_interview.countDocuments({}),
      tbl_contact.countDocuments({}),
    ]);

    // 2. Job states
    const [activeJobsCount, closedJobsCount] = await Promise.all([
      tbl_job.countDocuments({ job_status: { $ne: "0" } }),
      tbl_job.countDocuments({ job_status: "0" }),
    ]);

    // 3. Application states
    const [selectedAppsCount, rejectedAppsCount, pendingAppsCount] = await Promise.all([
      tbl_application.countDocuments({ final_result: "selected" }),
      tbl_application.countDocuments({ final_result: "rejected" }),
      tbl_application.countDocuments({ final_result: { $nin: ["selected", "rejected"] } }),
    ]);

    // 4. Financial Calculations & Combined Payment Logs
    // Student subscription payments
    const studentPayments = await tbl_payment.find({ status: "Paid" }).populate("user_id", "student_name student_email");
    const studentRevenue = studentPayments.reduce((sum, p) => sum + (p.amount || 0), 0);

    // Company subscription payments
    const companyPayments = await RecruitmentSubscription.find({ status: "Paid" }).populate("company_id", "company_name company_email").populate("plan_id", "plan_name");
    const companyRevenue = companyPayments.reduce((sum, p) => sum + (p.amount || 0), 0);

    // AI Exam payments
    const examPayments = await tbl_exam_payment.find({ status: "Paid" }).populate("user_id", "company_name company_email");
    const examRevenue = examPayments.reduce((sum, p) => sum + (p.amount || 0), 0);

    const totalRevenue = studentRevenue + companyRevenue + examRevenue;

    // Combined recent transactions
    const studentTx = studentPayments.map((p) => ({
      _id: p._id,
      user: p.user_name || p.user_id?.student_name || "Student",
      email: p.user_email || p.user_id?.student_email || "N/A",
      role: "Student",
      type: "Student Plan",
      plan: p.plan_name,
      amount: p.amount,
      createdAt: p.createdAt,
    }));

    const companyTx = companyPayments.map((p) => ({
      _id: p._id,
      user: p.company_id?.company_name || "Company",
      email: p.company_id?.company_email || "N/A",
      role: "Company",
      type: "Recruitment Subscription",
      plan: p.plan_id?.plan_name || "Company Plan",
      amount: p.amount,
      createdAt: p.createdAt,
    }));

    const examTx = examPayments.map((p) => ({
      _id: p._id,
      user: p.user_id?.company_name || "Company",
      email: p.user_id?.company_email || "N/A",
      role: "Company",
      type: "AI Exam Purchase",
      plan: "AI Exam Token",
      amount: p.amount,
      createdAt: p.createdAt,
    }));

    const recentTransactions = [...studentTx, ...companyTx, ...examTx]
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
      .slice(0, 10);

    // 5. Recent trends / placements
    const recentPlacements = await tbl_application
      .find({ final_result: "selected" })
      .populate("student_id", "student_name student_email college_id")
      .populate({
        path: "job_id",
        populate: {
          path: "job_company_id",
          model: "tbl_company",
          select: "company_name"
        }
      })
      .sort("-updatedAt")
      .limit(10);

    let placementSummary = null;
    if (
      [
        CANONICAL_ROLES.SUPER_ADMIN,
        CANONICAL_ROLES.UNIVERSITY_ADMIN,
        CANONICAL_ROLES.COLLEGE_ADMIN,
        CANONICAL_ROLES.TPO_PLACEMENT_OFFICER,
      ].includes(canonicalRole)
    ) {
      try {
        const tpoKpis = await getTpoDashboardAnalytics({}, req.user);
        placementSummary = tpoKpis?.summary || tpoKpis || null;
      } catch {
        placementSummary = null;
      }
    }

    res.status(StatusCodes.OK).json({
      counts: {
        students: studentsCount,
        verifiedStudents: verifiedStudentsCount,
        pendingStudents: pendingStudentsCount,
        companies: companiesCount,
        approvedCompanies: approvedCompaniesCount,
        pendingCompanies: pendingCompaniesCount,
        rejectedCompanies: rejectedCompaniesCount,
        colleges: collegesCount,
        approvedColleges: approvedCollegesCount,
        pendingColleges: pendingCollegesCount,
        rejectedColleges: rejectedCollegesCount,
        universities: universitiesCount,
        tpos: tposCount,
        jobs: jobsCount,
        applications: applicationsCount,
        exams: examsCount,
        papers: papersCount,
        interviews: interviewsCount,
        contacts: contactsCount,
      },
      jobs: {
        active: activeJobsCount,
        closed: closedJobsCount,
      },
      applications: {
        selected: selectedAppsCount,
        rejected: rejectedAppsCount,
        pending: pendingAppsCount,
      },
      financials: {
        studentRevenue,
        companyRevenue,
        examRevenue,
        totalRevenue,
        studentPaymentsCount: studentPayments.length,
        companyPaymentsCount: companyPayments.length,
        examPaymentsCount: examPayments.length,
      },
      recentTransactions,
      recentPlacements,
      placementSummary,
    });
  } catch (error) {
    res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({ error: error.message });
  }
};

export const getAllTransactions = async (req, res) => {
  try {
    const [studentPayments, companyPayments, examPayments] = await Promise.all([
      tbl_payment.find({ status: "Paid" }).populate("user_id", "student_name student_email"),
      RecruitmentSubscription.find({ status: "Paid" }).populate("company_id", "company_name company_email").populate("plan_id", "plan_name"),
      tbl_exam_payment.find({ status: "Paid" }).populate("user_id", "company_name company_email"),
    ]);

    const studentTx = studentPayments.map((p) => ({
      _id: p._id,
      user: p.user_name || p.user_id?.student_name || "Student",
      email: p.user_email || p.user_id?.student_email || "N/A",
      role: "Student",
      type: "Student Plan",
      plan: p.plan_name,
      amount: p.amount,
      createdAt: p.createdAt,
    }));

    const companyTx = companyPayments.map((p) => ({
      _id: p._id,
      user: p.company_id?.company_name || "Company",
      email: p.company_id?.company_email || "N/A",
      role: "Company",
      type: "Recruitment Subscription",
      plan: p.plan_id?.plan_name || "Company Plan",
      amount: p.amount,
      createdAt: p.createdAt,
    }));

    const examTx = examPayments.map((p) => ({
      _id: p._id,
      user: p.user_id?.company_name || "Company",
      email: p.user_id?.company_email || "N/A",
      role: "Company",
      type: "AI Exam Purchase",
      plan: "AI Exam Token",
      amount: p.amount,
      createdAt: p.createdAt,
    }));

    const transactions = [...studentTx, ...companyTx, ...examTx]
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

    let placementSummary = null;
    if (
      [
        CANONICAL_ROLES.SUPER_ADMIN,
        CANONICAL_ROLES.UNIVERSITY_ADMIN,
        CANONICAL_ROLES.COLLEGE_ADMIN,
        CANONICAL_ROLES.TPO_PLACEMENT_OFFICER,
      ].includes(canonicalRole)
    ) {
      try {
        const tpoKpis = await getTpoDashboardAnalytics({}, req.user);
        placementSummary = tpoKpis?.summary || tpoKpis || null;
      } catch {
        placementSummary = null;
      }
    }

    res.status(StatusCodes.OK).json({ transactions });
  } catch (error) {
    res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({ error: error.message });
  }
};
