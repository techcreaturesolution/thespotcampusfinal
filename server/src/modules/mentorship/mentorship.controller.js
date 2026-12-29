import {
  assignMentor,
  createGoal,
  createMentorshipRequest,
  getMentorWorkspace,
  getMentorshipAnalytics,
  getSessionDetails,
  listMentors,
  registerMentor,
  scheduleSession,
  submitFeedback,
  updateMentorshipRequestStatus,
} from "./mentorship.service.js";

function handleError(res, err) {
  const status = err.statusCode || 500;
  return res.status(status).json({ success: false, message: err.message || "Internal server error" });
}

export async function registerMentorHandler(req, res) {
  try {
    const data = await registerMentor({ user: req.user, payload: req.body || {} });
    return res.status(201).json({ success: true, data });
  } catch (err) {
    return handleError(res, err);
  }
}

export async function listMentorsHandler(req, res) {
  try {
    const data = await listMentors({ user: req.user, query: req.query || {} });
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return handleError(res, err);
  }
}

export async function createRequestHandler(req, res) {
  try {
    const data = await createMentorshipRequest({ user: req.user, payload: req.body || {} });
    return res.status(201).json({ success: true, data });
  } catch (err) {
    return handleError(res, err);
  }
}

export async function updateRequestStatusHandler(req, res) {
  try {
    const data = await updateMentorshipRequestStatus({
      user: req.user,
      requestId: req.params.id,
      nextStatus: req.body?.status,
      remarks: req.body?.remarks,
    });
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return handleError(res, err);
  }
}

export async function assignMentorHandler(req, res) {
  try {
    const data = await assignMentor({ user: req.user, payload: req.body || {} });
    return res.status(201).json({ success: true, data });
  } catch (err) {
    return handleError(res, err);
  }
}

export async function createGoalHandler(req, res) {
  try {
    const data = await createGoal({ user: req.user, payload: req.body || {} });
    return res.status(201).json({ success: true, data });
  } catch (err) {
    return handleError(res, err);
  }
}

export async function scheduleSessionHandler(req, res) {
  try {
    const data = await scheduleSession({ user: req.user, payload: req.body || {} });
    return res.status(201).json({ success: true, data });
  } catch (err) {
    return handleError(res, err);
  }
}

export async function getSessionDetailsHandler(req, res) {
  try {
    const data = await getSessionDetails({ user: req.user, sessionId: req.params.id });
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return handleError(res, err);
  }
}

export async function submitFeedbackHandler(req, res) {
  try {
    const data = await submitFeedback({ user: req.user, payload: req.body || {} });
    return res.status(201).json({ success: true, data });
  } catch (err) {
    return handleError(res, err);
  }
}

export async function getAnalyticsHandler(req, res) {
  try {
    const data = await getMentorshipAnalytics({ user: req.user });
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return handleError(res, err);
  }
}

export async function getMentorWorkspaceHandler(req, res) {
  try {
    const data = await getMentorWorkspace({ user: req.user });
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return handleError(res, err);
  }
}
