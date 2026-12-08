import { StatusCodes } from "http-status-codes";
import fs from "fs";
import {
  allocateStudentsToAssignment,
  archiveAssignment,
  assignEvaluatorsToAssignment,
  cancelAssignment,
  configureAssignmentRubric,
  createAssignment,
  deleteDraftAssignment,
  dispatchAssignmentReminders,
  distributeTrainingAssignment,
  downloadAssignmentAttachment,
  duplicateAssignment,
  evaluateAssignmentSubmission,
  extendAssignmentDeadline,
  getAssignmentAnalytics,
  getAssignmentDetailsForUser,
  getAssignmentDistributionInfo,
  getAssignmentSubmissions,
  getEvaluatorAssignmentQueue,
  getStudentAssignmentDashboard,
  getSubmissionHistory,
  getTrainingAssignmentDashboardAnalytics,
  listAssignments,
  previewTrainingAssignmentDistribution,
  publishAssignment,
  publishAssignmentResults,
  submitAssignment,
  updateAssignment,
  uploadAssignmentAttachment,
} from "./assignment.service.js";

function actorFromReq(req) {
  return {
    userId: req.user?.userId || req.user?.id || null,
    role: req.user?.role || null,
    instituteId: req.user?.instituteId || req.user?.institute_id || null,
    collegeId: req.user?.collegeId || req.user?.college_id || null,
  };
}

function handleError(res, err) {
  return res.status(err.statusCode || StatusCodes.INTERNAL_SERVER_ERROR).json({
    success: false,
    msg: err.message || "Unexpected assignment error",
    code: err.code || null,
  });
}

// Manager handlers
export async function createAssignmentHandler(req, res) {
  try {
    const assignment = await createAssignment(req.body || {}, actorFromReq(req));
    res.status(StatusCodes.CREATED).json({ success: true, assignment });
  } catch (err) {
    handleError(res, err);
  }
}

export async function updateAssignmentHandler(req, res) {
  try {
    const assignment = await updateAssignment(req.params.assignmentId, req.body || {}, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, assignment });
  } catch (err) {
    handleError(res, err);
  }
}

export async function deleteDraftAssignmentHandler(req, res) {
  try {
    const data = await deleteDraftAssignment(req.params.assignmentId, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, ...data });
  } catch (err) {
    handleError(res, err);
  }
}

export async function publishAssignmentHandler(req, res) {
  try {
    const assignment = await publishAssignment(req.params.assignmentId, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, assignment });
  } catch (err) {
    handleError(res, err);
  }
}

export async function archiveAssignmentHandler(req, res) {
  try {
    const assignment = await archiveAssignment(req.params.assignmentId, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, assignment });
  } catch (err) {
    handleError(res, err);
  }
}

export async function duplicateAssignmentHandler(req, res) {
  try {
    const assignment = await duplicateAssignment(req.params.assignmentId, actorFromReq(req));
    res.status(StatusCodes.CREATED).json({ success: true, assignment });
  } catch (err) {
    handleError(res, err);
  }
}

export async function listAssignmentsHandler(req, res) {
  try {
    const data = await listAssignments(req.query || {}, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, ...data });
  } catch (err) {
    handleError(res, err);
  }
}

export async function getAssignmentDetailsHandler(req, res) {
  try {
    const data = await getAssignmentDetailsForUser(req.params.assignmentId, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, ...data });
  } catch (err) {
    handleError(res, err);
  }
}

export async function configureRubricHandler(req, res) {
  try {
    const rubric = await configureAssignmentRubric(
      req.params.assignmentId,
      req.body?.criteria || [],
      actorFromReq(req),
    );
    res.status(StatusCodes.OK).json({ success: true, rubric });
  } catch (err) {
    handleError(res, err);
  }
}

export async function allocateStudentsHandler(req, res) {
  try {
    const data = await allocateStudentsToAssignment(
      req.params.assignmentId,
      req.body || {},
      actorFromReq(req),
    );
    res.status(StatusCodes.OK).json({ success: true, ...data });
  } catch (err) {
    handleError(res, err);
  }
}

export async function extendDeadlineHandler(req, res) {
  try {
    const data = await extendAssignmentDeadline(
      req.params.assignmentId,
      req.body || {},
      actorFromReq(req),
    );
    res.status(StatusCodes.OK).json({ success: true, data });
  } catch (err) {
    handleError(res, err);
  }
}

export async function assignEvaluatorsHandler(req, res) {
  try {
    const assignment = await assignEvaluatorsToAssignment(
      req.params.assignmentId,
      req.body?.evaluator_ids || [],
      actorFromReq(req),
    );
    res.status(StatusCodes.OK).json({ success: true, assignment });
  } catch (err) {
    handleError(res, err);
  }
}

export async function publishResultsHandler(req, res) {
  try {
    const assignment = await publishAssignmentResults(req.params.assignmentId, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, assignment });
  } catch (err) {
    handleError(res, err);
  }
}

