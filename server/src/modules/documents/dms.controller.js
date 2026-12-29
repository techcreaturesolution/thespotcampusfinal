import {
  addDocumentVersion,
  archiveOrRestoreDocument,
  createDmsCategory,
  getDmsAnalytics,
  getExpiringDocuments,
  listDmsCategories,
  listDocumentVersions,
  listVerificationQueue,
  rejectOrRequestCorrection,
  revokeDocumentAccess,
  shareDocument,
  submitDocumentForVerification,
  verifyDocument,
} from "./dms.service.js";

function handleError(res, err) {
  return res.status(err.statusCode || 500).json({ success: false, message: err.message || "Internal server error" });
}

export async function createCategoryHandler(req, res) {
  try {
    const data = await createDmsCategory({ user: req.user, payload: req.body || {} });
    return res.status(201).json({ success: true, data });
  } catch (err) {
    return handleError(res, err);
  }
}

export async function listCategoriesHandler(req, res) {
  try {
    const data = await listDmsCategories({ user: req.user });
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return handleError(res, err);
  }
}

export async function listVerificationQueueHandler(req, res) {
  try {
    const data = await listVerificationQueue({ user: req.user });
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return handleError(res, err);
  }
}

export async function submitForVerificationHandler(req, res) {
  try {
    const data = await submitDocumentForVerification({
      user: req.user,
      documentId: req.params.id,
      expiryDate: req.body?.expiry_date || null,
    });
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return handleError(res, err);
  }
}

export async function verifyDocumentHandler(req, res) {
  try {
    const data = await verifyDocument({ user: req.user, documentId: req.params.id, remarks: req.body?.remarks });
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return handleError(res, err);
  }
}

export async function rejectDocumentHandler(req, res) {
  try {
    const data = await rejectOrRequestCorrection({
      user: req.user,
      documentId: req.params.id,
      status: "REJECTED",
      reason: req.body?.reason,
    });
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return handleError(res, err);
  }
}

export async function requestCorrectionHandler(req, res) {
  try {
    const data = await rejectOrRequestCorrection({
      user: req.user,
      documentId: req.params.id,
      status: "CORRECTION_REQUESTED",
      reason: req.body?.reason,
    });
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return handleError(res, err);
  }
}

export async function addVersionHandler(req, res) {
  try {
    const data = await addDocumentVersion({ user: req.user, documentId: req.params.id, payload: req.body || {} });
    return res.status(201).json({ success: true, data });
  } catch (err) {
    return handleError(res, err);
  }
}

export async function listVersionsHandler(req, res) {
  try {
    const data = await listDocumentVersions({ user: req.user, documentId: req.params.id });
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return handleError(res, err);
  }
}

export async function shareDocumentHandler(req, res) {
  try {
    const data = await shareDocument({ user: req.user, documentId: req.params.id, payload: req.body || {} });
    return res.status(201).json({ success: true, data });
  } catch (err) {
    return handleError(res, err);
  }
}

export async function revokeAccessHandler(req, res) {
  try {
    const data = await revokeDocumentAccess({
      user: req.user,
      documentId: req.params.id,
      targetUserId: req.body?.granted_to_user_id,
    });
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return handleError(res, err);
  }
}

export async function archiveDocumentHandler(req, res) {
  try {
    const data = await archiveOrRestoreDocument({ user: req.user, documentId: req.params.id, archive: true });
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return handleError(res, err);
  }
}

export async function restoreDocumentHandler(req, res) {
  try {
    const data = await archiveOrRestoreDocument({ user: req.user, documentId: req.params.id, archive: false });
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return handleError(res, err);
  }
}

export async function getExpiringHandler(req, res) {
  try {
    const data = await getExpiringDocuments({ user: req.user, days: req.query?.days || 30 });
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return handleError(res, err);
  }
}

export async function getDmsAnalyticsHandler(req, res) {
  try {
    const data = await getDmsAnalytics({ user: req.user });
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return handleError(res, err);
  }
}
