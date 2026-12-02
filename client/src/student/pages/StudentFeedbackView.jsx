import React, { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { toast } from "react-toastify";
import { FiMessageCircle } from "react-icons/fi";
import customFetch from "../../utils/customFetch";

const StudentFeedbackView = () => {
  const { sessionId } = useParams();
  const [feedbacks, setFeedbacks] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const load = async () => {
      try {
        const { data } = await customFetch.get(`/interview-feedback/sessions/${sessionId}/student`);
        setFeedbacks(data.feedbacks || []);
      } catch (error) {
        toast.error(error.response?.data?.msg || "Failed to load interview feedback");
      } finally {
        setLoading(false);
      }
    };
    load();
  }, [sessionId]);

  if (loading) return <div className="p-8 text-center text-sm text-slate-500">Loading feedback...</div>;

  return (
    <div className="max-w-3xl mx-auto p-6 space-y-4">
      <h1 className="text-xl font-extrabold text-slate-800 flex items-center gap-2">
        <FiMessageCircle className="text-[#3730a3]" /> Published Interview Feedback
      </h1>

      {feedbacks.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-6 text-xs text-slate-500">
          No interview feedback has been published for this session yet.
        </div>
      ) : (
        feedbacks.map((fb) => (
          <div key={fb._id} className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3 text-xs">
            {fb.strengths && (
              <div>
                <p className="font-bold text-emerald-800 uppercase text-[10px]">Strengths</p>
                <p className="text-slate-700 mt-0.5">{fb.strengths}</p>
              </div>
            )}
            {fb.improvement_areas && (
              <div>
                <p className="font-bold text-amber-800 uppercase text-[10px]">Areas for Improvement</p>
                <p className="text-slate-700 mt-0.5">{fb.improvement_areas}</p>
              </div>
            )}
            {fb.overall_comments && (
              <div>
                <p className="font-bold text-slate-600 uppercase text-[10px]">Overall Feedback</p>
                <p className="text-slate-800 mt-0.5">{fb.overall_comments}</p>
              </div>
            )}
          </div>
        ))
      )}
    </div>
  );
};

export default StudentFeedbackView;