export async function dispatchRemindersHandler(req, res) {
  try {
    const data = await dispatchAssignmentReminders(req.params.assignmentId, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, ...data });
  } catch (err) {
    handleError(res, err);
  }
}

export async function getAssignmentAnalyticsHandler(req, res) {
  try {
    const analytics = await getAssignmentAnalytics(req.params.assignmentId, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, analytics });
  } catch (err) {
    handleError(res, err);
  }
}

// Evaluator handlers
export async function getEvaluatorQueueHandler(req, res) {
  try {
    const data = await getEvaluatorAssignmentQueue(actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, ...data });
  } catch (err) {
    handleError(res, err);
  }
}

export async function evaluateSubmissionHandler(req, res) {
  try {
    const evaluation = await evaluateAssignmentSubmission(
      req.params.submissionId,
      req.body || {},
      actorFromReq(req),
    );
    res.status(StatusCodes.OK).json({ success: true, evaluation });
  } catch (err) {
    handleError(res, err);
  }
}

// Student handlers
export async function getStudentDashboardHandler(req, res) {
  try {
    const data = await getStudentAssignmentDashboard(req.query || {}, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, ...data });
  } catch (err) {
    handleError(res, err);
  }
}

export async function submitAssignmentHandler(req, res) {
  try {
    const submission = await submitAssignment(
      req.params.assignmentId,
      req.body || {},
      actorFromReq(req),
    );
    res.status(StatusCodes.OK).json({ success: true, submission });
  } catch (err) {
    handleError(res, err);
  }
}

export async function cancelAssignmentHandler(req, res) {
  try {
    const assignment = await cancelAssignment(
      req.params.assignmentId,
      req.body?.reason || "",
      actorFromReq(req),
    );
    res.status(StatusCodes.OK).json({ success: true, assignment });
  } catch (err) {
    handleError(res, err);
  }
}

export async function previewTrainingDistributionHandler(req, res) {
  try {
    const data = await previewTrainingAssignmentDistribution(
      req.params.assignmentId,
      req.body || {},
      actorFromReq(req),
    );
    res.status(StatusCodes.OK).json({ success: true, ...data });
  } catch (err) {
    handleError(res, err);
  }
}

export async function distributeTrainingAssignmentHandler(req, res) {
  try {
    const data = await distributeTrainingAssignment(
      req.params.assignmentId,
      req.body || {},
      actorFromReq(req),
    );
    res.status(StatusCodes.OK).json({ success: true, ...data });
  } catch (err) {
    handleError(res, err);
  }
}

export async function getAssignmentDistributionHandler(req, res) {
  try {
    const data = await getAssignmentDistributionInfo(req.params.assignmentId, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, ...data });
  } catch (err) {
    handleError(res, err);
  }
}

export async function getAssignmentSubmissionsHandler(req, res) {
  try {
    const data = await getAssignmentSubmissions(
      req.params.assignmentId,
      req.query || {},
      actorFromReq(req),
    );
    res.status(StatusCodes.OK).json({ success: true, ...data });
  } catch (err) {
    handleError(res, err);
  }
}

export async function getSubmissionHistoryHandler(req, res) {
  try {
    const data = await getSubmissionHistory(
      req.params.assignmentId,
      req.params.studentId || null,
      actorFromReq(req),
    );
    res.status(StatusCodes.OK).json({ success: true, ...data });
  } catch (err) {
    handleError(res, err);
  }
}

export async function uploadAssignmentAttachmentHandler(req, res) {
  try {
    const attachment = await uploadAssignmentAttachment(
      req.params.assignmentId,
      req.file,
      {
        isReferenceMaterial:
          req.body?.is_reference_material === true || req.body?.is_reference_material === "true",
        submissionId: req.body?.submission_id || null,
      },
      actorFromReq(req),
    );
    res.status(StatusCodes.CREATED).json({ success: true, attachment });
  } catch (err) {
    handleError(res, err);
  }
}

export async function downloadAssignmentAttachmentHandler(req, res) {
  try {
    const att = await downloadAssignmentAttachment(req.params.attachmentId, actorFromReq(req));
    if (att.storage_path && fs.existsSync(att.storage_path)) {
      return res.download(att.storage_path, att.file_name);
    }
    return res.status(StatusCodes.OK).json({
      success: true,
      attachment: {
        _id: att._id,
        file_name: att.file_name,
        mime_type: att.mime_type,
        file_size_bytes: att.file_size_bytes,
      },
    });
  } catch (err) {
    handleError(res, err);
  }
}

export async function getTrainingAssignmentDashboardAnalyticsHandler(req, res) {
  try {
    const data = await getTrainingAssignmentDashboardAnalytics(req.query || {}, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, ...data });
  } catch (err) {
    handleError(res, err);
  }
}
