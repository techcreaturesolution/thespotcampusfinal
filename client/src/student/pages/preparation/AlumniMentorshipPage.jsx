import React, { useEffect, useState } from "react";
import customFetch from "../../../utils/customFetch";

export default function AlumniMentorshipPage() {
  const [mentors, setMentors] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [industry, setIndustry] = useState("");
  const [skill, setSkill] = useState("");
  const [topic, setTopic] = useState("");
  const [requestStatus, setRequestStatus] = useState("");

  async function fetchMentors() {
    setLoading(true);
    setError("");
    try {
      const params = {};
      if (industry.trim()) params.industry = industry.trim();
      if (skill.trim()) params.skill = skill.trim();
      if (topic.trim()) params.topic = topic.trim();
      const res = await customFetch.get("/mentorship/mentors", { params });
      setMentors(res?.data?.data || []);
    } catch (err) {
      setError(err?.response?.data?.message || "Failed to load alumni mentors");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    fetchMentors();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleRequestMentorship(mentorId) {
    setRequestStatus("");
    try {
      await customFetch.post("/mentorship/requests", {
        mentor_id: mentorId,
        topic: topic.trim() || "Career Guidance & Interview Prep",
      });
      setRequestStatus("Mentorship request submitted successfully.");
    } catch (err) {
      setRequestStatus(err?.response?.data?.message || "Could not submit mentorship request.");
    }
  }

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-6">
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Alumni Mentorship</h1>
          <p className="text-sm text-slate-600">
            Discover verified alumni mentors, view advisory match insights, and request mentorship.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-4 gap-3 bg-white p-4 rounded-xl border border-slate-200">
        <input
          type="text"
          value={industry}
          onChange={(e) => setIndustry(e.target.value)}
          placeholder="Filter by industry"
          className="px-3 py-2 border border-slate-300 rounded-lg text-sm"
        />
        <input
          type="text"
          value={skill}
          onChange={(e) => setSkill(e.target.value)}
          placeholder="Filter by skill (e.g. React)"
          className="px-3 py-2 border border-slate-300 rounded-lg text-sm"
        />
        <input
          type="text"
          value={topic}
          onChange={(e) => setTopic(e.target.value)}
          placeholder="Mentorship topic"
          className="px-3 py-2 border border-slate-300 rounded-lg text-sm"
        />
        <button
          type="button"
          onClick={fetchMentors}
          className="px-4 py-2 bg-indigo-600 text-white rounded-lg text-sm font-medium hover:bg-indigo-700"
        >
          Search Mentors
        </button>
      </div>

      {requestStatus ? (
        <div className="p-3 rounded-lg bg-indigo-50 text-indigo-800 text-sm">{requestStatus}</div>
      ) : null}

      {loading ? (
        <div className="text-sm text-slate-500">Loading mentors...</div>
      ) : error ? (
        <div className="p-4 rounded-lg bg-red-50 text-red-700 text-sm">{error}</div>
      ) : mentors.length === 0 ? (
        <div className="p-6 rounded-xl bg-white border border-slate-200 text-sm text-slate-600">
          No active alumni mentors found matching your filters.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {mentors.map((mentor) => (
            <div key={mentor._id} className="bg-white p-5 rounded-xl border border-slate-200 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h2 className="text-lg font-semibold text-slate-900">
                    {mentor.alumni_id?.full_name || "Verified Alumni Mentor"}
                  </h2>
                  <p className="text-sm text-slate-600">
                    {mentor.designation || "Mentor"} {mentor.current_company ? `@ ${mentor.current_company}` : ""}
                  </p>
                </div>
                <span className="px-2.5 py-1 rounded-full text-xs font-medium bg-emerald-50 text-emerald-700">
                  {mentor.available_slots ?? 0} slots left
                </span>
              </div>

              {mentor.match_reasons?.length > 0 ? (
                <div className="text-xs text-indigo-700 bg-indigo-50 p-2 rounded-lg">
                  Advisory Match ({mentor.advisory_match_score}%): {mentor.match_reasons.join(" • ")}
                </div>
              ) : null}

              <div className="flex flex-wrap gap-1.5">
                {(mentor.technical_skills || []).slice(0, 6).map((s) => (
                  <span key={s} className="px-2 py-0.5 bg-slate-100 text-slate-700 rounded text-xs">
                    {s}
                  </span>
                ))}
              </div>

              <div className="pt-2 flex items-center justify-between">
                <span className="text-xs text-slate-500">
                  Mode: {mentor.preferred_mode} • Exp: {mentor.experience_years || 0} yrs
                </span>
                <button
                  type="button"
                  onClick={() => handleRequestMentorship(mentor._id)}
                  className="px-3 py-1.5 bg-indigo-600 text-white rounded-lg text-xs font-medium hover:bg-indigo-700"
                >
                  Request Mentorship
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
