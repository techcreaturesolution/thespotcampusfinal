import { Router } from "express";
import { StatusCodes } from "http-status-codes";
import mongoose from "mongoose";
import Opportunity from "./opportunity.model.js";
import { authorizePermissions } from "../../middleware/authMiddleware.js";
import { CANONICAL_ROLES, normalizeRole } from "../../rbac/roleRegistry.js";

const router = Router();
const AUTHOR_ROLES = ["Admin", "TPO", "College", "University", "Company", "Recruiter"];

function resolveOpportunityInstituteId(user = {}) {
  const inst = user.instituteId || user.institute_id || user.college_id || user.tpo_college_id || null;
  return inst && mongoose.Types.ObjectId.isValid(inst) ? new mongoose.Types.ObjectId(inst) : null;
}

router.get("/", async (req, res) => {
  try {
    const canonical = normalizeRole(req.user?.canonicalRole || req.user?.role);
    const { type, status, search } = req.query || {};
    const filter = {};
    if (canonical !== CANONICAL_ROLES.SUPER_ADMIN) {
      const instId = resolveOpportunityInstituteId(req.user);
      if (instId) {
        filter.institute_id = instId;
      }
    }

    if (type && ["PROJECT", "SCHOLARSHIP", "COMPETITION"].includes(String(type).toUpperCase())) {
      filter.type = String(type).toUpperCase();
    }

    if (canonical === CANONICAL_ROLES.STUDENT) {
      filter.status = "PUBLISHED";
    } else if (status && ["DRAFT", "PUBLISHED", "CLOSED"].includes(String(status).toUpperCase())) {
      filter.status = String(status).toUpperCase();
    }

    if (search) {
      const rx = { $regex: String(search).trim(), $options: "i" };
      filter.$or = [{ title: rx }, { organization: rx }, { description: rx }];
    }

    const items = await Opportunity.find(filter).sort({ createdAt: -1 }).lean();
    const userId = String(req.user?.userId || "");
    const sanitized = items.map((item) => {
      const applicants = Array.isArray(item.applicants) ? item.applicants : [];
      const hasApplied = applicants.some((a) => String(a.student_id) === userId);
      return {
        ...item,
        applicants_count: applicants.length,
        has_applied: hasApplied,
        applicants: canonical === CANONICAL_ROLES.STUDENT ? undefined : applicants,
      };
    });

    return res.status(StatusCodes.OK).json({ opportunities: sanitized });
  } catch (error) {
    return res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({ error: error.message });
  }
});

router.get("/my-applications", authorizePermissions("Student"), async (req, res) => {
  try {
    const studentId = new mongoose.Types.ObjectId(req.user.userId);
    const items = await Opportunity.find({ "applicants.student_id": studentId })
      .sort({ createdAt: -1 })
      .lean();
    const mapped = items.map((item) => {
      const myApp = (item.applicants || []).find((a) => String(a.student_id) === String(studentId));
      return {
        ...item,
        applicants: undefined,
        my_application: myApp || null,
      };
    });
    return res.status(StatusCodes.OK).json({ opportunities: mapped });
  } catch (error) {
    return res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({ error: error.message });
  }
});

router.post("/", authorizePermissions(...AUTHOR_ROLES), async (req, res) => {
  try {
    const body = req.body || {};
    const type = String(body.type || "").toUpperCase();
    if (!["PROJECT", "SCHOLARSHIP", "COMPETITION"].includes(type)) {
      return res.status(StatusCodes.BAD_REQUEST).json({ msg: "type must be PROJECT, SCHOLARSHIP, or COMPETITION" });
    }
    if (!body.title || !body.description) {
      return res.status(StatusCodes.BAD_REQUEST).json({ msg: "title and description are required" });
    }

    const opp = await Opportunity.create({
      institute_id: resolveOpportunityInstituteId(req.user) || (mongoose.Types.ObjectId.isValid(body.institute_id) ? new mongoose.Types.ObjectId(body.institute_id) : null),
      type,
      title: String(body.title).trim(),
      organization: String(body.organization || "").trim(),
      description: String(body.description).trim(),
      eligibility: String(body.eligibility || "").trim(),
      reward_or_stipend: String(body.reward_or_stipend || "").trim(),
      mode: ["REMOTE", "ONSITE", "HYBRID"].includes(String(body.mode || "").toUpperCase())
        ? String(body.mode).toUpperCase()
        : "REMOTE",
      deadline: body.deadline ? new Date(body.deadline) : null,
      apply_url: String(body.apply_url || "").trim(),
      tags: Array.isArray(body.tags) ? body.tags.map((t) => String(t).trim()).filter(Boolean) : [],
      status: ["DRAFT", "PUBLISHED", "CLOSED"].includes(String(body.status || "").toUpperCase())
        ? String(body.status).toUpperCase()
        : "PUBLISHED",
      created_by: new mongoose.Types.ObjectId(req.user.userId),
      created_by_role: req.user.role,
    });

    return res.status(StatusCodes.CREATED).json({ msg: "Opportunity created", opportunity: opp });
  } catch (error) {
    return res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({ error: error.message });
  }
});

