import React, { useEffect, useState } from "react";
import { toast } from "react-toastify";
import { FiUsers, FiAward, FiPlus, FiCalendar } from "react-icons/fi";
import customFetch from "../../utils/customFetch";
import { GD_ASSIGNMENT_MODE_OPTIONS, validateGdConfigForm } from "../../utils/gdRound";

const GdRoundManager = ({ examId: initialExamId, placementDriveId, stageId, jobId, onConfigured }) => {
  const [examId, setExamId] = useState(initialExamId || "");
  const [dashboard, setDashboard] = useState(null);

  const [configForm, setConfigForm] = useState({
    title: "Group Discussion Round",
    instructions: "Maintain respectful communication and structured arguments.",
    prep_time_minutes: 5,
    discussion_duration_minutes: 20,
    min_participants_per_group: 4,
    max_participants_per_group: 8,
    assignment_mode: "automatic",
    total_marks: 100,
    passing_marks: 50,
    reveal_topic_on_start: false,
  });

  const [topicTitle, setTopicTitle] = useState("");
  const [groupName, setGroupName] = useState("");

  const loadDashboard = async (idToLoad) => {
    if (!idToLoad) return;
    try {
      const { data } = await customFetch.get(`/gd/${idToLoad}/dashboard`);
      setDashboard(data);
    } catch (error) {
      toast.error(error.response?.data?.msg || "Failed to load GD dashboard");
    }
  };

  useEffect(() => {
    if (examId) loadDashboard(examId);
  }, [examId]);

  const handleCreate = async (e) => {
    e.preventDefault();
    const check = validateGdConfigForm(configForm);
    if (!check.valid) {
      toast.error(check.error);
      return;
    }
    try {
      const { data } = await customFetch.post("/gd", {
        ...configForm,
        placement_drive_id: placementDriveId || undefined,
        stage_id: stageId || undefined,
        job_id: jobId || undefined,
      });
      toast.success("GD round configured");
      setExamId(data.exam._id);
      if (onConfigured) onConfigured(data.exam);
    } catch (error) {
      toast.error(error.response?.data?.msg || "Failed to configure GD round");
    }
  };

  const handleAddTopic = async (e) => {
    e.preventDefault();
    if (!topicTitle.trim()) return;
    try {
      await customFetch.post(`/gd/${examId}/topics`, { title: topicTitle });
      setTopicTitle("");
      toast.success("GD topic added");
      await loadDashboard(examId);
    } catch (error) {
      toast.error(error.response?.data?.msg || "Failed to add topic");
    }
  };

  const handleCreateGroup = async (e) => {
    e.preventDefault();
    try {
      await customFetch.post(`/gd/${examId}/groups`, { group_name: groupName });
      setGroupName("");
      toast.success("GD group created");
      await loadDashboard(examId);
    } catch (error) {
      toast.error(error.response?.data?.msg || "Failed to create group");
    }
  };

  const handlePublish = async () => {
    try {
      await customFetch.post(`/gd/${examId}/publish-results`);
      toast.success("GD results published");
      await loadDashboard(examId);
    } catch (error) {
      toast.error(error.response?.data?.msg || "Failed to publish results");
    }
  };

  if (!examId) {
    return (
      <form onSubmit={handleCreate} className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
        <h3 className="text-base font-extrabold text-slate-800 flex items-center gap-2">
          <FiUsers className="text-[#3730a3]" /> Configure Group Discussion Round
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">Title *</label>
            <input
              type="text"
              required
              value={configForm.title}
              onChange={(e) => setConfigForm((p) => ({ ...p, title: e.target.value }))}
              className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">Assignment Mode</label>
            <select
              value={configForm.assignment_mode}
              onChange={(e) => setConfigForm((p) => ({ ...p, assignment_mode: e.target.value }))}
              className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl"
            >
              {GD_ASSIGNMENT_MODE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>{opt.label}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">Min / Max Participants</label>
            <div className="flex gap-2">
              <input
                type="number"
                min="1"
                value={configForm.min_participants_per_group}
                onChange={(e) => setConfigForm((p) => ({ ...p, min_participants_per_group: Number(e.target.value) }))}
                className="w-1/2 px-3 py-2 text-xs border border-slate-200 rounded-xl"
              />
              <input
                type="number"
                min="1"
                value={configForm.max_participants_per_group}
                onChange={(e) => setConfigForm((p) => ({ ...p, max_participants_per_group: Number(e.target.value) }))}
                className="w-1/2 px-3 py-2 text-xs border border-slate-200 rounded-xl"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">Discussion Duration (mins)</label>
            <input
              type="number"
              min="1"
              value={configForm.discussion_duration_minutes}
              onChange={(e) => setConfigForm((p) => ({ ...p, discussion_duration_minutes: Number(e.target.value) }))}
              className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl"
            />
          </div>
        </div>
        <button type="submit" className="px-4 py-2 rounded-xl bg-[#3730a3] text-white text-xs font-bold">
          Create GD Round
        </button>
      </form>
    );
  }

  const exam = dashboard?.exam;
  const stats = dashboard?.stats || {};

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-2xl border border-slate-200 p-5 flex items-center justify-between">
        <div>
          <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded bg-indigo-50 text-indigo-700">
            {exam?.lifecycle_status || "CONFIGURED"}
          </span>
          <h3 className="text-lg font-extrabold text-slate-800 mt-1">{exam?.title}</h3>
          <p className="text-xs text-slate-500">
            {stats.totalGroups ?? 0} Groups · {stats.totalAssigned ?? 0} Participants · Attendance {stats.attendanceRate ?? 0}%
          </p>
        </div>
        <button type="button" onClick={handlePublish} className="px-4 py-2 rounded-xl bg-[#3730a3] text-white text-xs font-bold inline-flex items-center gap-1">
          <FiAward /> Publish Results
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <form onSubmit={handleAddTopic} className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2">
          <h4 className="text-xs font-extrabold text-slate-800 flex items-center gap-1"><FiPlus /> Add GD Topic</h4>
          <div className="flex gap-2">
            <input
              type="text"
              placeholder="Topic title..."
              value={topicTitle}
              onChange={(e) => setTopicTitle(e.target.value)}
              className="flex-1 px-3 py-1.5 text-xs border border-slate-200 rounded-xl"
            />
            <button type="submit" className="px-3 py-1.5 rounded-xl bg-slate-900 text-white text-xs font-bold">Add</button>
          </div>
        </form>

        <form onSubmit={handleCreateGroup} className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2">
          <h4 className="text-xs font-extrabold text-slate-800 flex items-center gap-1"><FiCalendar /> Create GD Group</h4>
          <div className="flex gap-2">
            <input
              type="text"
              placeholder="Group name (optional)..."
              value={groupName}
              onChange={(e) => setGroupName(e.target.value)}
              className="flex-1 px-3 py-1.5 text-xs border border-slate-200 rounded-xl"
            />
            <button type="submit" className="px-3 py-1.5 rounded-xl bg-[#3730a3] text-white text-xs font-bold">Create</button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default GdRoundManager;
