export function summarizeOffersPortfolio(offers = []) {
  const summary = {
    total: 0,
    pending: 0,
    accepted: 0,
    declined: 0,
    expired: 0,
    withdrawn: 0,
    has_accepted_offer: false,
    has_accepted_conflict: false,
  };

  for (const offer of offers) {
    summary.total += 1;
    const status = String(offer?.status || "").toUpperCase();
    const responseStatus = String(offer?.response_status || "").toUpperCase();
    if (status === "ACCEPTED") {
      summary.accepted += 1;
    } else if (status === "DECLINED") {
      summary.declined += 1;
    } else if (status === "EXPIRED") {
      summary.expired += 1;
    } else if (status === "WITHDRAWN") {
      summary.withdrawn += 1;
    } else if (status === "SENT" && (!responseStatus || responseStatus === "PENDING")) {
      summary.pending += 1;
    }
  }

  summary.has_accepted_offer = summary.accepted > 0;
  summary.has_accepted_conflict = summary.accepted > 1;
  return summary;
}

export function getOfferDisplayCtc(offer) {
  if (offer?.package_breakdown?.total_ctc !== undefined && offer?.package_breakdown?.total_ctc !== null) {
    return Number(offer.package_breakdown.total_ctc) || 0;
  }
  return Number(offer?.ctc || 0);
}

export function sortOffersList(offers = [], sortBy = "newest") {
  const list = [...offers];
  const key = String(sortBy || "newest").toLowerCase();
  list.sort((a, b) => {
    if (key === "highest_ctc") {
      return getOfferDisplayCtc(b) - getOfferDisplayCtc(a);
    }
    if (key === "lowest_ctc") {
      return getOfferDisplayCtc(a) - getOfferDisplayCtc(b);
    }
    if (key === "deadline") {
      const aTime = a?.response_deadline ? new Date(a.response_deadline).getTime() : Number.MAX_SAFE_INTEGER;
      const bTime = b?.response_deadline ? new Date(b.response_deadline).getTime() : Number.MAX_SAFE_INTEGER;
      return aTime - bTime;
    }
    const aCreated = a?.createdAt ? new Date(a.createdAt).getTime() : 0;
    const bCreated = b?.createdAt ? new Date(b.createdAt).getTime() : 0;
    return key === "oldest" ? aCreated - bCreated : bCreated - aCreated;
  });
  return list;
}

export function buildComparisonRows(offers = []) {
  return offers.map((offer) => {
    const breakdown = offer?.package_breakdown || null;
    const snapshot = offer?.offer_snapshot || {};
    return {
      _id: offer?._id || "",
      offer_number: offer?.offer_number || "N/A",
      company_name: offer?.company_name || snapshot?.company_name || "N/A",
      job_title: offer?.job_title || snapshot?.job_title || "N/A",
      status: offer?.status || "N/A",
      ctc: getOfferDisplayCtc(offer),
      fixed_compensation: Number(breakdown?.fixed_ctc ?? offer?.fixed_compensation ?? 0),
      variable_compensation: Number(breakdown?.variable_pay ?? offer?.variable_compensation ?? 0),
      bonus: Number(breakdown?.joining_bonus ?? offer?.bonus ?? 0),
      stipend: Number(breakdown?.stipend ?? offer?.stipend ?? 0),
      currency: breakdown?.currency || offer?.currency || "INR",
      location: offer?.location || offer?.joining_location || snapshot?.location || "N/A",
      work_mode: offer?.work_mode || snapshot?.work_mode || "N/A",
      joining_date: offer?.joining_date || snapshot?.joining_date || null,
      response_deadline: offer?.response_deadline || null,
    };
  });
}