router.patch("/:id/status", authorizePermissions(...AUTHOR_ROLES), async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(StatusCodes.BAD_REQUEST).json({ msg: "Invalid opportunity ID" });
    }
    const status = String(req.body?.status || "").toUpperCase();
    if (!["DRAFT", "PUBLISHED", "CLOSED"].includes(status)) {
      return res.status(StatusCodes.BAD_REQUEST).json({ msg: "Invalid status" });
    }
    const existing = await Opportunity.findById(id);
    if (!existing) {
      return res.status(StatusCodes.NOT_FOUND).json({ msg: "Opportunity not found" });
    }
    const canonical = normalizeRole(req.user?.canonicalRole || req.user?.role);
    if (canonical !== CANONICAL_ROLES.SUPER_ADMIN) {
      const instId = resolveOpportunityInstituteId(req.user);
      if (existing.institute_id && instId && String(existing.institute_id) !== String(instId)) {
        return res.status(StatusCodes.FORBIDDEN).json({ msg: "Cross-institution access denied" });
      }
      if (String(existing.created_by) !== String(req.user.userId)) {
        return res.status(StatusCodes.FORBIDDEN).json({ msg: "Only the creator or Super Admin can update status" });
      }
    }
    existing.status = status;
    await existing.save();
    return res.status(StatusCodes.OK).json({ msg: "Opportunity status updated", opportunity: existing });
  } catch (error) {
    return res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({ error: error.message });
  }
});

router.post("/:id/apply", authorizePermissions("Student"), async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(StatusCodes.BAD_REQUEST).json({ msg: "Invalid opportunity ID" });
    }
    const existing = await Opportunity.findById(id);
    if (!existing || existing.status !== "PUBLISHED") {
      return res.status(StatusCodes.NOT_FOUND).json({ msg: "Published opportunity not found" });
    }
    const instId = resolveOpportunityInstituteId(req.user);
    if (existing.institute_id && instId && String(existing.institute_id) !== String(instId)) {
      return res.status(StatusCodes.FORBIDDEN).json({ msg: "Cross-institution opportunity application denied" });
    }
    if (existing.deadline && new Date(existing.deadline) < new Date()) {
      return res.status(StatusCodes.CONFLICT).json({ msg: "Opportunity deadline has passed" });
    }
    const already = (existing.applicants || []).some(
      (a) => String(a.student_id) === String(req.user.userId),
    );
    if (already) {
      return res.status(StatusCodes.CONFLICT).json({ msg: "You have already applied to this opportunity" });
    }

    existing.applicants.push({
      student_id: new mongoose.Types.ObjectId(req.user.userId),
      note: String(req.body?.note || "").trim().slice(0, 1000),
      status: "APPLIED",
      applied_at: new Date(),
    });
    await existing.save();
    return res.status(StatusCodes.CREATED).json({ msg: "Application submitted" });
  } catch (error) {
    return res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({ error: error.message });
  }
});

router.patch("/:id/applicants/:studentId/status", authorizePermissions(...AUTHOR_ROLES), async (req, res) => {
  try {
    const { id, studentId } = req.params;
    const nextStatus = String(req.body?.status || "").toUpperCase();
    if (!["APPLIED", "SHORTLISTED", "SELECTED", "REJECTED"].includes(nextStatus)) {
      return res.status(StatusCodes.BAD_REQUEST).json({ msg: "Invalid applicant status" });
    }
    const opp = await Opportunity.findById(id);
    if (!opp) {
      return res.status(StatusCodes.NOT_FOUND).json({ msg: "Opportunity not found" });
    }
    const canonical = normalizeRole(req.user?.canonicalRole || req.user?.role);
    const instId = resolveOpportunityInstituteId(req.user);
    if (canonical !== CANONICAL_ROLES.SUPER_ADMIN && opp.institute_id && instId && String(opp.institute_id) !== String(instId)) {
      return res.status(StatusCodes.FORBIDDEN).json({ msg: "Cross-institution access denied" });
    }
    const applicant = (opp.applicants || []).find((a) => String(a.student_id) === String(studentId));
    if (!applicant) {
      return res.status(StatusCodes.NOT_FOUND).json({ msg: "Applicant not found" });
    }
    applicant.status = nextStatus;
    await opp.save();
    return res.status(StatusCodes.OK).json({ msg: "Applicant status updated", applicant });
  } catch (error) {
    return res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({ error: error.message });
  }
});

export default router;
