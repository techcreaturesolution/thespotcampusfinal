import customFetch from "./customFetch.js";

export function normalizeAiApiError(err) {
  const status = err?.response?.status || 500;
  const data = err?.response?.data || {};
  if (status === 429 || data.quota_exceeded) {
    return { code: "QUOTA_EXCEEDED", status, message: data.msg || data.error || "Daily AI quota reached. Please try again later." };
  }
  if (status === 403) {
    return { code: "ACCESS_DENIED", status, message: data.msg || "This AI feature is currently restricted or disabled." };
  }
  if (status === 503) {
    return { code: "MAINTENANCE_MODE", status, message: data.msg || "AI services are temporarily in maintenance mode." };
  }
  if (err?.code === "ECONNABORTED") {
    return { code: "TIMEOUT", status: 408, message: "AI request timed out. Please retry." };
  }
  return { code: "PROVIDER_ERROR", status, message: data.msg || data.error || "AI service error. Please retry." };
}

export async function callAiEndpoint(method, url, payload = null, config = {}) {
  try {
    const res = await customFetch({
      method,
      url,
      data: payload,
      ...config,
    });
    return { ok: true, data: res.data, error: null };
  } catch (err) {
    return { ok: false, data: null, error: normalizeAiApiError(err) };
  }
}
